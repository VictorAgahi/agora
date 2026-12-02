import { Item } from '../types';
import layoutRaw from '../data/store-layout.json';
import { classifyName, containsSequence, termsForAisle, tokenize } from '../data/dictionary';
import { createRouter, Point } from '../data/routing';

export type StoreZone =
  | 'promo'
  | 'primeur'
  | 'boulangerie'
  | 'boissons'
  | 'epicerie'
  | 'hygiene'
  | 'boucherie'
  | 'frais'
  | 'surgeles'
  | 'caisses';

/** Couleur d'accent par zone (une seule palette pour tout le plan). */
export const ZONE_COLORS: Record<StoreZone, string> = {
  promo: '#f97316',
  primeur: '#10b981',
  boulangerie: '#f59e0b',
  boissons: '#3b82f6',
  epicerie: '#8b8cf8',
  hygiene: '#a855f7',
  boucherie: '#f43f5e',
  frais: '#38bdf8',
  surgeles: '#06b6d4',
  caisses: '#ec4899',
};

type Facing = 'N' | 'S' | 'E' | 'W';

interface LayoutAisle {
  id: string;
  name: string;
  shortLabel: string;
  category: string;
  emoji: string;
  zone: StoreZone;
  rank: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** côté du rayon où l'on se tient pour prendre les articles */
  facing: Facing;
}

interface LayoutRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StoreMarker extends LayoutRect {
  id: string;
  label: string;
  kind: 'entrance' | 'door';
}

interface StoreLayout {
  width: number;
  height: number;
  walkable: { x1: number; y1: number; x2: number; y2: number };
  start: Point;
  walls: LayoutRect[];
  markers: StoreMarker[];
  aisles: LayoutAisle[];
}

export interface StoreAisle {
  id: string;
  name: string;
  shortLabel: string;
  category: string;
  emoji: string;
  accent: string;
  zone: StoreZone;
  // SVG (viewBox 0 0 1000 1000)
  x: number;
  y: number;
  width: number;
  height: number;
  /** point de passage dans l'allée (déjà recalé sur une case libre) */
  waypoint: Point;
  /** ordre de visite optimal (petit = d'abord) */
  rank: number;
  keywords: string[];
}

const layout = layoutRaw as unknown as StoreLayout;

/** Dimensions du plan (le viewBox SVG est 0 0 STORE_W STORE_H). */
export const STORE_W = layout.width;
export const STORE_H = layout.height;
export const STORE_WALLS: LayoutRect[] = layout.walls;
export const STORE_MARKERS: StoreMarker[] = layout.markers;
/** Entrée du magasin (le tracé commence ici). */
export const STORE_ENTRANCE: Point = layout.start;
/** Sol praticable (polygone du magasin, murs exclus) pour le dessin. */
export const STORE_FLOOR_POLYGON = '264,31 1133,31 1133,1275 114,1275 114,783 19,783 19,508 264,508';

const OFFSET = 14;
function rawWaypoint(r: LayoutAisle): Point {
  switch (r.facing) {
    case 'N':
      return { x: r.x + r.w / 2, y: r.y - OFFSET };
    case 'S':
      return { x: r.x + r.w / 2, y: r.y + r.h + OFFSET - 2 };
    case 'E':
      return { x: r.x + r.w + OFFSET, y: r.y + r.h / 2 };
    case 'W':
      return { x: r.x - OFFSET, y: r.y + r.h / 2 };
  }
}

const rows = layout.aisles;

const router = createRouter(
  [
    ...rows.map((r) => ({ x: r.x, y: r.y, width: r.w, height: r.h })),
    ...layout.walls.map((w) => ({ x: w.x, y: w.y, width: w.w, height: w.h })),
    ...layout.markers.map((m) => ({ x: m.x, y: m.y, width: m.w, height: m.h })),
  ],
  { width: layout.width, height: layout.height, walkable: layout.walkable }
);

