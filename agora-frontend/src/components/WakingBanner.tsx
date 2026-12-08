import React, { useSyncExternalStore } from 'react';
import { Loader2 } from 'lucide-react';
import { isWaking, subscribeWaking } from '../utils/api';

/** Bandeau affiche pendant que la VM du backend sort de veille (voir utils/api.ts). */
export const WakingBanner: React.FC = () => {
  const waking = useSyncExternalStore(subscribeWaking, isWaking);
  if (!waking) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-2.5 px-3.5 py-2 rounded-2xl bg-amber-950/40 border border-amber-800/50 text-amber-200 text-xs shadow-sm"
    >
      <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-amber-400" />
      <span>Agora se réveille, quelques secondes...</span>
    </div>
  );
};
