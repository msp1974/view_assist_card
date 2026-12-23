import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as StoreModule from '../src/viewassist/store';
import type { VAStatus } from '../src/viewassist/types';

type Store = typeof StoreModule;

/** A fresh store module per test (it keeps page-level state). */
async function loadStore(): Promise<Store> {
  vi.resetModules();
  return import('../src/viewassist/store');
}

const status = (mode: string) => ({ mode }) as unknown as VAStatus;

/** Puts a View Assist object on the page, typed loosely for these tests. */
function setVa(va: object): { config?: VAStatus } {
  (window as { viewassist?: unknown }).viewassist = va;
  return va as { config?: VAStatus };
}

/** Lets queued microtasks (the store's notification) run. */
const flush = () => Promise.resolve();

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  delete (window as { viewassist?: unknown }).viewassist;
});

describe('View Assist store', () => {
  it('updates at once when View Assist sets config (no event, older VA)', async () => {
    const { subscribeViewAssist } = await loadStore();
    const va = setVa({ config: status('normal') });
    const seen: (string | undefined)[] = [];
    const unsubscribe = subscribeViewAssist((s) => seen.push(s?.mode as string | undefined));
    expect(seen).toEqual(['normal']);
    va.config = status('night');
    await flush();
    expect(seen).toEqual(['normal', 'night']);
    // The value is kept as set.
    expect(va.config).toEqual(status('night'));
    unsubscribe();
  });

  it('notifies once for a burst of updates in one task', async () => {
    const { subscribeViewAssist } = await loadStore();
    const va = setVa({ config: status('a') });
    const listener = vi.fn();
    const unsubscribe = subscribeViewAssist(listener);
    listener.mockClear();
    va.config = status('b');
    va.config = status('c');
    await flush();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenLastCalledWith(status('c'));
    unsubscribe();
  });

  it('updates at once on the View Assist event', async () => {
    const { subscribeViewAssist, VA_STATUS_EVENT } = await loadStore();
    // A config property that can't be hooked: only the event (or the interval) sees changes.
    const va = {};
    let config: VAStatus = status('a');
    Object.defineProperty(va, 'config', { get: () => config, configurable: false });
    setVa(va);
    const listener = vi.fn();
    const unsubscribe = subscribeViewAssist(listener);
    listener.mockClear();
    config = status('b');
    window.dispatchEvent(new Event(VA_STATUS_EVENT));
    await flush();
    expect(listener).toHaveBeenLastCalledWith(status('b'));
    unsubscribe();
    // Unsubscribed: the event no longer notifies.
    config = status('c');
    window.dispatchEvent(new Event(VA_STATUS_EVENT));
    await flush();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('still picks changes up on the interval, e.g. when VA arrives after the card', async () => {
    const { subscribeViewAssist, POLL_INTERVAL_MS } = await loadStore();
    const listener = vi.fn();
    const unsubscribe = subscribeViewAssist(listener);
    expect(listener).toHaveBeenLastCalledWith(undefined);
    const va = setVa({ config: status('normal') });
    vi.advanceTimersByTime(POLL_INTERVAL_MS);
    expect(listener).toHaveBeenLastCalledWith(status('normal'));
    // Hooked once found: later sets are immediate.
    va.config = status('night');
    await flush();
    expect(listener).toHaveBeenLastCalledWith(status('night'));
    unsubscribe();
  });
});
