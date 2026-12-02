package db_test

import (
	"errors"
	"os"
	"testing"

	"github.com/victoragahi/agora/agora-backend/internal/db"
	"github.com/victoragahi/agora/agora-backend/internal/models"
)

func TestRecipes_Lifecycle(t *testing.T) {
	path := "test_recipes.db"
	defer os.Remove(path)
	defer os.Remove(path + "-wal")
	defer os.Remove(path + "-shm")
	d, err := db.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()

	png := []byte("\x89PNG\r\n\x1a\n-fake-")
	r, err := d.AddRecipe(models.RecipeInput{
		Title:       "Pâtes carbonara",
		Emoji:       "🍝",
		Tags:        []string{"rapide", " "},
		Ingredients: []models.RecipeIngredient{{Name: "Spaghetti", Quantity: "400g"}, {Name: "  "}},
		Steps:       []string{"Cuire", ""},
	}, png, "image/png")
	if err != nil {
		t.Fatal(err)
	}
	if r.Status != models.RecipePending || len(r.Ingredients) != 1 || len(r.Tags) != 1 || len(r.Steps) != 1 {
		t.Fatalf("unexpected recipe: %+v", r)
	}
	if r.Image == "" {
		t.Fatal("expected image path")
	}
	if b, ct, _ := d.GetRecipeImage(r.ID); string(b) != string(png) || ct != "image/png" {
		t.Fatal("image round-trip failed")
	}

	// no image -> no path
	r2, err := d.AddRecipe(models.RecipeInput{Title: "Salade", Ingredients: []models.RecipeIngredient{{Name: "Laitue"}}}, nil, "")
	if err != nil || r2.Image != "" {
		t.Fatalf("expected no image, got %+v err=%v", r2, err)
	}

	// duplicate (case-insensitive)
	if _, err := d.AddRecipe(models.RecipeInput{Title: "pâtes CARBONARA"}, nil, ""); !errors.Is(err, db.ErrDuplicateRecipe) {
		t.Fatalf("expected duplicate error, got %v", err)
	}

	pending, _ := d.ListRecipes("pending")
	if len(pending) != 2 || pending[0].ID != r.ID {
		t.Fatalf("pending queue should be oldest first: %+v", pending)
	}

	if got, err := d.SwipeRecipe(r.ID, "like"); err != nil || got.Status != "liked" || got.SwipedAt == nil {
		t.Fatalf("like failed: %+v %v", got, err)
	}
	if _, err := d.SwipeRecipe(r2.ID, "dislike"); err != nil {
		t.Fatal(err)
	}
	if _, err := d.SwipeRecipe(r.ID, "nope"); err == nil {
		t.Fatal("expected invalid decision error")
	}
	if got, _ := d.SwipeRecipe(9999, "like"); got != nil {
		t.Fatal("unknown id should return nil")
	}
	liked, _ := d.ListRecipes("liked")
	pending, _ = d.ListRecipes("pending")
	all, _ := d.ListRecipes("all")
	if len(liked) != 1 || len(pending) != 0 || len(all) != 2 {
		t.Fatalf("counts wrong: liked=%d pending=%d all=%d", len(liked), len(pending), len(all))
	}

	// undo
	if got, _ := d.SwipeRecipe(r.ID, "reset"); got.Status != "pending" || got.SwipedAt != nil {
		t.Fatalf("reset failed: %+v", got)
	}

	if ok, _ := d.DeleteRecipe(r.ID); !ok {
		t.Fatal("delete failed")
	}
	if ok, _ := d.DeleteRecipe(r.ID); ok {
		t.Fatal("second delete should report false")
	}
}