export const STORE_AISLES: StoreAisle[] = rows.map((r) => ({
  id: r.id,
  name: r.name,
  shortLabel: r.shortLabel,
  category: r.category,
  emoji: r.emoji,
  accent: ZONE_COLORS[r.zone],
  zone: r.zone,
  x: r.x,
  y: r.y,
  width: r.w,
  height: r.h,
  waypoint: router.snap(rawWaypoint(r)),
  rank: r.rank,
  keywords: termsForAisle(r.id),
}));

/**
 * Anciens identifiants de rayon (base de données, apprentissages de Hermes) → rayon actuel.
 * Permet de ne rien perdre quand le plan du magasin change.
 */
export const AISLE_ALIASES: Record<string, string> = {
  'fruits-legumes': 'legumes',
  'chips-apero': 'boissons',
  'bio-oeufs': 'sauces-bio',
  'charcuterie-traiteur': 'jambon-lardons',
  'creme-liquide': 'creme-solide',
  yaourts: 'creme-solide',
  poisson: 'fourre-tout',
};

const AISLE_BY_ID = new Map(STORE_AISLES.map((a) => [a.id, a]));
export const getAisle = (id: string): StoreAisle | undefined => AISLE_BY_ID.get(id) ?? AISLE_BY_ID.get(AISLE_ALIASES[id] ?? '');

/** Tracé réel (dans les allées) à travers une suite de points. */
export function routeThrough(points: Point[]): Point[] {
  return router.route(points);
}

/* ------------------------------------------------------------------ */
/* Apprentissage (corrections de l'utilisateur ou de Hermes)           */
/* ------------------------------------------------------------------ */

const LOCAL_STORAGE_LEARNED_KEY = 'agora_learned_aisles_v1';
const API_BASE = import.meta.env.VITE_API_URL || '';

