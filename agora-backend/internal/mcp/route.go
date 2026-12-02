package mcp

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"fmt"
	"sort"
	"strings"

	"github.com/victoragahi/agora/agora-backend/internal/models"
)

// Le plan et le dictionnaire sont les MÊMES fichiers que ceux du frontend
// (agora-frontend/src/data/*.json) ; un test vérifie qu'ils restent identiques.
//
//go:embed data/store-layout.json
var layoutJSON []byte

//go:embed data/dictionary.json
var dictionaryJSON []byte

// AisleInfo décrit un rayon du magasin.
type AisleInfo struct {
	ID       string   `json:"id"`
	Name     string   `json:"name"`
	Location string   `json:"location"`
	Rank     int      `json:"rank"`
	Zone     string   `json:"-"`
	Keywords []string `json:"-"`
}

const (
	frozenSalty = "surgeles"
	frozenSweet = "surgeles-2"
)

var zoneLabels = map[string]string{
	"promo":       "Zone promos",
	"primeur":     "Fruits & légumes",
	"boulangerie": "Boulangerie",
	"boissons":    "Boissons",
	"epicerie":    "Épicerie",
	"hygiene":     "Hygiène & maison",
	"boucherie":   "Boucherie / charcuterie",
	"frais":       "Produits frais",
	"surgeles":    "Surgelés",
	"caisses":     "Caisses",
}

var facingLabels = map[string]string{"N": "côté nord", "S": "côté sud", "E": "côté est", "W": "côté ouest"}

// Anciens identifiants de rayon (base, apprentissages de Hermes) → rayon actuel.
var aisleAliases = map[string]string{
	"fruits-legumes":       "legumes",
	"chips-apero":          "boissons",
	"bio-oeufs":            "sauces-bio",
	"charcuterie-traiteur": "jambon-lardons",
	"creme-liquide":        "creme-solide",
	"yaourts":              "creme-solide",
	"poisson":              "fourre-tout",
}

var categoryFallback = map[string]string{
	"Fruits & Légumes":    "legumes",
	"Boulangerie":         "boulangerie-fraiche",
	"Maison & Hygiène":    "entretien",
	"Boissons":            "boissons",
	"Boucherie & Poisson": "viandes-rouge",
	"Produits Frais":      "creme-solide",
}

const defaultAisle = "epicerie-conserves"

// StoreAisles : rayons du magasin (ordre du fichier de plan).
var StoreAisles []AisleInfo

type dictEntry struct {
	aisleID string
	tokens  []string
}

var (
	dictEntries   []*dictEntry
	byToken       = map[string][]*dictEntry{}
	singleTokens  []string
	singleByToken = map[string]*dictEntry{}
	aisleIndex    = map[string]int{}
)

func init() {
	var layout struct {
		Aisles []struct {
			ID     string `json:"id"`
			Name   string `json:"name"`
			Zone   string `json:"zone"`
			Rank   int    `json:"rank"`
			Facing string `json:"facing"`
		} `json:"aisles"`
	}
	if err := json.Unmarshal(layoutJSON, &layout); err != nil {
		panic("store-layout.json invalide: " + err.Error())
	}
	for i, a := range layout.Aisles {
		StoreAisles = append(StoreAisles, AisleInfo{
			ID:       a.ID,
			Name:     a.Name,
			Location: strings.TrimSpace(zoneLabels[a.Zone] + " — " + facingLabels[a.Facing]),
			Rank:     a.Rank,
			Zone:     a.Zone,
		})
		aisleIndex[a.ID] = i
	}

	// Décodage ordonné : l'ordre du dictionnaire sert à départager les égalités (comme côté frontend).
	dec := json.NewDecoder(bytes.NewReader(dictionaryJSON))
	if _, err := dec.Token(); err != nil { // {
		panic("dictionary.json invalide: " + err.Error())
	}
	for dec.More() {
		keyTok, err := dec.Token()
		if err != nil {
			panic(err)
		}
		aisleID := keyTok.(string)
		var terms []string
		if err := dec.Decode(&terms); err != nil {
			panic("dictionary.json invalide: " + err.Error())
		}
		idx, ok := aisleIndex[aisleID]
		if !ok {
			panic("dictionary.json: rayon inconnu " + aisleID)
		}
		StoreAisles[idx].Keywords = terms
		for _, term := range terms {
			toks := tokenize(term)
			if len(toks) == 0 {
				continue
			}
			e := &dictEntry{aisleID: aisleID, tokens: toks}
			dictEntries = append(dictEntries, e)
			seen := map[string]bool{}
			for _, t := range toks {
				if seen[t] {
					continue
				}
				seen[t] = true
				byToken[t] = append(byToken[t], e)
			}
			if len(toks) == 1 {
				if _, dup := singleByToken[toks[0]]; !dup {
					singleByToken[toks[0]] = e
					singleTokens = append(singleTokens, toks[0])
				}
			}
		}
	}
}

