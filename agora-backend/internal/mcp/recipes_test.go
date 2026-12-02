package mcp

import (
	"context"
	"encoding/base64"
	"os"
	"strings"
	"testing"

	mcplib "github.com/mark3labs/mcp-go/mcp"
	"github.com/victoragahi/agora/agora-backend/internal/api"
	"github.com/victoragahi/agora/agora-backend/internal/db"
)

func resultText(t *testing.T, r *mcplib.CallToolResult) string {
	t.Helper()
	var sb strings.Builder
	for _, c := range r.Content {
		if tc, ok := c.(mcplib.TextContent); ok {
			sb.WriteString(tc.Text)
		}
	}
	return sb.String()
}

func TestRecipeTools(t *testing.T) {
	path := "test_mcp_recipes.db"
	defer os.Remove(path)
	defer os.Remove(path + "-wal")
	defer os.Remove(path + "-shm")
	database, err := db.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	s := NewServer(database, api.NewSSEHub())

	png := base64.StdEncoding.EncodeToString([]byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"))
	call := func(args map[string]any) *mcplib.CallToolRequest {
		return &mcplib.CallToolRequest{Params: mcplib.CallToolParams{Arguments: args}}
	}

	res, err := s.handleAddRecipes(context.Background(), *call(map[string]any{"recipes": []any{
		map[string]any{"title": "Ramen maison", "emoji": "🍜", "image_data": png, "tags": []any{"japonais"},
			"ingredients": []any{map[string]any{"name": "Nouilles", "quantity": "200g"}}},
		map[string]any{"title": "Sans ingrédients"},
		map[string]any{"title": "ramen MAISON", "ingredients": []any{map[string]any{"name": "x"}}},
		map[string]any{"title": "Image cassée", "image_url": "http://127.0.0.1:1/x.png",
			"ingredients": []any{map[string]any{"name": "y"}}},
	}}))
	if err != nil || res.IsError {
		t.Fatalf("add_recipes failed: %v %v", err, res)
	}
	out := resultText(t, res)
	for _, want := range []string{"2 recette(s) ajoutée(s) sur 4", "ingrédients manquants", "existe déjà", "image_url rejetée"} {
		if !strings.Contains(out, want) {
			t.Errorf("output missing %q:\n%s", want, out)
		}
	}

	recipes, _ := database.ListRecipes("pending")
	if len(recipes) != 2 || recipes[0].Image == "" || recipes[1].Image != "" {
		t.Fatalf("unexpected stored recipes: %+v", recipes)
	}

	database.SwipeRecipe(recipes[0].ID, "like")
	res, _ = s.handleGetRecipeFeedback(context.Background(), *call(map[string]any{"status": "all"}))
	fb := resultText(t, res)
	if !strings.Contains(fb, "1 aimée(s)") || !strings.Contains(fb, "[AIMÉE]") || !strings.Contains(fb, "Nouilles") {
		t.Errorf("unexpected feedback:\n%s", fb)
	}

	res, _ = s.handleRemoveRecipes(context.Background(), *call(map[string]any{"ids": []any{recipes[1].ID}}))
	if !strings.Contains(resultText(t, res), "Removed 1") {
		t.Errorf("remove failed: %s", resultText(t, res))
	}
}
