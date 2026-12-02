import { useCallback, useEffect, useState } from 'react';
import { Recipe } from '../types';
import { triggerHaptic, playPopSound } from '../utils/feedback';

const API_BASE = import.meta.env.VITE_API_URL || '';

export function useRecipes() {
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchRecipes = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/recipes?status=all`);
      if (!res.ok) throw new Error('Impossible de charger les recettes');
      setRecipes((await res.json()) || []);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Impossible de joindre le serveur');
    } finally {
      setLoading(false);
    }
  }, []);

  // Chargement + temps réel : dès qu'Hermes ajoute des recettes, les cartes apparaissent
  useEffect(() => {
    fetchRecipes();
    const es = new EventSource(`${API_BASE}/api/stream`);
    const refresh = () => fetchRecipes();
    es.addEventListener('recipes_added', refresh);
    es.addEventListener('recipe_updated', refresh);
    es.addEventListener('recipe_deleted', refresh);
    return () => es.close();
  }, [fetchRecipes]);

  const swipe = useCallback(
    async (id: number, decision: 'like' | 'dislike' | 'reset') => {
      triggerHaptic(decision === 'like' ? 30 : 15);
      if (decision !== 'reset') playPopSound(decision === 'like' ? 'check' : 'uncheck');

      const status = decision === 'like' ? 'liked' : decision === 'dislike' ? 'disliked' : 'pending';
      // optimiste : la carte disparaît tout de suite
      setRecipes((prev) => prev.map((r) => (r.id === id ? { ...r, status } : r)));
      try {
        const res = await fetch(`${API_BASE}/api/recipes/${id}/swipe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ decision }),
        });
        if (!res.ok) throw new Error();
      } catch {
        setError('Le swipe n’a pas pu être enregistré');
        fetchRecipes();
      }
    },
    [fetchRecipes]
  );

  const remove = useCallback(
    async (id: number) => {
      setRecipes((prev) => prev.filter((r) => r.id !== id));
      try {
        await fetch(`${API_BASE}/api/recipes/${id}`, { method: 'DELETE' });
      } catch {
        fetchRecipes();
      }
    },
    [fetchRecipes]
  );

  /** Ajoute les ingrédients à la liste de courses (ceux déjà présents sont ignorés). */
  const addToShoppingList = useCallback(async (id: number): Promise<{ added: number; skipped: number }> => {
    const res = await fetch(`${API_BASE}/api/recipes/${id}/add-to-list`, { method: 'POST' });
    if (!res.ok) throw new Error("Impossible d'ajouter les ingrédients");
    return res.json();
  }, []);

  return { recipes, loading, error, swipe, remove, addToShoppingList, refresh: fetchRecipes };
}

export function recipeImageUrl(r: Pick<Recipe, 'image'>): string | null {
  return r.image ? `${API_BASE}${r.image}` : null;
}
