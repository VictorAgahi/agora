/**
 * Client HTTP de l'API Agora, tolerant a la mise en veille de la VM.
 *
 * Devant le backend, une passerelle eteint la VM apres une heure sans activite et la
 * rallume a la demande (20 a 45 s). Pendant ce temps, elle repond de deux facons :
 *  - elle garde la requete jusqu'a ce que le backend reponde (jusqu'a ~90 s) ;
 *  - ou elle repond 503 + `Retry-After` avec `{"error":"app_asleep", ...}` : la requete
 *    n'a pas ete transmise, on peut la renvoyer sans risque, ecriture comprise.
 *
 * L'app etant servie par le service worker, la page d'attente de la passerelle n'est
 * jamais affichee : c'est ce module qui alimente le bandeau "Agora se reveille".
 */

export const API_BASE = import.meta.env.VITE_API_URL || '';

/** Au-dela, une requete encore en cours affiche le bandeau. */
export const SLOW_MS = 3_000;
/** Attente totale maximale d'une requete (reessais compris). */
export const MAX_WAIT_MS = 120_000;
/** Duree de vie maximale du bandeau sans nouveau signal de reveil. */
export const WAKING_MAX_MS = 60_000;
/** En-tete ajoute par le service worker a une reponse servie depuis son cache. */
export const CACHE_MARK_HEADER = 'X-Agora-Cache';

const DEFAULT_RETRY_AFTER_MS = 5_000;
const NETWORK_RETRY_MIN_MS = 2_000;
const NETWORK_RETRY_MAX_MS = 10_000;

/* ------------------------------------------------------------------ */
/* Etat global "le backend se reveille"                                */
/* ------------------------------------------------------------------ */

let waking = false;
let wakingTimer: ReturnType<typeof setTimeout> | undefined;
const wakingListeners = new Set<() => void>();
const awakeListeners = new Set<() => void>();

export function isWaking(): boolean {
  return waking;
}

export function subscribeWaking(cb: () => void): () => void {
  wakingListeners.add(cb);
  return () => wakingListeners.delete(cb);
}

function setWaking(value: boolean) {
  clearTimeout(wakingTimer);
  wakingTimer = undefined;
  // Filet de securite : le bandeau ne reste jamais affiche indefiniment.
  if (value) wakingTimer = setTimeout(() => setWaking(false), WAKING_MAX_MS);
  if (waking === value) return;
  waking = value;
  wakingListeners.forEach((cb) => cb());
}

/** Appele des qu'on a la preuve que le backend repond (reponse fraiche, flux temps reel ouvert). */
export function markBackendAwake() {
  setWaking(false);
  awakeListeners.forEach((cb) => cb());
}

/** Prevenu quand le backend repond de nouveau (sert a rouvrir le flux temps reel sans attendre). */
export function onBackendAwake(cb: () => void): () => void {
  awakeListeners.add(cb);
  return () => awakeListeners.delete(cb);
}

/* ------------------------------------------------------------------ */
/* Requetes                                                            */
/* ------------------------------------------------------------------ */

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

async function isAppAsleep(res: Response): Promise<boolean> {
  if (res.status !== 503) return false;
  try {
    const body = await res.clone().json();
    return body?.error === 'app_asleep';
  } catch {
    return false;
  }
}

function retryAfterMs(res: Response): number {
  // En cross-origin, Retry-After n'est lisible que s'il est expose (sinon null : 5 s par defaut).
  const seconds = Number(res.headers.get('Retry-After'));
  if (!Number.isFinite(seconds) || seconds <= 0) return DEFAULT_RETRY_AFTER_MS;
  return Math.min(Math.max(seconds * 1000, 1_000), 15_000);
}

/**
 * `fetch` vers l'API (chemin relatif a `VITE_API_URL`), avec reessais pendant le reveil :
 *  - 503 `app_asleep` : reessai en respectant `Retry-After`, quelle que soit la methode
 *    (la passerelle n'a pas transmis la requete) ;
 *  - erreur reseau : reessai pour GET/HEAD seulement. Une ecriture a pu etre traitee
 *    avant la coupure : la renvoyer risquerait un doublon, l'erreur remonte donc tout de suite.
 * Au-dela de `MAX_WAIT_MS`, la derniere reponse (ou erreur) est rendue a l'appelant.
 * Le corps de `init` doit pouvoir etre renvoye (chaine JSON).
 */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const method = (init.method || 'GET').toUpperCase();
  const isRead = method === 'GET' || method === 'HEAD';
  const start = Date.now();
  const budgetLeft = (wait: number) => Date.now() - start + wait <= MAX_WAIT_MS;
  let networkDelay = NETWORK_RETRY_MIN_MS;

  const slowTimer = setTimeout(() => {
    if (!isOffline()) setWaking(true);
  }, SLOW_MS);

  try {
    for (;;) {
      let res: Response;
      try {
        res = await fetch(`${API_BASE}${path}`, init);
      } catch (err) {
        const wait = networkDelay;
        networkDelay = Math.min(networkDelay * 2, NETWORK_RETRY_MAX_MS);
        if (!isRead || isOffline() || !budgetLeft(wait)) {
          if (waking) setWaking(false); // l'erreur prend le relais du bandeau
          throw err;
        }
        await sleep(wait);
        continue;
      }

      if (await isAppAsleep(res)) {
        const wait = retryAfterMs(res);
        if (!budgetLeft(wait)) {
          setWaking(false);
          return res;
        }
        setWaking(true);
        await sleep(wait);
        continue;
      }

      // Une reponse sortie du cache du service worker ne prouve pas que le backend est reveille.
      if (!res.headers.has(CACHE_MARK_HEADER)) markBackendAwake();
      return res;
    }
  } finally {
    clearTimeout(slowTimer);
  }
}
