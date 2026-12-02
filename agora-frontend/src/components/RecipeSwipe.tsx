import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChefHat, Clock, Flame, Heart, ShoppingBasket, Trash2, Undo2, Users, X } from 'lucide-react';
import { Recipe } from '../types';
import { recipeImageUrl } from '../hooks/useRecipes';

interface RecipeSwipeProps {
  recipes: Recipe[];
  loading: boolean;
  error: string | null;
  onSwipe: (id: number, decision: 'like' | 'dislike' | 'reset') => void;
  onRemove: (id: number) => void;
  onAddToList: (id: number) => Promise<{ added: number; skipped: number }>;
}

const SWIPE_THRESHOLD = 110;

const GRADIENTS = [
  'from-orange-500/40 to-rose-600/40',
  'from-emerald-500/40 to-teal-600/40',
  'from-amber-400/40 to-orange-600/40',
  'from-sky-500/40 to-indigo-600/40',
  'from-fuchsia-500/40 to-purple-600/40',
  'from-lime-500/40 to-green-600/40',
];

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

const totalMinutes = (r: Recipe) => (r.prep_minutes || 0) + (r.cook_minutes || 0);

/** Illustration du plat : image fournie par Hermes, sinon dégradé + emoji. */
const RecipeIllustration: React.FC<{ recipe: Recipe; className?: string; emojiSize?: string }> = ({
  recipe,
  className = '',
  emojiSize = 'text-7xl',
}) => {
  const [failed, setFailed] = useState(false);
  const src = recipeImageUrl(recipe);
  const gradient = GRADIENTS[hash(recipe.title) % GRADIENTS.length];

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={recipe.title}
        loading="lazy"
        draggable={false}
        onError={() => setFailed(true)}
        className={`object-cover bg-zinc-800 ${className}`}
      />
    );
  }
  return (
    <div className={`bg-gradient-to-br ${gradient} flex items-center justify-center ${className}`}>
      <span className={`${emojiSize} drop-shadow-lg select-none`}>{recipe.emoji || '🍽️'}</span>
    </div>
  );
};

