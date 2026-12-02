package db

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/victoragahi/agora/agora-backend/internal/models"
)

const recipeColumns = `id, title, description, emoji, (image IS NOT NULL AND length(image) > 0), cuisine,
	prep_minutes, cook_minutes, servings, difficulty, tags, ingredients, steps, status, created_at, swiped_at`

var ErrDuplicateRecipe = errors.New("recipe already exists")

type scanner interface{ Scan(dest ...any) error }

func scanRecipe(s scanner) (*models.Recipe, error) {
	var (
		r                        models.Recipe
		hasImage                 bool
		tags, ingredients, steps string
		created                  string
		swiped                   sql.NullString
	)
	if err := s.Scan(&r.ID, &r.Title, &r.Description, &r.Emoji, &hasImage, &r.Cuisine,
		&r.PrepMinutes, &r.CookMinutes, &r.Servings, &r.Difficulty,
		&tags, &ingredients, &steps, &r.Status, &created, &swiped); err != nil {
		return nil, err
	}
	r.Tags, r.Ingredients, r.Steps = nil, nil, nil
	_ = json.Unmarshal([]byte(tags), &r.Tags)
	_ = json.Unmarshal([]byte(ingredients), &r.Ingredients)
	_ = json.Unmarshal([]byte(steps), &r.Steps)
	if r.Tags == nil {
		r.Tags = []string{}
	}
	if r.Ingredients == nil {
		r.Ingredients = []models.RecipeIngredient{}
	}
	if r.Steps == nil {
		r.Steps = []string{}
	}
	r.CreatedAt = parseTime(created)
	if swiped.Valid && swiped.String != "" {
		t := parseTime(swiped.String)
		r.SwipedAt = &t
	}
	if hasImage {
		r.Image = fmt.Sprintf("/api/recipes/%d/image", r.ID)
	}
	return &r, nil
}

// AddRecipe stores a recipe (and its already-validated illustration, if any).
// Returns ErrDuplicateRecipe if a recipe with the same title already exists.
func (d *DB) AddRecipe(in models.RecipeInput, image []byte, imageType string) (*models.Recipe, error) {
	title := strings.TrimSpace(in.Title)
	if title == "" {
		return nil, errors.New("title is required")
	}
	var exists int
	if err := d.conn.QueryRow("SELECT COUNT(*) FROM recipes WHERE lower(title) = lower(?)", title).Scan(&exists); err != nil {
		return nil, err
	}
	if exists > 0 {
		return nil, ErrDuplicateRecipe
	}

	clean := make([]models.RecipeIngredient, 0, len(in.Ingredients))
	for _, ing := range in.Ingredients {
		if n := strings.TrimSpace(ing.Name); n != "" {
			clean = append(clean, models.RecipeIngredient{Name: n, Quantity: strings.TrimSpace(ing.Quantity)})
		}
	}
	steps := make([]string, 0, len(in.Steps))
	for _, s := range in.Steps {
		if s = strings.TrimSpace(s); s != "" {
			steps = append(steps, s)
		}
	}
	tags := make([]string, 0, len(in.Tags))
	for _, t := range in.Tags {
		if t = strings.TrimSpace(t); t != "" {
			tags = append(tags, t)
		}
	}
	tagsJSON, _ := json.Marshal(tags)
	ingJSON, _ := json.Marshal(clean)
	stepsJSON, _ := json.Marshal(steps)

	var img any
	if len(image) > 0 {
		img = image
	}
	now := time.Now().UTC().Format("2006-01-02 15:04:05")
	res, err := d.conn.Exec(`INSERT INTO recipes
		(title, description, emoji, image, image_type, cuisine, prep_minutes, cook_minutes, servings, difficulty,
		 tags, ingredients, steps, status, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
		title, strings.TrimSpace(in.Description), strings.TrimSpace(in.Emoji), img, imageType,
		strings.TrimSpace(in.Cuisine), in.PrepMinutes, in.CookMinutes, in.Servings, strings.TrimSpace(in.Difficulty),
		string(tagsJSON), string(ingJSON), string(stepsJSON), now)
	if err != nil {
		return nil, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return nil, err
	}
	return d.GetRecipe(id)
}

func (d *DB) GetRecipe(id int64) (*models.Recipe, error) {
	r, err := scanRecipe(d.conn.QueryRow("SELECT "+recipeColumns+" FROM recipes WHERE id = ?", id))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return r, err
}

// ListRecipes returns recipes by status ("pending", "liked", "disliked" or "" / "all").
// Pending come oldest first (swipe queue); the others most recently swiped first.
func (d *DB) ListRecipes(status string) ([]models.Recipe, error) {
	q := "SELECT " + recipeColumns + " FROM recipes"
	var args []any
	order := " ORDER BY COALESCE(swiped_at, created_at) DESC, id DESC"
	switch status {
	case models.RecipePending:
		order = " ORDER BY id ASC"
		fallthrough
	case models.RecipeLiked, models.RecipeDisliked:
		q += " WHERE status = ?"
		args = append(args, status)
	}
	rows, err := d.conn.Query(q+order, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.Recipe{}
	for rows.Next() {
		r, err := scanRecipe(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *r)
	}
	return out, rows.Err()
}

// SwipeRecipe applies "like", "dislike" or "reset" and returns the updated recipe (nil if unknown).
func (d *DB) SwipeRecipe(id int64, decision string) (*models.Recipe, error) {
	var status string
	switch decision {
	case "like":
		status = models.RecipeLiked
	case "dislike":
		status = models.RecipeDisliked
	case "reset":
		status = models.RecipePending
	default:
		return nil, fmt.Errorf("invalid decision %q (like, dislike or reset)", decision)
	}
	var swiped any
	if status != models.RecipePending {
		swiped = time.Now().UTC().Format("2006-01-02 15:04:05")
	}
	res, err := d.conn.Exec("UPDATE recipes SET status = ?, swiped_at = ? WHERE id = ?", status, swiped, id)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, nil
	}
	return d.GetRecipe(id)
}

func (d *DB) DeleteRecipe(id int64) (bool, error) {
	res, err := d.conn.Exec("DELETE FROM recipes WHERE id = ?", id)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

// GetRecipeImage returns the stored illustration bytes and MIME type.
func (d *DB) GetRecipeImage(id int64) ([]byte, string, error) {
	var b []byte
	var ct sql.NullString
	err := d.conn.QueryRow("SELECT image, image_type FROM recipes WHERE id = ?", id).Scan(&b, &ct)
	if errors.Is(err, sql.ErrNoRows) || len(b) == 0 {
		return nil, "", nil
	}
	return b, ct.String, err
}
