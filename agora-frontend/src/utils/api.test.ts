import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CACHE_MARK_HEADER, MAX_WAIT_MS, apiFetch, isWaking, markBackendAwake } from './api';

const asleep = (retryAfter: string | null = '5') =>
  new Response(JSON.stringify({ error: 'app_asleep', app: 'agora', phase: 'waking', detail: null }), {
    status: 503,
    headers: retryAfter ? { 'Content-Type': 'application/json', 'Retry-After': retryAfter } : {},
  });
const ok = (body: unknown = [], headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers });

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  markBackendAwake();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('apiFetch', () => {
  it('reessaie un GET apres un 503 app_asleep en respectant Retry-After', async () => {
    fetchMock.mockResolvedValueOnce(asleep('2')).mockResolvedValueOnce(ok([1]));
    const p = apiFetch('/api/items');

    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(isWaking()).toBe(true);

    await vi.advanceTimersByTimeAsync(1_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    const res = await p;
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(isWaking()).toBe(false);
  });

  it('attend 5 s quand Retry-After est illisible (non expose en CORS)', async () => {
    fetchMock.mockResolvedValueOnce(asleep(null)).mockResolvedValueOnce(ok());
    const p = apiFetch('/api/items');
    await vi.advanceTimersByTimeAsync(4_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect((await p).status).toBe(200);
  });

  it('reessaie une ecriture sur 503 app_asleep (non transmise par la passerelle)', async () => {
    fetchMock.mockResolvedValueOnce(asleep()).mockResolvedValueOnce(ok({ id: 1 }));
    const p = apiFetch('/api/items', { method: 'POST', body: '{"name":"lait"}' });
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await p).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: 'POST', body: '{"name":"lait"}' });
  });

  it("ne reessaie jamais une ecriture apres une erreur reseau (risque de doublon)", async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
      fetchMock.mockClear();
      await expect(apiFetch('/api/items/1', { method })).rejects.toThrow('Failed to fetch');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });

  it('reessaie un GET apres une erreur reseau', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(ok());
    const p = apiFetch('/api/items');
    await vi.advanceTimersByTimeAsync(2_000);
    expect((await p).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("ne reessaie pas un 503 qui n'est pas app_asleep", async () => {
    fetchMock.mockResolvedValue(new Response('boom', { status: 503 }));
    const res = await apiFetch('/api/items');
    expect(res.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("abandonne apres environ 2 minutes et rend le dernier 503", async () => {
    fetchMock.mockImplementation(async () => asleep('5'));
    const p = apiFetch('/api/items');
    await vi.advanceTimersByTimeAsync(MAX_WAIT_MS + 10_000);
    const res = await p;
    expect(res.status).toBe(503);
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(MAX_WAIT_MS / 5_000 + 1);
    expect(isWaking()).toBe(false);
  });

  it('affiche le bandeau si la requete dure plus de 3 s, le retire a la reponse', async () => {
    let resolve!: (r: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (resolve = r)));
    const p = apiFetch('/api/items');

    await vi.advanceTimersByTimeAsync(2_999);
    expect(isWaking()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(isWaking()).toBe(true);

    resolve(ok());
    await p;
    expect(isWaking()).toBe(false);
  });

  it('garde le bandeau sur une reponse du cache du service worker', async () => {
    fetchMock.mockResolvedValueOnce(asleep()).mockResolvedValueOnce(ok([], { [CACHE_MARK_HEADER]: '1' }));
    const p = apiFetch('/api/items');
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await p).status).toBe(200);
    expect(isWaking()).toBe(true);

    markBackendAwake();
    expect(isWaking()).toBe(false);
  });
});
