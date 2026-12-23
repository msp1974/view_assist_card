import { mdiChevronDown, mdiChevronUp } from '@mdi/js';
import { css, html, type ReactiveController, type ReactiveControllerHost } from 'lit';

/** Movement (px) before a press counts as a drag rather than a tap. */
export const DRAG_THRESHOLD = 6;

/** Fling speed (px/ms) kept per millisecond, and the speed below which it stops. */
const FRICTION = 0.995;
const MIN_SPEED = 0.02;

/** Only this recent movement (ms) sets the fling speed, so a pause before release stops it. */
const VELOCITY_WINDOW_MS = 100;

const reducedMotion = (): boolean =>
  !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

interface Sample {
  x: number;
  y: number;
  time: number;
}

/**
 * Phone-style scrolling for a scroll box on a wall touchscreen (styles in `touchScrollStyles`):
 * no scrollbars, the box follows a swipe and keeps going (momentum) after release, and while
 * there is more content above / below (`fade-top` / `fade-bottom` on the box) that edge fades out
 * and an arrow shows at its right (`renderScrollHints()`), only as an indicator.
 *
 * Real touch keeps the browser's own scrolling, which already flings. Many kiosk browsers and
 * panels report touches as a mouse, where a drag would select text instead: for those (any
 * pointer but touch) the drag and the fling are done here. A drag never ends in a click on a link
 * or button under it.
 */
export class TouchScrollController implements ReactiveController {
  private _element?: HTMLElement;
  private _resize?: ResizeObserver;

  private _pointer?: number;
  private _start?: { x: number; y: number; left: number; top: number };
  private _dragging = false;
  private _samples: Sample[] = [];
  private _frame?: number;

  constructor(
    host: ReactiveControllerHost,
    private readonly _target: () => HTMLElement | undefined,
  ) {
    host.addController(this);
  }

  hostUpdated(): void {
    const element = this._target();
    if (element !== this._element) this._attach(element);
    else this._observeContent();
    this.updateFades();
  }

  hostDisconnected(): void {
    this._attach(undefined);
  }

  /** Marks the edges with more content beyond them (after a scroll, resize or new content). */
  updateFades(): void {
    const element = this._element;
    if (!element) return;
    const { scrollTop, scrollHeight, clientHeight } = element;
    element.classList.toggle('fade-top', scrollTop > 1);
    element.classList.toggle('fade-bottom', scrollTop + clientHeight < scrollHeight - 1);
  }

  private _attach(element: HTMLElement | undefined): void {
    const previous = this._element;
    if (previous) {
      previous.removeEventListener('pointerdown', this._down);
      previous.removeEventListener('pointermove', this._move);
      previous.removeEventListener('pointerup', this._up);
      previous.removeEventListener('pointercancel', this._up);
      previous.removeEventListener('scroll', this._onScroll);
      previous.removeEventListener('click', this._swallowClick, true);
    }
    this._resize?.disconnect();
    this._resize = undefined;
    this._stopFling();
    this._pointer = undefined;
    this._dragging = false;
    this._element = element;
    if (!element) return;
    element.addEventListener('pointerdown', this._down);
    element.addEventListener('pointermove', this._move);
    element.addEventListener('pointerup', this._up);
    element.addEventListener('pointercancel', this._up);
    element.addEventListener('scroll', this._onScroll, { passive: true });
    if (typeof ResizeObserver !== 'undefined') {
      this._resize = new ResizeObserver(() => this.updateFades());
      this._resize.observe(element);
      this._observeContent();
    }
  }

  /** The content's size changes (images loading, new HTML) change what is left to scroll. */
  private _observeContent(): void {
    const content = this._element?.firstElementChild;
    if (content) this._resize?.observe(content);
  }

  private _onScroll = (): void => this.updateFades();

  private _down = (ev: PointerEvent): void => {
    this._stopFling();
    // Touch scrolls natively; a second pointer or another button isn't a drag.
    if (ev.pointerType === 'touch' || ev.button !== 0 || this._pointer !== undefined) return;
    const element = this._element!;
    this._pointer = ev.pointerId;
    this._start = {
      x: ev.clientX,
      y: ev.clientY,
      left: element.scrollLeft,
      top: element.scrollTop,
    };
    this._dragging = false;
    this._samples = [{ x: ev.clientX, y: ev.clientY, time: performance.now() }];
  };

