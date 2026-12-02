package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/victoragahi/agora/agora-backend/internal/models"
)

// Recipes are created by Hermes only (MCP). The REST API lets the human swipe, browse and
// turn a liked recipe into shopping-list items.

func (a *API) HandleListRecipes(w http.ResponseWriter, r *http.Request) {
	recipes, err := a.database.ListRecipes(r.URL.Query().Get("status"))
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list recipes")
		return
	}
	writeJSON(w, http.StatusOK, recipes)
}

func (a *API) HandleSwipeRecipe(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid recipe id")
		return
	}
	var input struct {
		Decision string `json:"decision"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4*1024)
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json payload")
		return
	}
	if input.Decision != "like" && input.Decision != "dislike" && input.Decision != "reset" {
		writeError(w, http.StatusBadRequest, "decision must be like, dislike or reset")
		return
	}
	recipe, err := a.database.SwipeRecipe(id, input.Decision)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to save swipe")
		return
	}
	if recipe == nil {
		writeError(w, http.StatusNotFound, "recipe not found")
		return
	}
	a.hub.Broadcast("recipe_updated", recipe)
	writeJSON(w, http.StatusOK, recipe)
}

func (a *API) HandleDeleteRecipe(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid recipe id")
		return
	}
	ok, err := a.database.DeleteRecipe(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete recipe")
		return
	}
	if !ok {
		writeError(w, http.StatusNotFound, "recipe not found")
		return
	}
	a.hub.Broadcast("recipe_deleted", map[string]int64{"id": id})
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "id": id})
}

func (a *API) HandleRecipeImage(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid recipe id")
		return
	}
	img, ct, err := a.database.GetRecipeImage(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load image")
		return
	}
	if img == nil {
		writeError(w, http.StatusNotFound, "no image")
		return
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	w.Header().Set("Cross-Origin-Resource-Policy", "cross-origin")
	w.Write(img)
}

// HandleAddRecipeToList adds a recipe's ingredients to the shopping list,
// skipping those already waiting to be bought.
func (a *API) HandleAddRecipeToList(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid recipe id")
		return
	}
	recipe, err := a.database.GetRecipe(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load recipe")
		return
	}
	if recipe == nil {
		writeError(w, http.StatusNotFound, "recipe not found")
		return
	}
	pending, err := a.database.ListItems(false)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to read shopping list")
		return
	}
	have := map[string]bool{}
	for _, it := range pending {
		have[strings.ToLower(strings.TrimSpace(it.Name))] = true
	}

	var inputs []models.ItemInput
	skipped := 0
	for _, ing := range recipe.Ingredients {
		key := strings.ToLower(strings.TrimSpace(ing.Name))
		if have[key] {
			skipped++
			continue
		}
		have[key] = true
		inputs = append(inputs, models.ItemInput{
			Name:     ing.Name,
			Quantity: ing.Quantity,
			Notes:    fmt.Sprintf("Recette : %s", recipe.Title),
		})
	}
	added := []models.Item{}
	if len(inputs) > 0 {
		added, err = a.database.AddItemsBatch(inputs)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "failed to add ingredients")
			return
		}
		a.hub.Broadcast("items_added", added)
	}
	writeJSON(w, http.StatusOK, map[string]any{"added": len(added), "skipped": skipped, "items": added})
}
