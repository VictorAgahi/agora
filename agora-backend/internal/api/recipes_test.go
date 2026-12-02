package api_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/victoragahi/agora/agora-backend/internal/api"
	"github.com/victoragahi/agora/agora-backend/internal/config"
	"github.com/victoragahi/agora/agora-backend/internal/db"
	"github.com/victoragahi/agora/agora-backend/internal/models"
)

func TestRecipeREST(t *testing.T) {
	path := "test_api_recipes.db"
	defer os.Remove(path)
	defer os.Remove(path + "-wal")
	defer os.Remove(path + "-shm")
	database, err := db.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	hub := api.NewSSEHub()
	h := api.SetupRouter(api.RouterDependencies{API: api.NewAPI(database, hub), Hub: hub, Cfg: &config.Config{}, MCPHandle: http.NotFoundHandler()})

	do := func(method, url, body string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(method, url, bytes.NewBufferString(body)))
		return rec
	}

	png := []byte("\x89PNG\r\n\x1a\n-x-")
	r, _ := database.AddRecipe(models.RecipeInput{Title: "Tacos", Ingredients: []models.RecipeIngredient{{Name: "Tortillas", Quantity: "8"}, {Name: "Lait"}}}, png, "image/png")
	database.AddItem(models.ItemInput{Name: "lait"}) // déjà dans la liste -> ignoré

	// image servie avec le bon type
	if rec := do("GET", r.Image, ""); rec.Code != 200 || rec.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("image: %d %s", rec.Code, rec.Header().Get("Content-Type"))
	}
	// pas de création via REST : seul Hermes (MCP) peut créer
	if rec := do("POST", "/api/recipes", `{"title":"x"}`); rec.Code == 200 || rec.Code == 201 {
		t.Fatalf("REST creation must not exist, got %d", rec.Code)
	}
	if rec := do("POST", "/api/recipes/1/swipe", `{"decision":"maybe"}`); rec.Code != 400 {
		t.Fatalf("bad decision should be 400, got %d", rec.Code)
	}
	if rec := do("POST", "/api/recipes/999/swipe", `{"decision":"like"}`); rec.Code != 404 {
		t.Fatalf("unknown recipe should be 404, got %d", rec.Code)
	}
	rec := do("POST", "/api/recipes/1/swipe", `{"decision":"like"}`)
	var got models.Recipe
	json.Unmarshal(rec.Body.Bytes(), &got)
	if rec.Code != 200 || got.Status != "liked" {
		t.Fatalf("swipe: %d %s", rec.Code, rec.Body.String())
	}

	rec = do("POST", "/api/recipes/1/add-to-list", "")
	var res struct{ Added, Skipped int }
	json.Unmarshal(rec.Body.Bytes(), &res)
	if rec.Code != 200 || res.Added != 1 || res.Skipped != 1 {
		t.Fatalf("add-to-list: %d %s", rec.Code, rec.Body.String())
	}

	rec = do("GET", "/api/recipes?status=liked", "")
	var list []models.Recipe
	json.Unmarshal(rec.Body.Bytes(), &list)
	if len(list) != 1 {
		t.Fatalf("liked list: %s", rec.Body.String())
	}
	if rec := do("DELETE", "/api/recipes/1", ""); rec.Code != 200 {
		t.Fatalf("delete: %d", rec.Code)
	}
}
