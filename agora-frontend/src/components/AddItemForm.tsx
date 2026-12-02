import React, { useState } from 'react';
import { Plus, MapPin } from 'lucide-react';
import { classifyName } from '../data/dictionary';
import layout from '../data/store-layout.json';

const AISLE_NAMES = new Map((layout.aisles as { id: string; name: string }[]).map((a) => [a.id, a.name]));

interface AddItemFormProps {
  onAdd: (name: string, quantity?: string, category?: string, notes?: string) => Promise<void>;
}

export const AddItemForm: React.FC<AddItemFormProps> = ({ onAdd }) => {
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const match = name.trim() ? classifyName(name) : null;
  const detected = match ? AISLE_NAMES.get(match.aisleId) : undefined;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || submitting) return;

    setSubmitting(true);
    try {
      await onAdd(trimmed, quantity.trim() || undefined);
      setName('');
      setQuantity('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="relative z-10">
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-2.5 shadow-xl focus-within:border-emerald-500/60 focus-within:ring-2 focus-within:ring-emerald-500/20 transition-all">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ajouter un article (ex: Bananes, Lait, Café...)"
            className="flex-1 bg-transparent px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none"
          />

          <input
            type="text"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder="Qté (ex: 2kg)"
            className="w-24 bg-zinc-800/80 border border-zinc-700/60 rounded-xl px-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-emerald-500/50"
          />

          <button
            type="submit"
            disabled={!name.trim() || submitting}
            className="w-9 h-9 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:hover:bg-emerald-600 text-white flex items-center justify-center transition active:scale-95 shadow-md shadow-emerald-600/30 shrink-0"
            aria-label="Ajouter"
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>

        {/* Rayon détecté pendant la saisie */}
        {detected && (
          <div className="mt-2 pt-2 border-t border-zinc-800/80 flex items-center gap-1.5 text-xs text-zinc-400">
            <MapPin className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
            <span>Rayon : <span className="text-emerald-300 font-medium">{detected}</span></span>
          </div>
        )}
      </div>
    </form>
  );
};
