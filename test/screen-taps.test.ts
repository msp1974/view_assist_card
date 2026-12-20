import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../src/view-assist-card';
import type { ViewAssistCard } from '../src/view-assist-card';
import {
  LONG_PRESS_MS,
  MULTI_TAP_MS,
  ScreenTapController,
  screenTapHelper,
} from '../src/viewassist/screen-taps';
import { mockHass } from './helpers';

const press = (target: EventTarget, type: string, init: PointerEventInit = {}) =>
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      isPrimary: true,
      pointerId: 1,
      button: 0,
      clientX: 10,
      clientY: 10,
      ...init,
    }),
  );

let screenTapAction: ReturnType<typeof vi.fn<(action: string) => void>>;

beforeEach(() => {
  vi.useFakeTimers();
  screenTapAction = vi.fn();
  window.viewassist = { helpers: { screenTapAction } };
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
  delete window.viewassist;
});

/** A host element with a controller, and a tap helper. */
function setup(enabled = () => true) {
  const host = Object.assign(document.createElement('div'), {
    addController: vi.fn(),
    removeController: vi.fn(),
    requestUpdate: vi.fn(),
    updateComplete: Promise.resolve(true),
  });
  document.body.appendChild(host);
  const controller = new ScreenTapController(host, enabled);
  controller.hostConnected();
  const tap = (target: EventTarget = host) => {
    press(target, 'pointerdown');
    press(target, 'pointerup');
  };
  return { host, controller, tap };
}

const reported = () => screenTapAction.mock.calls.map(([action]) => action as string);

describe('screenTapHelper', () => {
  it("calls View Assist's helper on window.viewassist.helpers, ignoring its errors", () => {
    const helper = screenTapHelper()!;
    helper('single-tap');
    expect(screenTapAction).toHaveBeenCalledWith('single-tap');
    expect(screenTapAction.mock.contexts[0]).toBe(window.viewassist!.helpers);
    window.viewassist = {
      helpers: {
        screenTapAction: () => {
          throw new Error('boom');
        },
      },
    };
    expect(() => screenTapHelper()!('double-tap')).not.toThrow();
    window.viewassist = { helpers: { screenTapAction: () => Promise.reject(new Error('boom')) } };
    expect(() => screenTapHelper()!('double-tap')).not.toThrow();
    // Not at the old top-level path, nor without view_assist.js.
    window.viewassist = { screenTapAction } as never;
    expect(screenTapHelper()).toBeUndefined();
    delete window.viewassist;
    expect(screenTapHelper()).toBeUndefined();
  });
});

describe('ScreenTapController', () => {
  it('reports single, double and triple taps', () => {
    const { tap } = setup();
    tap();
    // Waiting for a second tap.
    expect(reported()).toEqual([]);
    vi.advanceTimersByTime(MULTI_TAP_MS);
    tap();
    tap();
    vi.advanceTimersByTime(MULTI_TAP_MS);
    // A third tap is the most: reported at once.
    tap();
    tap();
    tap();
    expect(reported()).toEqual(['single-tap', 'double-tap', 'triple-tap']);
  });

  it('reports a long press, and the release is no tap', () => {
    const { host } = setup();
    press(host, 'pointerdown');
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(reported()).toEqual(['long-press']);
    press(host, 'pointerup');
    vi.advanceTimersByTime(MULTI_TAP_MS);
    expect(reported()).toEqual(['long-press']);
    // The browser's long-press menu is stopped.
    const menu = new Event('contextmenu', { bubbles: true, cancelable: true, composed: true });
    host.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
  });

  it('a tap then a long press is just the long press', () => {
    const { host, tap } = setup();
    tap();
    press(host, 'pointerdown');
    vi.advanceTimersByTime(LONG_PRESS_MS);
    press(host, 'pointerup');
    vi.advanceTimersByTime(MULTI_TAP_MS);
    expect(reported()).toEqual(['long-press']);
  });

  it('ignores a press that moves (a scroll or drag) or is cancelled', () => {
    const { host } = setup();
    press(host, 'pointerdown');
    press(host, 'pointermove', { clientX: 40 });
    press(host, 'pointerup', { clientX: 40 });
    vi.advanceTimersByTime(LONG_PRESS_MS);
    press(host, 'pointerdown');
    press(host, 'pointercancel');
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(reported()).toEqual([]);
  });

  it('leaves presses on interactive elements and embedded cards to them', () => {
    const { host, tap } = setup();
    for (const html of [
      '<div role="button"><span></span></div>',
      '<button><span></span></button>',
      '<va-card-widget-card><span></span></va-card-widget-card>',
    ]) {
      host.innerHTML = html;
      tap(host.querySelector('span')!);
      vi.advanceTimersByTime(MULTI_TAP_MS);
    }
    expect(reported()).toEqual([]);
    host.innerHTML = '<div><span></span></div>';
    tap(host.querySelector('span')!);
    vi.advanceTimersByTime(MULTI_TAP_MS);
    expect(reported()).toEqual(['single-tap']);
  });

  it('does nothing when disabled or without the helper, and stops on disconnect', () => {
    const disabled = setup(() => false);
    expect(disabled.controller.active).toBe(false);
    disabled.tap();
    vi.advanceTimersByTime(MULTI_TAP_MS);
    expect(reported()).toEqual([]);
    const { controller, tap } = setup();
    expect(controller.active).toBe(true);
    tap();
    controller.hostDisconnected();
    vi.advanceTimersByTime(MULTI_TAP_MS);
    expect(reported()).toEqual([]);
    delete window.viewassist;
    expect(controller.active).toBe(false);
  });
});

describe('screen taps on the card', () => {
  async function createCard(preview = false) {
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    card.setConfig({ type: 'custom:view-assist-card', widgets: [{ type: 'clock' }] as never });
    card.hass = mockHass();
    card.preview = preview;
    document.body.appendChild(card);
    await card.updateComplete;
    return card;
  }

  it('passes taps on the card to View Assist, and allows for them in CSS', async () => {
    const card = await createCard();
    expect(card.hasAttribute('screen-taps')).toBe(true);
    const body = card.shadowRoot!.querySelector('.body')!;
    press(body, 'pointerdown');
    press(body, 'pointerup');
    press(body, 'pointerdown');
    press(body, 'pointerup');
    vi.advanceTimersByTime(MULTI_TAP_MS);
    expect(reported()).toEqual(['double-tap']);
  });

  it('does nothing in the editor preview', async () => {
    const card = await createCard(true);
    expect(card.hasAttribute('screen-taps')).toBe(false);
    const body = card.shadowRoot!.querySelector('.body')!;
    press(body, 'pointerdown');
    press(body, 'pointerup');
    vi.advanceTimersByTime(MULTI_TAP_MS);
    expect(reported()).toEqual([]);
  });
});
