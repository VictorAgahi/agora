package models

import "time"

// Recipe statuses.
const (
	RecipePending  = "pending"  // en attente d'un swipe
	RecipeLiked    = "liked"    // swipé à droite
	RecipeDisliked = "disliked" // swipé à gauche
)

type RecipeIngredient struct {
	Name     string `json:"name"`
	Quantity string `json:"quantity,omitempty"`
}

// Recipe is a dish proposed by Hermes and swiped by the user.
type Recipe struct {
	ID          int64              `json:"id"`
	Title       string             `json:"title"`
	Description string             `json:"description,omitempty"`
	Emoji       string             `json:"emoji,omitempty"`
	Image       string             `json:"image,omitempty"` // chemin relatif de l'illustration servie par l'API
	Cuisine     string             `json:"cuisine,omitempty"`
	PrepMinutes int                `json:"prep_minutes,omitempty"`
	CookMinutes int                `json:"cook_minutes,omitempty"`
	Servings    int                `json:"servings,omitempty"`
	Difficulty  string             `json:"difficulty,omitempty"`
	Tags        []string           `json:"tags"`
	Ingredients []RecipeIngredient `json:"ingredients"`
	Steps       []string           `json:"steps"`
	Status      string             `json:"status"`
	CreatedAt   time.Time          `json:"created_at"`
	SwipedAt    *time.Time         `json:"swiped_at,omitempty"`
}

// RecipeInput is what Hermes sends through MCP.
type RecipeInput struct {
	Title       string             `json:"title" jsonschema:"required,description=Nom du plat"`
	Description string             `json:"description,omitempty" jsonschema:"description=Une ou deux phrases appétissantes"`
	Emoji       string             `json:"emoji,omitempty" jsonschema:"description=Un emoji représentatif (affiché si aucune image)"`
	ImageURL    string             `json:"image_url,omitempty" jsonschema:"description=URL http(s) publique d'une photo/illustration du plat. Agora la télécharge et la stocke."`
	ImageData   string             `json:"image_data,omitempty" jsonschema:"description=Alternative à image_url: image en base64 ou data URI (png/jpeg/webp/gif, max 5 Mo)"`
	Cuisine     string             `json:"cuisine,omitempty" jsonschema:"description=Ex: italienne, japonaise, française"`
	PrepMinutes int                `json:"prep_minutes,omitempty"`
	CookMinutes int                `json:"cook_minutes,omitempty"`
	Servings    int                `json:"servings,omitempty"`
	Difficulty  string             `json:"difficulty,omitempty" jsonschema:"description=facile, moyen ou difficile"`
	Tags        []string           `json:"tags,omitempty" jsonschema:"description=Ex: végétarien, rapide, comfort food"`
	Ingredients []RecipeIngredient `json:"ingredients" jsonschema:"required,description=Liste des ingrédients avec quantités"`
	Steps       []string           `json:"steps,omitempty" jsonschema:"description=Étapes de préparation"`
}