var stopWords = map[string]bool{
	"de": true, "du": true, "des": true, "d": true, "la": true, "le": true, "les": true, "l": true,
	"un": true, "une": true, "au": true, "aux": true, "a": true, "en": true, "et": true, "pour": true,
}

var frozenMarkers = map[string]bool{"surgele": true, "surgelee": true, "congele": true, "congelee": true}

// Rayons « sucrés » dont la version surgelée va au congélateur sucré (glaces, desserts, viennoiseries).
var sweetSources = map[string]bool{"fruits": true, "boulangerie-fraiche": true, "pain-sec": true, "gateaux-gouter": true}

var accentFold = map[rune]string{
	'à': "a", 'â': "a", 'ä': "a", 'á': "a", 'ã': "a", 'å': "a",
	'ç': "c",
	'é': "e", 'è': "e", 'ê': "e", 'ë': "e",
	'î': "i", 'ï': "i", 'í': "i", 'ì': "i",
	'ñ': "n",
	'ô': "o", 'ö': "o", 'ó': "o", 'ò': "o", 'õ': "o",
	'ù': "u", 'û': "u", 'ü': "u", 'ú': "u",
	'ý': "y", 'ÿ': "y",
	'œ': "oe", 'æ': "ae",
}

// normalize : minuscules, sans accents/ponctuation, espaces simples (miroir du frontend).
func normalize(text string) string {
	var b strings.Builder
	space := true
	for _, r := range strings.ToLower(text) {
		if rep, ok := accentFold[r]; ok {
			b.WriteString(rep)
			space = false
			continue
		}
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			space = false
			continue
		}
		if !space {
			b.WriteByte(' ')
			space = true
		}
	}
	return strings.TrimSpace(b.String())
}

func stem(t string) string {
	if len(t) > 3 && (strings.HasSuffix(t, "s") || strings.HasSuffix(t, "x")) {
		return t[:len(t)-1]
	}
	return t
}

func tokenize(text string) []string {
	n := normalize(text)
	if n == "" {
		return nil
	}
	var out []string
	for _, t := range strings.Split(n, " ") {
		if stopWords[t] {
			continue
		}
		out = append(out, stem(t))
	}
	return out
}

func containsSequence(hay, needle []string) bool {
	if len(needle) == 0 || len(needle) > len(hay) {
		return false
	}
outer:
	for i := 0; i <= len(hay)-len(needle); i++ {
		for j := range needle {
			if hay[i+j] != needle[j] {
				continue outer
			}
		}
		return true
	}
	return false
}

func levenshtein(a, b string, max int) int {
	if d := len(a) - len(b); d > max || -d > max {
		return max + 1
	}
	prev := make([]int, len(b)+1)
	for i := range prev {
		prev[i] = i
	}
	for i := 1; i <= len(a); i++ {
		cur := make([]int, len(b)+1)
		cur[0] = i
		rowMin := i
		for j := 1; j <= len(b); j++ {
			cost := 1
			if a[i-1] == b[j-1] {
				cost = 0
			}
			v := prev[j] + 1
			if cur[j-1]+1 < v {
				v = cur[j-1] + 1
			}
			if prev[j-1]+cost < v {
				v = prev[j-1] + cost
			}
			cur[j] = v
			if v < rowMin {
				rowMin = v
			}
		}
		if rowMin > max {
			return max + 1
		}
		prev = cur
	}
	return prev[len(b)]
}

