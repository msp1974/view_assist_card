import type { ReactiveController, ReactiveControllerHost } from 'lit';
import type { ScreenTapName } from './types';

/** Held this long (ms) without moving: a long press (HA's hold time). */
export const LONG_PRESS_MS = 500;
/** The next tap of a double / triple tap must start within this (ms) of the last one ending. */
export const MULTI_TAP_MS = 300;
/** A press that moves further (px) is a drag or scroll, not a tap. */
export const MOVE_TOLERANCE = 10;

const TAPS: ScreenTapName[] = ['single-tap', 'double-tap', 'triple-tap'];

/**
 * View Assist's `window.viewassist.helpers.screenTapAction()` helper (view_assist.js), which performs the
 * device's action for a gesture; undefined with an older view_assist.js or off-device.
 */
export function screenTapHelper(): ((action: ScreenTapName) => void) | undefined {
  const helpers = window.viewassist?.helpers;
  const helper = helpers?.screenTapAction;
  if (typeof helper !== 'function') return undefined;
  return (action) => {
    try {
      const result = helper.call(helpers, action);
      // A rejected promise isn't the card's to report.
      if (result instanceof Promise) result.catch(() => undefined);
    } catch {
      // Nor is a throw: the card keeps working.
    }
  };
}

/**
 * Presses on these are theirs, not the screen's: embedded HA cards (their own tap actions,
 * maps, sliders), the card menu, and anything interactive (header icons, to-do items, timer
 * buttons, form controls).
 */
const OWN_TAPS = [
  'va-card-widget-card',
  'va-card-menu',
  'a',
  'button',
  'input',
  'select',
  'textarea',
  '[role="button"]',
  '[role="link"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="slider"]',
  '[contenteditable]',
].join(',');

/**
 * Single, double and triple taps and a long press anywhere on the card that isn't interactive
 * itself, each passed to View Assist's `screenTapAction()` helper as `single-tap`, `double-tap`,
 * `triple-tap` or `long-press` (View Assist decides what, if anything, happens).
 *
 * A tap waits MULTI_TAP_MS for the next, so a single tap is reported after that and a third tap
 * at once. A long press ends the gesture (taps before it are dropped), and a press that moves is
 * a scroll or drag, not a tap.
 */
export class ScreenTapController implements ReactiveController {
  private _count = 0;

  private _start?: { x: number; y: number; id: number };

  private _longTimer?: ReturnType<typeof setTimeout>;

  private _tapTimer?: ReturnType<typeof setTimeout>;

  /** The long press was reported: the release isn't a tap. */
  private _longDone = false;

  constructor(
    private readonly _host: ReactiveControllerHost & HTMLElement,
    /** Whether gestures are reported now (not in the editor preview). */
    private readonly _enabled: () => boolean,
  ) {
    _host.addController(this);
  }

  /** Gestures are reported (enabled, and View Assist has the helper). */
  public get active(): boolean {
    return this._enabled() && !!screenTapHelper();
  }

  public hostConnected(): void {
    this._host.addEventListener('pointerdown', this._down);
    this._host.addEventListener('pointermove', this._move);
    this._host.addEventListener('pointerup', this._up);
    this._host.addEventListener('pointercancel', this._cancel);
    this._host.addEventListener('contextmenu', this._contextMenu);
  }

  public hostDisconnected(): void {
    this._host.removeEventListener('pointerdown', this._down);
    this._host.removeEventListener('pointermove', this._move);
    this._host.removeEventListener('pointerup', this._up);
    this._host.removeEventListener('pointercancel', this._cancel);
    this._host.removeEventListener('contextmenu', this._contextMenu);
    this._reset();
  }

  /** Whether the press is on something with taps of its own. */
  private _ownTaps(ev: Event): boolean {
    for (const node of ev.composedPath()) {
      if (node === this._host) return false;
      if (node instanceof Element && node.matches(OWN_TAPS)) return true;
    }
    return false;
  }

  private _down = (ev: PointerEvent): void => {
    if (!ev.isPrimary || ev.button > 0) return;
    if (!this.active || this._ownTaps(ev)) {
      this._reset();
      return;
    }
    // The next tap of a multi-tap: no longer waiting.
    clearTimeout(this._tapTimer);
    this._start = { x: ev.clientX, y: ev.clientY, id: ev.pointerId };
    this._longDone = false;
    this._longTimer = setTimeout(() => {
      this._longDone = true;
      this._count = 0;
      this._report('long-press');
    }, LONG_PRESS_MS);
  };

  private _move = (ev: PointerEvent): void => {
    if (!this._start || ev.pointerId !== this._start.id) return;
    const dx = ev.clientX - this._start.x;
    const dy = ev.clientY - this._start.y;
    if (dx * dx + dy * dy > MOVE_TOLERANCE * MOVE_TOLERANCE) this._reset();
  };

  private _up = (ev: PointerEvent): void => {
    if (!this._start || ev.pointerId !== this._start.id) return;
    clearTimeout(this._longTimer);
    this._start = undefined;
    if (this._longDone) {
      this._longDone = false;
      return;
    }
    const count = ++this._count;
    // A triple tap is the most: no point waiting for more.
    if (count >= TAPS.length) {
      this._count = 0;
      this._report(TAPS[TAPS.length - 1]!);
      return;
    }
    this._tapTimer = setTimeout(() => {
      this._count = 0;
      this._report(TAPS[count - 1]!);
    }, MULTI_TAP_MS);
  };

  private _cancel = (): void => this._reset();

  /** A long press would otherwise open the browser's menu or select text on some devices. */
  private _contextMenu = (ev: Event): void => {
    if (this.active && !this._ownTaps(ev)) ev.preventDefault();
  };

  private _report(action: ScreenTapName): void {
    if (this._enabled()) screenTapHelper()?.(action);
  }

  private _reset(): void {
    clearTimeout(this._longTimer);
    clearTimeout(this._tapTimer);
    this._start = undefined;
    this._count = 0;
    this._longDone = false;
  }
}
