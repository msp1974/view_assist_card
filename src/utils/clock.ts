import type { ReactiveController, ReactiveControllerHost } from 'lit';

/**
 * Ticks a host on second or minute boundaries (re-aligned every tick so it never drifts) and
 * exposes `now`. Call `restart()` when the tick rate changes.
 */
export class ClockController implements ReactiveController {
  public now = new Date();

  private _timer?: number;

  constructor(
    private readonly _host: ReactiveControllerHost,
    private readonly _seconds: () => boolean,
  ) {
    _host.addController(this);
  }

  public hostConnected(): void {
    this.restart();
  }

  public hostDisconnected(): void {
    window.clearTimeout(this._timer);
    this._timer = undefined;
  }

  public restart(): void {
    window.clearTimeout(this._timer);
    this.now = new Date();
    this._host.requestUpdate();
    const interval = this._seconds() ? 1000 : 60_000;
    this._timer = window.setTimeout(() => this.restart(), interval - (Date.now() % interval));
  }
}

/**
 * Time parts without the AM/PM marker, wherever the locale puts it ("7:05 PM", "오후 7:05"), and
 * without the space that separated it.
 */
export function withoutDayPeriod(parts: Intl.DateTimeFormatPart[]): Intl.DateTimeFormatPart[] {
  const isSpace = (part: Intl.DateTimeFormatPart | undefined) =>
    part?.type === 'literal' && part.value.trim() === '';
  return parts.filter((part, index) => {
    if (part.type === 'dayPeriod') return false;
    // The space between the time and the marker goes with the marker.
    return !(
      isSpace(part) &&
      (parts[index - 1]?.type === 'dayPeriod' || parts[index + 1]?.type === 'dayPeriod')
    );
  });
}