const MetaChips: React.FC<{ recipe: Recipe }> = ({ recipe }) => {
  const mins = totalMinutes(recipe);
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-200">
      {mins > 0 && (
        <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/40 backdrop-blur border border-white/10">
          <Clock className="w-3 h-3" /> {mins} min
        </span>
      )}
      {recipe.servings ? (
        <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/40 backdrop-blur border border-white/10">
          <Users className="w-3 h-3" /> {recipe.servings}
        </span>
      ) : null}
      {recipe.difficulty && (
        <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/40 backdrop-blur border border-white/10 capitalize">
          <Flame className="w-3 h-3" /> {recipe.difficulty}
        </span>
      )}
      {recipe.cuisine && (
        <span className="px-2 py-0.5 rounded-full bg-black/40 backdrop-blur border border-white/10 capitalize">
          {recipe.cuisine}
        </span>
      )}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Carte swipable                                                      */
/* ------------------------------------------------------------------ */

interface SwipeCardProps {
  recipe: Recipe;
  isTop: boolean;
  depth: number;
  onDecision: (d: 'like' | 'dislike') => void;
  onOpen: () => void;
  /** décision déclenchée par les boutons / le clavier */
  forced: 'like' | 'dislike' | null;
}

const SwipeCard: React.FC<SwipeCardProps> = ({ recipe, isTop, depth, onDecision, onOpen, forced }) => {
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [leaving, setLeaving] = useState<'like' | 'dislike' | null>(null);
  const start = useRef({ x: 0, y: 0, moved: false });

  const fly = (dir: 'like' | 'dislike') => {
    if (leaving) return;
    setLeaving(dir);
    setPos({ x: dir === 'like' ? 700 : -700, y: 40 });
    window.setTimeout(() => onDecision(dir), 220);
  };

  useEffect(() => {
    if (forced && isTop) fly(forced);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forced]);

  const down = (e: React.PointerEvent) => {
    if (!isTop || leaving) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, y: e.clientY, moved: false };
    setDragging(true);
  };
  const move = (e: React.PointerEvent) => {
    if (!dragging) return;
    const dx = e.clientX - start.current.x;
    const dy = e.clientY - start.current.y;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) start.current.moved = true;
    setPos({ x: dx, y: dy * 0.25 });
  };
  const up = () => {
    if (!dragging) return;
    setDragging(false);
    if (!start.current.moved) {
      setPos({ x: 0, y: 0 });
      onOpen();
    } else if (pos.x > SWIPE_THRESHOLD) fly('like');
    else if (pos.x < -SWIPE_THRESHOLD) fly('dislike');
    else setPos({ x: 0, y: 0 });
  };

  const likeOpacity = Math.max(0, Math.min(1, pos.x / SWIPE_THRESHOLD));
  const nopeOpacity = Math.max(0, Math.min(1, -pos.x / SWIPE_THRESHOLD));

  const style: React.CSSProperties = isTop
    ? {
        transform: `translate(${pos.x}px, ${pos.y}px) rotate(${pos.x / 18}deg)`,
        transition: dragging ? 'none' : 'transform 0.22s ease-out',
      }
    : {
        transform: `scale(${1 - depth * 0.05}) translateY(${depth * 12}px)`,
        transition: 'transform 0.2s ease-out',
      };

  return (
    <div
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      style={{ ...style, zIndex: 10 - depth, touchAction: 'pan-y' }}
      className={`absolute inset-0 rounded-3xl overflow-hidden border border-zinc-700/70 bg-zinc-900 shadow-2xl select-none ${
        isTop ? 'cursor-grab active:cursor-grabbing' : 'pointer-events-none'
      }`}
    >
      <RecipeIllustration recipe={recipe} className="absolute inset-0 w-full h-full" emojiSize="text-[7rem]" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent pointer-events-none" />

      {isTop && (
        <>
          <div
            style={{ opacity: likeOpacity }}
            className="absolute top-6 left-5 px-3 py-1 rounded-xl border-4 border-emerald-400 text-emerald-300 font-black text-2xl tracking-widest -rotate-12 pointer-events-none"
          >
            J'AIME
          </div>
          <div
            style={{ opacity: nopeOpacity }}
            className="absolute top-6 right-5 px-3 py-1 rounded-xl border-4 border-rose-400 text-rose-300 font-black text-2xl tracking-widest rotate-12 pointer-events-none"
          >
            NON
          </div>
        </>
      )}

      <div className="absolute bottom-0 inset-x-0 p-4 space-y-2 pointer-events-none">
        <MetaChips recipe={recipe} />
        <h3 className="text-xl font-extrabold text-white leading-tight drop-shadow">{recipe.title}</h3>
        {recipe.description && <p className="text-xs text-zinc-200/90 line-clamp-2">{recipe.description}</p>}
        {recipe.tags.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {recipe.tags.slice(0, 4).map((t) => (
              <span key={t} className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-zinc-200">
                #{t}
              </span>
            ))}
          </div>
        )}
        <p className="text-[10px] text-zinc-400">Touche la carte pour voir les ingrédients</p>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Fiche détaillée                                                     */
/* ------------------------------------------------------------------ */

const RecipeSheet: React.FC<{
  recipe: Recipe;
  onClose: () => void;
  children?: React.ReactNode;
}> = ({ recipe, onClose, children }) => (
  <div
    className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
    onClick={onClose}
  >
    <div
      className="bg-zinc-900 border border-zinc-700/80 rounded-t-3xl sm:rounded-3xl w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-2xl"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="relative">
        <RecipeIllustration recipe={recipe} className="w-full h-52" emojiSize="text-8xl" />
        <button
          onClick={onClose}
          aria-label="Fermer"
          className="absolute top-3 right-3 p-2 rounded-full bg-black/60 text-white hover:bg-black/80"
        >
          <X className="w-4 h-4" />
        </button>
        <div className="absolute bottom-2 left-3">
          <MetaChips recipe={recipe} />
        </div>
      </div>

      <div className="p-4 space-y-4">
        <div>
          <h3 className="text-lg font-extrabold text-white">{recipe.title}</h3>
          {recipe.description && <p className="text-xs text-zinc-400 mt-1">{recipe.description}</p>}
        </div>

        <div>
          <h4 className="text-xs font-semibold text-emerald-400 uppercase tracking-wide mb-1.5">
            Ingrédients ({recipe.ingredients.length})
          </h4>
          <ul className="space-y-1">
            {recipe.ingredients.map((ing, i) => (
              <li key={i} className="flex justify-between gap-3 text-sm text-zinc-200 border-b border-zinc-800/70 pb-1">
                <span>{ing.name}</span>
                {ing.quantity && <span className="text-zinc-400 font-mono text-xs shrink-0">{ing.quantity}</span>}
              </li>
            ))}
          </ul>
        </div>

        {recipe.steps.length > 0 && (
          <div>
            <h4 className="text-xs font-semibold text-emerald-400 uppercase tracking-wide mb-1.5">Préparation</h4>
            <ol className="space-y-2">
              {recipe.steps.map((s, i) => (
                <li key={i} className="flex gap-2.5 text-sm text-zinc-300">
                  <span className="w-5 h-5 rounded-full bg-zinc-800 text-[11px] font-mono flex items-center justify-center shrink-0 mt-0.5">
                    {i + 1}
                  </span>
                  <span>{s}</span>
                </li>
              ))}
            </ol>
          </div>
        )}

        {children}
      </div>
    </div>
  </div>
);