export function getLocalLearnings(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_LEARNED_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveLocalLearnings(map: Record<string, string>) {
  try {
    localStorage.setItem(LOCAL_STORAGE_LEARNED_KEY, JSON.stringify(map));
  } catch (err) {
    console.error('Failed to save to localStorage', err);
  }
}

/** Mémorise "article → rayon" localement puis côté serveur (Hermes en profite). */
export async function learnItemAisle(itemName: string, aisleId: string): Promise<void> {
  const cleanName = itemName.toLowerCase().trim();
  if (!cleanName || !aisleId) return;

  const current = getLocalLearnings();
  current[cleanName] = aisleId;
  saveLocalLearnings(current);
  window.dispatchEvent(new CustomEvent('agora:aisle_learned', { detail: { keyword: cleanName, aisleId } }));

  try {
    await fetch(`${API_BASE}/api/learn-aisle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keyword: cleanName, aisle_id: aisleId }),
    });
  } catch (err) {
    console.warn('Backend sync failed, saved locally', err);
  }
}

/**
 * Récupère les apprentissages du serveur (dont ceux de Hermes) et les fusionne
 * avec ceux du navigateur. Les choix locaux restent prioritaires.
 */
export async function syncServerLearnings(): Promise<void> {
  try {
    const res = await fetch(`${API_BASE}/api/aisle-learnings`);
    if (!res.ok) return;
    const server: Record<string, string> = (await res.json()) || {};
    const local = getLocalLearnings();
    const merged = { ...server, ...local };
    if (JSON.stringify(merged) !== JSON.stringify(local)) {
      saveLocalLearnings(merged);
      window.dispatchEvent(new CustomEvent('agora:aisle_learned', { detail: { synced: true } }));
    }
  } catch {
    /* hors ligne : on garde le local */
  }
}

/* ------------------------------------------------------------------ */
/* Détection du rayon                                                  */
/* ------------------------------------------------------------------ */

export type DetectionSource =
  | 'explicit' // aisle_id fixé sur l'article
  | 'learned' // appris d'une correction
  | 'dictionary'
  | 'frozen'
  | 'fuzzy' // faute de frappe corrigée
  | 'category' // seulement la catégorie
  | 'unknown'; // rien trouvé

export interface AisleDetection {
  aisle: StoreAisle;
  source: DetectionSource;
  /** terme du dictionnaire / de l'apprentissage qui a déclenché le choix */
  matched?: string;
  /** false si le placement est une supposition à faire vérifier */
  confident: boolean;
}

const CATEGORY_FALLBACK: Record<string, string> = {
  'Fruits & Légumes': 'legumes',
  Boulangerie: 'boulangerie-fraiche',
  'Maison & Hygiène': 'entretien',
  Boissons: 'boissons',
  'Boucherie & Poisson': 'viandes-rouge',
  'Produits Frais': 'creme-solide',
  Épicerie: 'epicerie-conserves',
};

export function detectAisle(item: Pick<Item, 'name' | 'aisle_id' | 'category'>): AisleDetection {
  // 1. aisle_id explicite
  if (item.aisle_id) {
    const direct = getAisle(item.aisle_id);
    if (direct) return { aisle: direct, source: 'explicit', confident: true };
  }

  // 2. apprentissage : nom exact d'abord, puis mot-clé le plus long contenu dans le nom
  const learnings = getLocalLearnings();
  const nameKey = item.name.toLowerCase().trim();
  const exact = learnings[nameKey] && getAisle(learnings[nameKey]);
  if (exact) return { aisle: exact, source: 'learned', matched: nameKey, confident: true };

  const tokens = tokenize(item.name);
  let bestLearned: { kw: string; aisle: StoreAisle; len: number } | null = null;
  for (const [kw, aisleId] of Object.entries(learnings)) {
    const aisle = getAisle(aisleId);
    const kwTokens = tokenize(kw);
    if (!aisle || kwTokens.length === 0 || !containsSequence(tokens, kwTokens)) continue;
    if (!bestLearned || kwTokens.length > bestLearned.len) bestLearned = { kw, aisle, len: kwTokens.length };
  }
  if (bestLearned) return { aisle: bestLearned.aisle, source: 'learned', matched: bestLearned.kw, confident: true };

  // 3. dictionnaire
  const match = classifyName(item.name);
  const matchedAisle = match && getAisle(match.aisleId);
  if (match && matchedAisle) {
    return {
      aisle: matchedAisle,
      source: match.source,
      matched: match.term,
      confident: match.source !== 'fuzzy',
    };
  }

  // 4. catégorie
  const catAisle = item.category ? getAisle(CATEGORY_FALLBACK[item.category] ?? '') : undefined;
  if (catAisle) return { aisle: catAisle, source: 'category', confident: false };

  // 5. inconnu → épicerie, mais signalé comme incertain
  return { aisle: getAisle('epicerie-conserves')!, source: 'unknown', confident: false };
}

/** Compatibilité : rayon seul. */
export function detectAisleForItem(item: Item): StoreAisle {
  return detectAisle(item).aisle;
}

/* ------------------------------------------------------------------ */
/* Parcours                                                            */
/* ------------------------------------------------------------------ */

export interface OptimizedRouteStep {
  aisle: StoreAisle;
  stepNumber: number;
  items: Item[];
  allCompleted: boolean;
}

/** Rayons à visiter, dans l'ordre optimal : primeur → épicerie → frais → surgelés → caisses. */
export function computeOptimizedRoute(items: Item[]): OptimizedRouteStep[] {
  const aisleMap = new Map<string, Item[]>();
  for (const it of items) {
    const { aisle } = detectAisle(it);
    const list = aisleMap.get(aisle.id);
    if (list) list.push(it);
    else aisleMap.set(aisle.id, [it]);
  }

  return STORE_AISLES.filter((a) => aisleMap.has(a.id))
    .sort((a, b) => a.rank - b.rank)
    .map((aisle, idx) => {
      const aisleItems = aisleMap.get(aisle.id) || [];
      return {
        aisle,
        stepNumber: idx + 1,
        items: aisleItems,
        allCompleted: aisleItems.length > 0 && aisleItems.every((it) => it.completed),
      };
    });
}

/** Tracé complet entrée → rayons → caisses, en suivant les allées. */
export function computeRoutePath(steps: OptimizedRouteStep[]): Point[] {
  if (steps.length === 0) return [];
  const checkout = getAisle('caisses')!;
  const pts = [STORE_ENTRANCE, ...steps.filter((s) => s.aisle.id !== 'caisses').map((s) => s.aisle.waypoint), checkout.waypoint];
  return routeThrough(pts);
}