  private _move = (ev: PointerEvent): void => {
    if (ev.pointerId !== this._pointer || !this._start) return;
    const element = this._element!;
    const dx = ev.clientX - this._start.x;
    const dy = ev.clientY - this._start.y;
    if (!this._dragging) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      this._dragging = true;
      element.classList.add('dragging');
      element.setPointerCapture?.(ev.pointerId);
    }
    ev.preventDefault();
    element.scrollLeft = this._start.left - dx;
    element.scrollTop = this._start.top - dy;
    const time = performance.now();
    this._samples.push({ x: ev.clientX, y: ev.clientY, time });
    this._samples = this._samples.filter((sample) => time - sample.time <= VELOCITY_WINDOW_MS);
  };

  private _up = (ev: PointerEvent): void => {
    if (ev.pointerId !== this._pointer) return;
    const element = this._element!;
    this._pointer = undefined;
    this._start = undefined;
    if (!this._dragging) return;
    this._dragging = false;
    element.classList.remove('dragging');
    element.releasePointerCapture?.(ev.pointerId);
    // The click that follows the release would land on whatever is under the pointer.
    element.addEventListener('click', this._swallowClick, true);
    setTimeout(() => element.removeEventListener('click', this._swallowClick, true), 0);
    if (ev.type === 'pointerup') this._fling(performance.now());
  };

  private _swallowClick = (ev: Event): void => {
    ev.preventDefault();
    ev.stopPropagation();
    this._element?.removeEventListener('click', this._swallowClick, true);
  };

  /** Keeps scrolling at the release speed, slowing down (none when reduced motion is asked). */
  private _fling(now: number): void {
    const samples = this._samples.filter((sample) => now - sample.time <= VELOCITY_WINDOW_MS);
    this._samples = [];
    if (samples.length < 2 || reducedMotion()) {
      return;
    }
    const first = samples[0]!;
    const last = samples[samples.length - 1]!;
    const elapsed = Math.max(last.time - first.time, 1);
    let vx = -(last.x - first.x) / elapsed;
    let vy = -(last.y - first.y) / elapsed;
    let previous = now;
    const step = (time: number) => {
      const element = this._element;
      if (!element) return;
      const dt = Math.max(time - previous, 0);
      previous = time;
      const decay = FRICTION ** dt;
      vx *= decay;
      vy *= decay;
      if (Math.hypot(vx, vy) < MIN_SPEED) {
        this._frame = undefined;
        return;
      }
      element.scrollLeft += vx * dt;
      element.scrollTop += vy * dt;
      this._frame = requestAnimationFrame(step);
    };
    this._frame = requestAnimationFrame(step);
  }

  private _stopFling(): void {
    if (this._frame !== undefined) cancelAnimationFrame(this._frame);
    this._frame = undefined;
  }
}

/**
 * The "more above / below" arrows for a `.touch-scroll` box: indicators only (not tappable, so a
 * swipe over them still scrolls; hidden from screen readers). Render them right after the box,
 * both inside a `.touch-scroll-area` (which places them over its right edge); each shows only
 * while its edge has more content (CSS on the box's fade classes).
 */
export function renderScrollHints() {
  return html`
    <span class="scroll-hint up" aria-hidden="true">
      <ha-svg-icon .path=${mdiChevronUp}></ha-svg-icon>
    </span>
    <span class="scroll-hint down" aria-hidden="true">
      <ha-svg-icon .path=${mdiChevronDown}></ha-svg-icon>
    </span>
  `;
}

/**
 * Styles for a `.touch-scroll` box driven by `TouchScrollController`: scrolls both ways with no
 * scrollbars, no text selection or touch callout (a drag scrolls), and edge fades masked on the
 * box itself (so they stay put while the content moves). The mask colour is only its opacity.
 * `-webkit-mask-image` for the older Android WebViews on many wall tablets.
 */
export const touchScrollStyles = css`
  .touch-scroll-area {
    position: relative;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .touch-scroll-area > .touch-scroll {
    flex: 1 1 auto;
    min-height: 0;
  }
  .touch-scroll {
    --touch-scroll-fade: var(--va-scroll-fade-size, min(15%, 48px));
    overflow: auto;
    overscroll-behavior: contain;
    scrollbar-width: none;
    -webkit-user-select: none;
    user-select: none;
    -webkit-touch-callout: none;
  }
  .touch-scroll::-webkit-scrollbar {
    display: none;
  }
  .touch-scroll.dragging {
    cursor: grabbing;
  }
  .touch-scroll.fade-top {
    -webkit-mask-image: linear-gradient(to bottom, transparent, #000 var(--touch-scroll-fade));
    mask-image: linear-gradient(to bottom, transparent, #000 var(--touch-scroll-fade));
  }
  .touch-scroll.fade-bottom {
    -webkit-mask-image: linear-gradient(to top, transparent, #000 var(--touch-scroll-fade));
    mask-image: linear-gradient(to top, transparent, #000 var(--touch-scroll-fade));
  }
  .touch-scroll.fade-top.fade-bottom {
    -webkit-mask-image: linear-gradient(
      to bottom,
      transparent,
      #000 var(--touch-scroll-fade),
      #000 calc(100% - var(--touch-scroll-fade)),
      transparent
    );
    mask-image: linear-gradient(
      to bottom,
      transparent,
      #000 var(--touch-scroll-fade),
      #000 calc(100% - var(--touch-scroll-fade)),
      transparent
    );
  }
  /*
   * The arrows: bare theme-coloured chevrons (no background, so they don't read as buttons) at
   * the box's top / bottom right corner, shown only while their edge has more content. Never
   * tappable (touches go to the content). Sized to the box, so they read across a room.
   */
  .scroll-hint {
    --scroll-hint-size: var(--va-scroll-hint-size, clamp(28px, 7cqmin, 48px));
    position: absolute;
    right: 4px;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    width: var(--scroll-hint-size);
    height: var(--scroll-hint-size);
    color: var(--va-scroll-hint-color, var(--primary-text-color));
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.2s ease;
    --mdc-icon-size: var(--scroll-hint-size);
  }
  .scroll-hint.up {
    top: 4px;
  }
  .scroll-hint.down {
    bottom: 4px;
  }
  .touch-scroll.fade-top ~ .scroll-hint.up,
  .touch-scroll.fade-bottom ~ .scroll-hint.down {
    opacity: 1;
  }
  /* A few gentle nudges when the "more below" arrow appears, then it stays still. */
  .touch-scroll.fade-bottom ~ .scroll-hint.down {
    animation: va-scroll-hint-nudge 1.4s ease-in-out 0.6s 3;
  }
  @keyframes va-scroll-hint-nudge {
    0%,
    100% {
      transform: translateY(0);
    }
    50% {
      transform: translateY(20%);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .touch-scroll.fade-bottom ~ .scroll-hint.down {
      animation: none;
    }
    .scroll-hint {
      transition: none;
    }
  }
`;
