import React, { useEffect, useMemo, useState } from 'react';
import { Layers, List as ListIcon, CheckCircle2, ShoppingCart } from 'lucide-react';
import { Item } from '../types';
import { ItemCard } from './ItemCard';
import { computeOptimizedRoute } from '../utils/storeMapData';

interface ItemListProps {
  items: Item[];
  onToggle: (id: number) => void;
  onDelete: (id: number) => void;
}

export const ItemList: React.FC<ItemListProps> = ({ items, onToggle, onDelete }) => {
  const [groupByAisle, setGroupByAisle] = useState(true);
  const [learnedTick, setLearnedTick] = useState(0);

  // Re-classe la liste dès qu'un rayon est corrigé (par moi ou par Hermes)
  useEffect(() => {
    const bump = () => setLearnedTick((n) => n + 1);
    window.addEventListener('agora:aisle_learned', bump);
    return () => window.removeEventListener('agora:aisle_learned', bump);
  }, []);

  const pendingItems = items.filter((it) => !it.completed);
  const completedItems = items.filter((it) => it.completed);

  // Articles à acheter, groupés par rayon dans l'ordre du parcours magasin
  // (learnedTick force le recalcul après une correction de rayon)
  const aisleGroups = useMemo(
    () => computeOptimizedRoute(items.filter((it) => !it.completed)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, learnedTick]
  );

  return (
    <div className="space-y-6">
      {/* Header bar for list mode */}
      <div className="flex items-center justify-between px-1 text-xs text-zinc-400">
        <span className="font-semibold text-zinc-300">
          À acheter ({pendingItems.length})
        </span>

        {pendingItems.length > 0 && (
          <button
            onClick={() => setGroupByAisle((prev) => !prev)}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white transition"
          >
            {groupByAisle ? (
              <>
                <ListIcon className="w-3.5 h-3.5" />
                <span>Liste simple</span>
              </>
            ) : (
              <>
                <Layers className="w-3.5 h-3.5" />
                <span>Par rayon</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Empty State */}
      {pendingItems.length === 0 && completedItems.length === 0 && (
        <div className="text-center py-16 px-4 bg-zinc-900/40 rounded-3xl border border-zinc-800/60">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-zinc-800/60 flex items-center justify-center text-zinc-500 mb-3.5">
            <ShoppingCart className="w-7 h-7" />
          </div>
          <h3 className="text-base font-semibold text-zinc-200">La liste est vide</h3>
          <p className="text-xs text-zinc-400 mt-1 max-w-sm mx-auto">
            Ajoute un article ci-dessus ou demande à <span className="text-emerald-400 font-medium">Hermes</span> d'ajouter les courses pour une recette !
          </p>
        </div>
      )}

      {/* Pending Items - Grouped or Flat */}
      {pendingItems.length > 0 && (
        <div className="space-y-4">
          {groupByAisle ? (
            aisleGroups.map((step) => (
              <div key={step.aisle.id} className="space-y-2">
                <h3 className="flex items-center gap-2 text-xs font-semibold text-emerald-400/90 tracking-wide uppercase px-2">
                  <span className="w-5 h-5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] flex items-center justify-center font-mono">
                    {step.stepNumber}
                  </span>
                  <span>
                    {step.aisle.emoji} {step.aisle.shortLabel} ({step.items.length})
                  </span>
                </h3>
                <div className="space-y-2">
                  {step.items.map((item) => (
                    <ItemCard key={item.id} item={item} onToggle={onToggle} onDelete={onDelete} />
                  ))}
                </div>
              </div>
            ))
          ) : (
            <div className="space-y-2">
              {pendingItems.map((item) => (
                <ItemCard
                  key={item.id}
                  item={item}
                  onToggle={onToggle}
                  onDelete={onDelete}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Completed Items Section */}
      {completedItems.length > 0 && (
        <div className="pt-4 border-t border-zinc-900 space-y-3">
          <div className="flex items-center gap-1.5 px-1 text-xs font-semibold text-zinc-400">
            <CheckCircle2 className="w-4 h-4 text-emerald-500/80" />
            <span>Déjà dans le panier ({completedItems.length})</span>
          </div>

          <div className="space-y-2">
            {completedItems.map((item) => (
              <ItemCard
                key={item.id}
                item={item}
                onToggle={onToggle}
                onDelete={onDelete}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
