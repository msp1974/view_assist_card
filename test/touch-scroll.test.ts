import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactiveController } from 'lit';
import { DRAG_THRESHOLD, TouchScrollController } from '../src/utils/touch-scroll';

/** A scroll box 100px tall holding 400px of content, with a button inside. */
function setup() {
  const box = document.createElement('div');
  const content = document.createElement('div');
  const button = document.createElement('button');
  content.append(button);
  box.append(content);
  document.body.append(box);
  Object.defineProperty(box, 'clientHeight', { configurable: true, value: 100 });
  Object.defineProperty(box, 'scrollHeight', { configurable: true, value: 400 });
  let controller!: ReactiveController;
  const host = { addController: (c: ReactiveController) => (controller = c) };
  const touch = new TouchScrollController(host as never, () => box);
  controller.hostUpdated!();
  return { box, button, touch, controller };
}

const pointer = (
  target: Element,
  type: string,
  y: number,
  { pointerType = 'mouse', pointerId = 1, button = 0 } = {},
) =>
  target.dispatchEvent(
    new PointerEvent(type, {
      pointerId,
      pointerType,
      button,
      clientX: 0,
      clientY: y,
      bubbles: true,
    }),
  );

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'],
  });
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('TouchScrollController', () => {
  it('fades the edges that have more content beyond them', () => {
    const { box, touch } = setup();
    expect([box.classList.contains('fade-top'), box.classList.contains('fade-bottom')]).toEqual([
      false,
      true,
    ]);
    box.scrollTop = 150;
    touch.updateFades();
    expect(box.classList.contains('fade-top')).toBe(true);
    expect(box.classList.contains('fade-bottom')).toBe(true);
    box.scrollTop = 300;
    box.dispatchEvent(new Event('scroll'));
    expect(box.classList.contains('fade-bottom')).toBe(false);
  });

  it('scrolls with a mouse-like drag, only past the threshold', () => {
    const { box } = setup();
    pointer(box, 'pointerdown', 200);
    pointer(box, 'pointermove', 200 - (DRAG_THRESHOLD - 1));
    expect(box.scrollTop).toBe(0);
    expect(box.classList.contains('dragging')).toBe(false);
    pointer(box, 'pointermove', 150);
    expect(box.scrollTop).toBe(50);
    expect(box.classList.contains('dragging')).toBe(true);
    pointer(box, 'pointercancel', 150);
    expect(box.classList.contains('dragging')).toBe(false);
  });

  it('leaves real touch to the browser, and ignores other buttons', () => {
    const { box } = setup();
    pointer(box, 'pointerdown', 200, { pointerType: 'touch' });
    pointer(box, 'pointermove', 100, { pointerType: 'touch' });
    expect(box.scrollTop).toBe(0);
    pointer(box, 'pointerdown', 200, { button: 2 });
    pointer(box, 'pointermove', 100);
    expect(box.scrollTop).toBe(0);
  });

  it('swallows the click after a drag, not after a tap', () => {
    const { box, button } = setup();
    const clicked = vi.fn();
    button.addEventListener('click', clicked);
    pointer(button, 'pointerdown', 200);
    pointer(button, 'pointermove', 150);
    pointer(button, 'pointerup', 150);
    button.click();
    expect(clicked).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    // A tap (no movement) clicks as usual.
    pointer(button, 'pointerdown', 150);
    pointer(button, 'pointerup', 150);
    button.click();
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(box.scrollTop).toBe(50);
  });

  it('keeps going after a fling, slowing to a stop; a press stops it', () => {
    const { box } = setup();
    pointer(box, 'pointerdown', 300);
    vi.advanceTimersByTime(16);
    pointer(box, 'pointermove', 280);
    vi.advanceTimersByTime(16);
    pointer(box, 'pointermove', 260);
    pointer(box, 'pointerup', 260);
    expect(box.scrollTop).toBe(40);
    vi.advanceTimersByTime(100);
    const coasting = box.scrollTop;
    expect(coasting).toBeGreaterThan(40);
    vi.advanceTimersByTime(5000);
    const stopped = box.scrollTop;
    vi.advanceTimersByTime(1000);
    expect(box.scrollTop).toBe(stopped);

    // Another fling, stopped by a press.
    pointer(box, 'pointerdown', 300);
    vi.advanceTimersByTime(16);
    pointer(box, 'pointermove', 260);
    pointer(box, 'pointerup', 260);
    vi.advanceTimersByTime(32);
    pointer(box, 'pointerdown', 260, { pointerType: 'touch' });
    const held = box.scrollTop;
    vi.advanceTimersByTime(500);
    expect(box.scrollTop).toBe(held);
  });

  it('does not fling when the pointer paused before release', () => {
    const { box } = setup();
    pointer(box, 'pointerdown', 300);
    vi.advanceTimersByTime(16);
    pointer(box, 'pointermove', 260);
    vi.advanceTimersByTime(300);
    pointer(box, 'pointerup', 260);
    vi.advanceTimersByTime(500);
    expect(box.scrollTop).toBe(40);
  });

  it('stops listening when the host disconnects', () => {
    const { box, controller } = setup();
    controller.hostDisconnected!();
    pointer(box, 'pointerdown', 200);
    pointer(box, 'pointermove', 100);
    expect(box.scrollTop).toBe(0);
  });
});