func bestEntry(tokens []string) *dictEntry {
	var best *dictEntry
	bestScore := -1
	seen := map[*dictEntry]bool{}
	for _, tok := range tokens {
		for _, e := range byToken[tok] {
			if seen[e] {
				continue
			}
			seen[e] = true
			if !containsSequence(tokens, e.tokens) {
				continue
			}
			score := len(e.tokens)*100 + len(strings.Join(e.tokens, ""))
			if score > bestScore {
				best, bestScore = e, score
			}
		}
	}
	return best
}

// classifyName : rayon du dictionnaire pour un nom d'article ("" si inconnu). Miroir de classifyName côté frontend.
func classifyName(name string) string {
	tokens := tokenize(name)
	if len(tokens) == 0 {
		return ""
	}
	var frozen, iceCream, sugar bool
	for _, t := range tokens {
		if frozenMarkers[t] {
			frozen = true
		}
		if t == "glace" {
			iceCream = true
		}
		if t == "sucre" {
			sugar = true
		}
	}
	iceCream = iceCream && !sugar

	best := bestEntry(tokens)
	switch {
	case iceCream:
		return frozenSweet
	case frozen:
		switch {
		case best == nil:
			return frozenSalty
		case best.aisleID == frozenSalty || best.aisleID == frozenSweet:
			return best.aisleID
		case sweetSources[best.aisleID]:
			return frozenSweet
		}
		return frozenSalty
	case best != nil:
		return best.aisleID
	}

	// tolérance aux fautes de frappe
	bestDist := 99
	var fuzzy *dictEntry
	for _, tok := range tokens {
		if len(tok) < 5 {
			continue
		}
		max := 1
		if len(tok) >= 9 {
			max = 2
		}
		for _, vocab := range singleTokens {
			if d := levenshtein(tok, vocab, max); d <= max && d < bestDist {
				bestDist = d
				fuzzy = singleByToken[vocab]
			}
		}
	}
	if fuzzy != nil {
		return fuzzy.aisleID
	}
	return ""
}

func getAisleByID(id string) AisleInfo {
	if i, ok := aisleIndex[id]; ok {
		return StoreAisles[i]
	}
	if alias, ok := aisleAliases[id]; ok {
		return StoreAisles[aisleIndex[alias]]
	}
	return StoreAisles[aisleIndex[defaultAisle]]
}

func hasAisle(id string) bool {
	if _, ok := aisleIndex[id]; ok {
		return true
	}
	_, ok := aliasOK(id)
	return ok
}

func aliasOK(id string) (string, bool) { a, ok := aisleAliases[id]; return a, ok }

// DetectAisleForItem : rayon explicite → dictionnaire → catégorie → épicerie.
func DetectAisleForItem(item models.Item) AisleInfo {
	if item.AisleID != "" && hasAisle(item.AisleID) {
		return getAisleByID(item.AisleID)
	}
	if id := classifyName(item.Name); id != "" {
		return getAisleByID(id)
	}
	if id, ok := categoryFallback[item.Category]; ok {
		return getAisleByID(id)
	}
	return getAisleByID(defaultAisle)
}

type RouteStep struct {
	StepNumber int           `json:"step_number"`
	Aisle      AisleInfo     `json:"aisle"`
	Items      []models.Item `json:"items"`
	ItemCount  int           `json:"item_count"`
	ColdChain  bool          `json:"cold_chain_warning,omitempty"`
}

type OptimizedShoppingRoute struct {
	TotalSteps int         `json:"total_steps"`
	TotalItems int         `json:"total_items"`
	Steps      []RouteStep `json:"steps"`
}

