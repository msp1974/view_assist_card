import type { VAStatus } from './types';

/**
 * Single shared watcher for `window.viewassist.config`.
 *
 * view_assist.js replaces the `config` object on every status update but does not dispatch an
 * event, so changes are detected by comparing the object reference on a short interval. This is a
 * pointer comparison, so it is effectively free. One interval serves every card on the page.
 */
export const POLL_INTERVAL_MS = 1000;

type Listener = (status: VAStatus | undefined) => void;

const listeners = new Set<Listener>();
let timer: number | undefined;
let current: VAStatus | undefined;

function read(): VAStatus | undefined {
  const status = window.viewassist?.config;
  // Unregistered devices get `{}`; treat as no status.
  return status && Object.keys(status).length ? status : undefined;
}

function check(): void {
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
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      window.clearInterval(timer);
      timer = undefined;
    }
  };
}
