import type { VAStatus } from './types';

/**
 * Single shared watcher for `window.viewassist.config`, which view_assist.js replaces on every
 * status update. Changes are picked up at once, by whichever of these comes first:
 *
 * - the `VA_STATUS_EVENT` window event view_assist.js dispatches after each update (newer VA);
 * - a setter installed on `window.viewassist.config` (`hookConfig()`), for VA versions that send
 *   no event;
 * - an interval comparing the object reference (a pointer comparison, effectively free), as the
 *   safety net: before view_assist.js has created `window.viewassist`, or if it is replaced.
 *
 * One listener set serves every card on the page.
 */
export const POLL_INTERVAL_MS = 1000;

/** Dispatched on `window` by view_assist.js after it replaces `window.viewassist.config`. */
export const VA_STATUS_EVENT = 'viewassist-status-changed';

type Listener = (status: VAStatus | undefined) => void;

const listeners = new Set<Listener>();
let timer: number | undefined;
let current: VAStatus | undefined;

function read(): VAStatus | undefined {
  const status = window.viewassist?.config;
  // Unregistered devices get `{}`; treat as no status.
  return status && Object.keys(status).length ? status : undefined;
}

/** The `window.viewassist` object whose `config` setter is ours. */
let hooked: object | undefined;

/** Notification already queued for this task, so a burst of updates notifies once. */
let queued = false;

function scheduleCheck(): void {
  if (queued) return;
  queued = true;
  // After view_assist.js has finished handling the message that set it.
  queueMicrotask(() => {
    queued = false;
    check();
  });
}

/**
 * Turns `window.viewassist.config` into an accessor that keeps the value and schedules a check
 * when it is set, so older View Assist versions (no event) update cards at once too. Skipped if
 * the property can't be redefined; the interval still covers it.
 */
function hookConfig(): void {
  const target = window.viewassist as object | undefined;
  if (!target || target === hooked) return;
  const existing = Object.getOwnPropertyDescriptor(target, 'config');
  if (existing && (!existing.configurable || existing.get || existing.set)) return;
  let value: unknown = existing?.value;
  try {
    Object.defineProperty(target, 'config', {
      configurable: true,
      enumerable: true,
      get: () => value,
      set: (next: unknown) => {
        value = next;
        scheduleCheck();
      },
    });
    hooked = target;
  } catch {
    // Frozen or otherwise locked: the interval still picks changes up.
  }
}

function check(): void {
  hookConfig();
  const status = read();
  if (status === current) return;
  current = status;
  listeners.forEach((listener) => listener(status));
}

export function getViewAssistStatus(): VAStatus | undefined {
  return read();
}

/**
 * Whether this browser is a registered View Assist device, known before its status arrives:
 * view_assist.js keeps `view_assist_status` in localStorage, and only fills
 * `window.viewassist.config` after its websocket "registered" message (often after cards render).
 */
export function isViewAssistDevice(): boolean {
  try {
    return window.localStorage?.getItem('view_assist_status') === 'registered';
  } catch {
    return false;
  }
}

/** Server clock offset (ms) measured by View Assist, so countdowns match the server. */
export function getServerTimeDelta(): number {
  return window.viewassist?.server_time_delta ?? 0;
}

/** Subscribe to status changes. The listener is called immediately with the current status. */
export function subscribeViewAssist(listener: Listener): () => void {
  // Bring existing listeners up to date first so nobody misses a change.
  check();
  listeners.add(listener);
  listener(current);
  if (timer === undefined) {
    timer = window.setInterval(check, POLL_INTERVAL_MS);
    window.addEventListener(VA_STATUS_EVENT, scheduleCheck);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      window.clearInterval(timer);
      timer = undefined;
      window.removeEventListener(VA_STATUS_EVENT, scheduleCheck);
    }
  };
}