func BuildOptimizedRoute(items []models.Item) OptimizedShoppingRoute {
	aisleGroups := make(map[string][]models.Item)
	for _, it := range items {
		aisle := DetectAisleForItem(it)
		aisleGroups[aisle.ID] = append(aisleGroups[aisle.ID], it)
	}

	var activeAisles []AisleInfo
	for _, a := range StoreAisles {
		if len(aisleGroups[a.ID]) > 0 {
			activeAisles = append(activeAisles, a)
		}
	}

	sort.Slice(activeAisles, func(i, j int) bool {
		return activeAisles[i].Rank < activeAisles[j].Rank
	})

	var steps []RouteStep
	totalItemsCount := 0
	for i, aisle := range activeAisles {
		groupItems := aisleGroups[aisle.ID]
		totalItemsCount += len(groupItems)
		steps = append(steps, RouteStep{
			StepNumber: i + 1,
			Aisle:      aisle,
			Items:      groupItems,
			ItemCount:  len(groupItems),
			ColdChain:  aisle.ID == frozenSalty || aisle.ID == frozenSweet,
		})
	}

	return OptimizedShoppingRoute{
		TotalSteps: len(steps),
		TotalItems: totalItemsCount,
		Steps:      steps,
	}
}

func (r *OptimizedShoppingRoute) ToFormattedText() string {
	if r.TotalSteps == 0 {
		return "🛒 Aucun article à acheter sur la liste de courses. Parcours vide."
	}

	var sb strings.Builder
	sb.WriteString(fmt.Sprintf("🛒 PARCOURS DE COURSES OPTIMISÉ AGORA (%d étapes, %d articles) :\n", r.TotalSteps, r.TotalItems))
	sb.WriteString("🚩 Départ : Entrée principale du magasin\n\n")

	for _, step := range r.Steps {
		coldWarning := ""
		if step.ColdChain {
			coldWarning = " ❄️ [ATTENTION : Chaîne du froid - Prélever en dernier avant les caisses !]"
		}
		sb.WriteString(fmt.Sprintf("📍 [Étape %d/%d] %s%s\n", step.StepNumber, r.TotalSteps, step.Aisle.Name, coldWarning))
		sb.WriteString(fmt.Sprintf("   Emplacement : %s\n", step.Aisle.Location))
		for _, it := range step.Items {
			status := "[ ]"
			if it.Completed {
				status = "[x]"
			}
			qty := ""
			if it.Quantity != "" {
				qty = fmt.Sprintf(" (%s)", it.Quantity)
			}
			notes := ""
			if it.Notes != "" {
				notes = fmt.Sprintf(" - Note: %s", it.Notes)
			}
			sb.WriteString(fmt.Sprintf("   • %s ID:%d | %s%s%s\n", status, it.ID, it.Name, qty, notes))
		}
		sb.WriteString("\n")
	}

	sb.WriteString("🏁 Arrivée : Passer en Caisses & Sortie\n\n")
	sb.WriteString("--- JSON DATA ---\n")
	rawJSON, _ := json.MarshalIndent(r, "", "  ")
	sb.WriteString(string(rawJSON))

	return sb.String()
}

// Catégories de l'application correspondant à chaque zone du plan.
var zoneCategory = map[string]string{
	"primeur":     "Fruits & Légumes",
	"boulangerie": "Boulangerie",
	"boissons":    "Boissons",
	"epicerie":    "Épicerie",
	"hygiene":     "Maison & Hygiène",
	"boucherie":   "Boucherie & Poisson",
	"frais":       "Produits Frais",
	"surgeles":    "Produits Frais",
}

// Rayons dont la catégorie diffère de celle de leur zone.
var aisleCategory = map[string]string{
	"lait":           "Produits Frais",
	"pain-sec":       "Boulangerie",
	"animaux":        "Maison & Hygiène",
	"fourre-tout":    "Produits Frais",
	"alcool":         "Boissons",
	"noix-cajou":     "Épicerie",
	"jambon-lardons": "Boucherie & Poisson",
}

// CategoryForName déduit la catégorie de l'application depuis le dictionnaire du plan ("" si inconnu).
func CategoryForName(name string) string {
	id := classifyName(name)
	if id == "" {
		return ""
	}
	if c, ok := aisleCategory[id]; ok {
		return c
	}
	return zoneCategory[getAisleByID(id).Zone]
}
