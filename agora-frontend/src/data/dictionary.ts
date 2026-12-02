/**
 * Dictionnaire produit → rayon.
 *
 * Source de vérité : `dictionary.json` ({ [aisleId]: termes[] }).
 * Ce module normalise les termes et expose un classifieur déterministe :
 *
 *  1. Les mots vides (de, du, la, d'...) et les accents sont ignorés, le pluriel aussi.
 *  2. Un terme est reconnu s'il apparaît dans le nom saisi comme suite contiguë de mots
 *     ("pomme de terre" ≠ "pomme").
 *  3. Le terme le plus spécifique gagne (plus de mots, puis plus de lettres) :
 *     "lait de coco" → Cuisine du monde, "lait" → Frais.
 *  4. "surgelé"/"congelé"/"glace" forcent le rayon Surgelés (chaîne du froid), sauf "sucre glace".
 *  5. En dernier recours : tolérance à 1-2 fautes de frappe sur les mots simples.
 */
import raw from './dictionary.json';

const DICTIONARY = raw as Record<string, string[]>;

const STOP_WORDS = new Set(['de', 'du', 'des', 'd', 'la', 'le', 'les', 'l', 'un', 'une', 'au', 'aux', 'a', 'en', 'et', 'pour']);
const FROZEN_MARKERS = new Set(['surgele', 'congele']);
const FROZEN_AISLE = 'surgeles';

/** minuscules, sans accents/ponctuation, œ→oe, espaces simples. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function stem(token: string): string {
  return token.length > 3 && (token.endsWith('s') || token.endsWith('x')) ? token.slice(0, -1) : token;
}

/** Texte → liste de mots significatifs, normalisés et au singulier. */
export function tokenize(text: string): string[] {
  const n = normalize(text);
  if (!n) return [];
  return n
    .split(' ')
    .filter((t) => !STOP_WORDS.has(t))
    .map(stem);
}

interface Entry {
  aisleId: string;
  term: string;
  tokens: string[];
}

const ENTRIES: Entry[] = [];
const BY_FIRST_TOKEN = new Map<string, Entry[]>();
const SINGLE_TOKEN = new Map<string, Entry>();

for (const [aisleId, terms] of Object.entries(DICTIONARY)) {
  for (const term of terms) {
    const tokens = tokenize(term);
    if (tokens.length === 0) continue;
    const entry: Entry = { aisleId, term, tokens };
    ENTRIES.push(entry);
    for (const tok of new Set(tokens)) {
      const bucket = BY_FIRST_TOKEN.get(tok);
      if (bucket) bucket.push(entry);
      else BY_FIRST_TOKEN.set(tok, [entry]);
    }
    if (tokens.length === 1 && !SINGLE_TOKEN.has(tokens[0])) SINGLE_TOKEN.set(tokens[0], entry);
  }
}

/** Le tableau `needle` apparaît-il à l'identique et de façon contiguë dans `hay` ? */
export function containsSequence(hay: string[], needle: string[]): boolean {
  if (needle.length === 0 || needle.length > hay.length) return false;
  outer: for (let i = 0; i <= hay.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (hay[i + j] !== needle[j]) continue outer;
    }
    return true;
  }
  return false;
}

function levenshtein(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

export type MatchSource = 'dictionary' | 'frozen' | 'fuzzy';

export interface DictionaryMatch {
  aisleId: string;
  term: string;
  source: MatchSource;
}

const cache = new Map<string, DictionaryMatch | null>();

/** Classe un nom d'article dans un rayon via le dictionnaire. `null` si inconnu. */
export function classifyName(name: string): DictionaryMatch | null {
  const tokens = tokenize(name);
  if (tokens.length === 0) return null;
  const key = tokens.join(' ');
  if (cache.has(key)) return cache.get(key)!;

  let result: DictionaryMatch | null = null;

  const frozenMarker =
    tokens.find((t) => FROZEN_MARKERS.has(t)) ??
    (tokens.includes('glace') && !tokens.includes('sucre') ? 'glace' : undefined); // "sucre glace" ≠ glace
  if (frozenMarker) {
    result = { aisleId: FROZEN_AISLE, term: frozenMarker, source: 'frozen' };
  } else {
    let best: Entry | null = null;
    let bestScore = -1;
    const seen = new Set<Entry>();
    for (const tok of tokens) {
      for (const e of BY_FIRST_TOKEN.get(tok) ?? []) {
        if (seen.has(e)) continue;
        seen.add(e);
        if (!containsSequence(tokens, e.tokens)) continue;
        const score = e.tokens.length * 100 + e.tokens.join('').length;
        if (score > bestScore) {
          best = e;
          bestScore = score;
        }
      }
    }
    if (best) {
      result = { aisleId: best.aisleId, term: best.term, source: 'dictionary' };
    } else {
      // Tolérance aux fautes de frappe ("bannane", "yaourd", "cafee")
      let bestDist = 99;
      let fuzzy: Entry | null = null;
      for (const tok of tokens) {
        if (tok.length < 5) continue;
        const max = tok.length >= 9 ? 2 : 1;
        for (const [vocab, entry] of SINGLE_TOKEN) {
          const d = levenshtein(tok, vocab, max);
          if (d <= max && d < bestDist) {
            bestDist = d;
            fuzzy = entry;
          }
        }
      }
      if (fuzzy) result = { aisleId: fuzzy.aisleId, term: fuzzy.term, source: 'fuzzy' };
    }
  }

  cache.set(key, result);
  return result;
}

/** Termes d'un rayon (pour la recherche et l'affichage). */
export function termsForAisle(aisleId: string): string[] {
  return DICTIONARY[aisleId] ?? [];
}

export function dictionaryStats() {
  return {
    aisles: Object.keys(DICTIONARY).length,
    terms: ENTRIES.length,
  };
}
