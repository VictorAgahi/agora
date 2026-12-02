package mcp_test

import (
	"bytes"
	"os"
	"strings"
	"testing"

	"github.com/victoragahi/agora/agora-backend/internal/mcp"
	"github.com/victoragahi/agora/agora-backend/internal/models"
)

func TestBuildOptimizedRoute_OrderAndColdChain(t *testing.T) {
	route := mcp.BuildOptimizedRoute([]models.Item{
		{ID: 1, Name: "Glace Häagen-Dazs Vanille", Category: "Produits Frais"},
		{ID: 2, Name: "Baguette tradition", Category: "Boulangerie"},
		{ID: 3, Name: "Pommes Golden 1kg", Category: "Fruits & Légumes"},
		{ID: 4, Name: "Paquet de Pâtes Barilla 500g", Category: "Épicerie"},
		{ID: 5, Name: "Lessive liquide", Category: "Maison & Hygiène"},
	})

	if route.TotalSteps != 5 {
		t.Fatalf("expected 5 distinct aisle steps, got %d", route.TotalSteps)
	}

	ranks := make([]int, len(route.Steps))
	for i, s := range route.Steps {
		ranks[i] = s.Aisle.Rank
		if i > 0 && ranks[i] < ranks[i-1] {
			t.Errorf("route not sorted by rank: %v", ranks)
		}
	}
	if route.Steps[0].Aisle.ID != "fruits" {
		t.Errorf("expected first stop to be 'fruits' (right after the entrance), got %q", route.Steps[0].Aisle.ID)
	}

	var frozen *mcp.RouteStep
	for i := range route.Steps {
		if route.Steps[i].Aisle.ID == "surgeles-2" {
			frozen = &route.Steps[i]
		}
	}
	if frozen == nil {
		t.Fatalf("ice cream must go to the sweet freezer 'surgeles-2'")
	}
	if !frozen.ColdChain {
		t.Errorf("expected cold chain warning on the freezer step")
	}

	formatted := route.ToFormattedText()
	if !strings.Contains(formatted, "Chaîne du froid") || !strings.Contains(formatted, "Pommes Golden") {
		t.Errorf("formatted route is missing the cold chain warning or item names")
	}
}

func TestBuildOptimizedRoute_ExplicitAisleIDOverride(t *testing.T) {
	route := mcp.BuildOptimizedRoute([]models.Item{
		{ID: 10, Name: "Sauce Béchamel Maison", Category: "Épicerie", AisleID: "creme-solide"},
	})
	if route.TotalSteps != 1 || route.Steps[0].Aisle.ID != "creme-solide" {
		t.Fatalf("explicit aisle must win, got %+v", route.Steps)
	}
}

// Les anciens ids (appris par Hermes avant le nouveau plan) doivent être redirigés, pas perdus.
func TestDetectAisleForItem_LegacyAisleIDs(t *testing.T) {
	cases := map[string]string{
		"fruits-legumes": "legumes",
		"creme-liquide":  "creme-solide",
		"yaourts":        "creme-solide",
		"bio-oeufs":      "sauces-bio",
	}
	for old, want := range cases {
		got := mcp.DetectAisleForItem(models.Item{Name: "x", AisleID: old})
		if got.ID != want {
			t.Errorf("legacy %q: want %q, got %q", old, want, got.ID)
		}
	}
}

func TestDetectAisleForItem(t *testing.T) {
	cases := []struct{ name, want string }{
		{"banane", "fruits"}, {"tomates", "legumes"}, {"pommes de terre", "legumes"},
		{"lait demi-écrémé", "lait"}, {"yaourt nature", "creme-solide"}, {"beurre", "creme-solide"},
		{"crème fraîche", "creme-solide"}, {"camembert", "fromages-frais"}, {"emmental râpé", "fromages-frais"},
		{"jambon blanc", "jambon-lardons"}, {"lardons", "jambon-lardons"}, {"poulet", "volailles"},
		{"steak haché", "viandes-rouge"}, {"saumon fumé", "fourre-tout"}, {"pâtes fraîches", "pates-fraiches"},
		{"ravioli", "pates-fraiches"}, {"pizza surgelée", "surgeles"}, {"glace vanille", "surgeles-2"},
		{"petits pois surgelés", "surgeles"}, {"croissants surgelés", "surgeles-2"}, {"frites", "surgeles"},
		{"papier toilette", "hygiene"}, {"dentifrice", "hygiene"}, {"shampoing", "savons"}, {"gel douche", "savons"},
		{"liquide vaisselle", "entretien"}, {"lessive", "entretien"}, {"croquettes chat", "animaux"},
		{"litière", "animaux"}, {"coca cola", "boissons"}, {"eau", "boissons"}, {"vin rouge", "alcool"},
		{"bière", "alcool"}, {"café", "cereales-cafe"}, {"céréales", "cereales-cafe"}, {"biscuits", "gateaux-gouter"},
		{"chocolat", "gateaux-gouter"}, {"farine", "farine-sucre"}, {"sucre glace", "farine-sucre"},
		{"pain de mie", "pain-sec"}, {"oeufs", "pain-sec"}, {"baguette", "boulangerie-fraiche"},
		{"riz", "epicerie-conserves"}, {"sauce soja", "cuisine-monde"}, {"huile d'olive", "farine-sucre"},
		{"amandes", "noix-cajou"}, {"sandwich", "sandwich"}, {"quiche", "pizza-plats"}, {"bannane", "fruits"},
	}
	for _, tc := range cases {
		if got := mcp.DetectAisleForItem(models.Item{Name: tc.name, Category: "Autre"}); got.ID != tc.want {
			t.Errorf("%q: want %q, got %q", tc.name, tc.want, got.ID)
		}
	}
}

func TestEveryAisleHasKeywords(t *testing.T) {
	if len(mcp.StoreAisles) != 33 {
		t.Errorf("expected 33 aisles, got %d", len(mcp.StoreAisles))
	}
	for _, a := range mcp.StoreAisles {
		if len(a.Keywords) == 0 {
			t.Errorf("aisle %q has no dictionary terms", a.ID)
		}
	}
}

// Le backend embarque une copie du plan et du dictionnaire : elle doit être identique à celle du frontend.
func TestEmbeddedDataMatchesFrontend(t *testing.T) {
	for _, f := range []string{"store-layout.json", "dictionary.json"} {
		front, err := os.ReadFile("../../../agora-frontend/src/data/" + f)
		if err != nil {
			t.Skipf("frontend not available: %v", err)
		}
		back, err := os.ReadFile("data/" + f)
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(front, back) {
			t.Errorf("%s differs between frontend and backend: copy agora-frontend/src/data/%s to agora-backend/internal/mcp/data/", f, f)
		}
	}
}

func TestCategoryForName(t *testing.T) {
	cases := map[string]string{
		"lait de coco": "Épicerie",
		"thon en boîte": "Épicerie",
		"poulet":        "Boucherie & Poisson",
		"pommes":        "Fruits & Légumes",
		"yaourt nature": "Produits Frais",
		"baguette":      "Boulangerie",
		"zzzxqv":        "",
	}
	for in, want := range cases {
		if got := mcp.CategoryForName(in); got != want {
			t.Errorf("CategoryForName(%q) = %q, attendu %q", in, got, want)
		}
	}
}
