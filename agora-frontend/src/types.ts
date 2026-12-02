export interface Item {
  id: number;
  name: string;
  quantity?: string;
  category?: string;
  aisle_id?: string;
  notes?: string;
  completed: boolean;
  created_at: string;
  updated_at: string;
}

export type Category = 
  | 'Fruits & Légumes'
  | 'Produits Frais'
  | 'Boucherie & Poisson'
  | 'Boulangerie'
  | 'Épicerie'
  | 'Boissons'
  | 'Maison & Hygiène'
  | 'Autre';

export const CATEGORIES: Category[] = [
  'Fruits & Légumes',
  'Produits Frais',
  'Boucherie & Poisson',
  'Boulangerie',
  'Épicerie',
  'Boissons',
  'Maison & Hygiène',
  'Autre',
];

export interface RecipeIngredient {
  name: string;
  quantity?: string;
}

export type RecipeStatus = 'pending' | 'liked' | 'disliked';

export interface Recipe {
  id: number;
  title: string;
  description?: string;
  emoji?: string;
  /** chemin relatif servi par l'API (absent si Hermes n'a pas fourni d'image) */
  image?: string;
  cuisine?: string;
  prep_minutes?: number;
  cook_minutes?: number;
  servings?: number;
  difficulty?: string;
  tags: string[];
  ingredients: RecipeIngredient[];
  steps: string[];
  status: RecipeStatus;
  created_at: string;
  swiped_at?: string;
}