/* ------------------------------------------------------------------ */
/* Écran principal                                                     */
/* ------------------------------------------------------------------ */

export const RecipeSwipe: React.FC<RecipeSwipeProps> = ({ recipes, loading, error, onSwipe, onRemove, onAddToList }) => {
  const [tab, setTab] = useState<'swipe' | 'liked'>('swipe');
  const [open, setOpen] = useState<Recipe | null>(null);
  const [forced, setForced] = useState<'like' | 'dislike' | null>(null);
  const [history, setHistory] = useState<number[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pending = useMemo(() => recipes.filter((r) => r.status === 'pending'), [recipes]);
  const liked = useMemo(() => recipes.filter((r) => r.status === 'liked'), [recipes]);
  const stack = pending.slice(0, 3);
  const top = stack[0];

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3500);
  };

  const decide = (id: number, d: 'like' | 'dislike') => {
    setForced(null);
    setOpen(null);
    setHistory((h) => [...h, id]);
    onSwipe(id, d);
  };

  const undo = () => {
    const last = history[history.length - 1];
    if (last === undefined) return;
    setHistory((h) => h.slice(0, -1));
    onSwipe(last, 'reset');
  };

  // Flèches du clavier (desktop)
  useEffect(() => {
    if (tab !== 'swipe' || open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setForced('like');
      else if (e.key === 'ArrowLeft') setForced('dislike');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab, open]);

  const addToList = async (r: Recipe) => {
    setBusy(true);
    try {
      const { added, skipped } = await onAddToList(r.id);
      showToast(
        added === 0
          ? 'Tous les ingrédients sont déjà dans ta liste ✅'
          : `${added} ingrédient${added > 1 ? 's' : ''} ajouté${added > 1 ? 's' : ''} aux courses${
              skipped ? ` (${skipped} déjà présent${skipped > 1 ? 's' : ''})` : ''
            } 🛒`
      );
    } catch {
      showToast("Impossible d'ajouter les ingrédients");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="h-[420px] rounded-3xl bg-zinc-900/40 border border-zinc-800/40 animate-pulse" />;
  }

  return (
    <div className="space-y-3">
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] max-w-sm w-[90%] p-3.5 bg-emerald-950/95 border border-emerald-500/50 rounded-2xl shadow-2xl text-emerald-200 text-xs text-center">
          {toast}
        </div>
      )}
      {error && <div className="p-3 rounded-2xl bg-red-950/40 border border-red-800/60 text-red-300 text-xs">{error}</div>}

      <div className="flex p-1 bg-zinc-900/90 border border-zinc-800/90 rounded-2xl">
        {(
          [
            ['swipe', `À swiper (${pending.length})`],
            ['liked', `Favoris (${liked.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`flex-1 py-1.5 rounded-xl text-xs font-semibold transition ${
              tab === key ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'swipe' && (
        <>
          {top ? (
            <>
              <div className="relative w-full aspect-[3/4] max-h-[560px] mx-auto">
                {stack
                  .map((r, i) => ({ r, i }))
                  .reverse()
                  .map(({ r, i }) => (
                    <SwipeCard
                      key={r.id}
                      recipe={r}
                      isTop={i === 0}
                      depth={i}
                      forced={i === 0 ? forced : null}
                      onDecision={(d) => decide(r.id, d)}
                      onOpen={() => setOpen(r)}
                    />
                  ))}
              </div>

              <div className="flex items-center justify-center gap-5 pt-1">
                <button
                  type="button"
                  onClick={undo}
                  disabled={history.length === 0}
                  aria-label="Annuler le dernier swipe"
                  className="w-11 h-11 rounded-full bg-zinc-900 border border-zinc-700 text-amber-400 flex items-center justify-center disabled:opacity-30 active:scale-90 transition"
                >
                  <Undo2 className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setForced('dislike')}
                  aria-label="Je n'aime pas"
                  className="w-16 h-16 rounded-full bg-zinc-900 border-2 border-rose-500/60 text-rose-400 flex items-center justify-center active:scale-90 transition shadow-lg shadow-rose-950/40"
                >
                  <X className="w-8 h-8" />
                </button>
                <button
                  type="button"
                  onClick={() => setForced('like')}
                  aria-label="J'aime"
                  className="w-16 h-16 rounded-full bg-zinc-900 border-2 border-emerald-500/60 text-emerald-400 flex items-center justify-center active:scale-90 transition shadow-lg shadow-emerald-950/40"
                >
                  <Heart className="w-8 h-8" />
                </button>
                <div className="w-11" />
              </div>
              <p className="text-center text-[11px] text-zinc-500">Glisse à droite pour aimer, à gauche pour passer</p>
            </>
          ) : (
            <div className="text-center py-16 px-4 bg-zinc-900/40 rounded-3xl border border-zinc-800/60">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-zinc-800/60 flex items-center justify-center text-zinc-500 mb-3.5">
                <ChefHat className="w-7 h-7" />
              </div>
              <h3 className="text-base font-semibold text-zinc-200">Plus de recettes à swiper</h3>
              <p className="text-xs text-zinc-400 mt-1 max-w-sm mx-auto">
                Demande à <span className="text-emerald-400 font-medium">Hermes</span> de te proposer de nouvelles
                recettes : elles apparaîtront ici en direct.
              </p>
              {history.length > 0 && (
                <button onClick={undo} className="mt-4 text-xs text-amber-400 underline">
                  Annuler le dernier swipe
                </button>
              )}
            </div>
          )}
        </>
      )}

      {tab === 'liked' && (
        <div className="space-y-2">
          {liked.length === 0 ? (
            <div className="text-center py-14 text-xs text-zinc-500 bg-zinc-900/40 rounded-3xl border border-zinc-800/60">
              Aucun favori pour l'instant — swipe à droite sur les recettes qui te font envie 💚
            </div>
          ) : (
            liked.map((r) => (
              <div key={r.id} className="flex items-center gap-3 p-2.5 rounded-2xl bg-zinc-900/80 border border-zinc-800/80">
                <button onClick={() => setOpen(r)} className="flex items-center gap-3 flex-1 min-w-0 text-left">
                  <RecipeIllustration recipe={r} className="w-16 h-16 rounded-xl shrink-0" emojiSize="text-3xl" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-zinc-100 truncate">{r.title}</div>
                    <div className="text-[11px] text-zinc-400">
                      {totalMinutes(r) > 0 ? `${totalMinutes(r)} min · ` : ''}
                      {r.ingredients.length} ingrédients
                    </div>
                  </div>
                </button>
                <button
                  onClick={() => addToList(r)}
                  disabled={busy}
                  aria-label="Ajouter les ingrédients aux courses"
                  title="Ajouter les ingrédients aux courses"
                  className="p-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 active:scale-95 transition shrink-0"
                >
                  <ShoppingBasket className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {open && (
        <RecipeSheet recipe={open} onClose={() => setOpen(null)}>
          {open.status === 'pending' ? (
            <div className="flex gap-3 pt-1">
              <button
                onClick={() => decide(open.id, 'dislike')}
                className="flex-1 py-2.5 rounded-xl border border-rose-500/50 text-rose-300 text-sm font-semibold flex items-center justify-center gap-1.5"
              >
                <X className="w-4 h-4" /> Non merci
              </button>
              <button
                onClick={() => decide(open.id, 'like')}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold flex items-center justify-center gap-1.5"
              >
                <Heart className="w-4 h-4" /> J'aime
              </button>
            </div>
          ) : (
            <div className="flex gap-3 pt-1">
              <button
                onClick={() => {
                  onRemove(open.id);
                  setOpen(null);
                }}
                aria-label="Supprimer la recette"
                className="p-2.5 rounded-xl border border-zinc-700 text-zinc-400 hover:text-rose-300"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                onClick={() => addToList(open)}
                disabled={busy}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Check className="w-4 h-4" /> Ajouter les ingrédients aux courses
              </button>
            </div>
          )}
        </RecipeSheet>
      )}
    </div>
  );
};
