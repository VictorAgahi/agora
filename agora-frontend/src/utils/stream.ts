import { API_BASE, markBackendAwake, onBackendAwake } from './api';

/** Delai avant de rouvrir un flux ferme (503 de la passerelle), double a chaque echec. */
const RETRY_MIN_MS = 5_000;
const RETRY_MAX_MS = 15_000;

interface StreamOptions {
  /** Evenements SSE ecoutes (nom -> gestionnaire). */
  events: Record<string, () => void>;
  onOpen?: () => void;
  onDown?: () => void;
  /** Flux rouvert apres une coupure : des diffusions ont pu etre manquees, recharger les donnees. */
  onReconnect?: () => void;
}

/**
 * Ouvre le flux temps reel `/api/stream` et le maintient ouvert.
 *
 * Sur une coupure reseau, EventSource se reconnecte seul. Mais sur une reponse HTTP en
 * erreur (503 de la passerelle quand la VM dort), il abandonne : on le recree alors apres
 * quelques secondes, ou des qu'une requete prouve que le backend est revenu. Le flux ne
 * reveille pas la VM et n'affiche pas le bandeau de reveil.
 *
 * Retourne la fonction de fermeture.
 */
export function openStream({ events, onOpen, onDown, onReconnect }: StreamOptions): () => void {
  let es: EventSource | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let delay = RETRY_MIN_MS;
  let wasDown = false;
  let closed = false;

  const connect = () => {
    retryTimer = undefined;
    const source = new EventSource(`${API_BASE}/api/stream`);
    es = source;
    for (const [name, handler] of Object.entries(events)) source.addEventListener(name, handler);

    source.onopen = () => {
      delay = RETRY_MIN_MS;
      onOpen?.();
      markBackendAwake();
      if (wasDown) {
        wasDown = false;
        onReconnect?.();
      }
    };

    source.onerror = () => {
      wasDown = true;
      onDown?.();
      // CONNECTING : le navigateur reessaie deja seul. CLOSED : il a abandonne.
      if (source.readyState === EventSource.CLOSED) scheduleRetry();
    };
  };

  const scheduleRetry = () => {
    if (closed || retryTimer) return;
    es?.close();
    retryTimer = setTimeout(connect, delay);
    delay = Math.min(delay * 2, RETRY_MAX_MS);
  };

  const stopAwake = onBackendAwake(() => {
    if (closed || !retryTimer) return;
    clearTimeout(retryTimer);
    delay = RETRY_MIN_MS;
    connect();
  });

  connect();

  return () => {
    closed = true;
    clearTimeout(retryTimer);
    stopAwake();
    es?.close();
  };
}
