import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { markBackendAwake } from './api';
import { openStream } from './stream';

/** EventSource minimal : le test pilote open/error et l'etat. */
class FakeEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static instances: FakeEventSource[] = [];
  readyState = FakeEventSource.CONNECTING;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  listeners: Record<string, () => void> = {};
  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(name: string, h: () => void) {
    this.listeners[name] = h;
  }
  close() {
    this.readyState = FakeEventSource.CLOSED;
  }
  open() {
    this.readyState = FakeEventSource.OPEN;
    this.onopen?.();
  }
  fail(state: number) {
    this.readyState = state;
    this.onerror?.();
  }
}

const last = () => FakeEventSource.instances[FakeEventSource.instances.length - 1];

beforeEach(() => {
  vi.useFakeTimers();
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('openStream', () => {
  it('recharge a la reouverture apres une coupure, pas a la premiere ouverture', () => {
    const onReconnect = vi.fn();
    const close = openStream({ events: {}, onReconnect });
    last().open();
    expect(onReconnect).not.toHaveBeenCalled();

    // Coupure reseau : le navigateur se reconnecte seul, pas de nouvelle instance.
    last().fail(FakeEventSource.CONNECTING);
    vi.advanceTimersByTime(60_000);
    expect(FakeEventSource.instances).toHaveLength(1);
    last().open();
    expect(onReconnect).toHaveBeenCalledTimes(1);
    close();
  });

  it('rouvre un flux ferme (503) apres quelques secondes, avec un delai croissant', () => {
    const onReconnect = vi.fn();
    const close = openStream({ events: {}, onReconnect });
    last().fail(FakeEventSource.CLOSED);

    vi.advanceTimersByTime(4_999);
    expect(FakeEventSource.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeEventSource.instances).toHaveLength(2);

    last().fail(FakeEventSource.CLOSED);
    vi.advanceTimersByTime(9_999);
    expect(FakeEventSource.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeEventSource.instances).toHaveLength(3);

    last().open();
    expect(onReconnect).toHaveBeenCalledTimes(1);
    close();
  });

  it("rouvre tout de suite quand une requete prouve que le backend est revenu", () => {
    const close = openStream({ events: {} });
    last().fail(FakeEventSource.CLOSED);
    markBackendAwake();
    expect(FakeEventSource.instances).toHaveLength(2);
    close();
  });

  it('ne rouvre plus rien apres fermeture', () => {
    const close = openStream({ events: {} });
    last().fail(FakeEventSource.CLOSED);
    close();
    vi.advanceTimersByTime(60_000);
    markBackendAwake();
    expect(FakeEventSource.instances).toHaveLength(1);
  });
});
