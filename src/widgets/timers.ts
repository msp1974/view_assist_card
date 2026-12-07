import {
  mdiAlarm,
  mdiAlarmSnooze,
  mdiBellOff,
  mdiBellOutline,
  mdiBellRing,
  mdiClose,
  mdiTimerCogOutline,
  mdiTimerOffOutline,
  mdiTimerOutline,
} from '@mdi/js';
import { css, html, nothing, type PropertyValues } from 'lit';
import { state } from 'lit/decorators.js';
import { classMap } from 'lit/directives/class-map.js';
import { repeat } from 'lit/directives/repeat.js';
import { styleMap } from 'lit/directives/style-map.js';
import { localize } from '../localize/localize';
import type { PerformActionConfig } from '../types/ha';
import { fireTapAction } from '../utils/action';
import {
  dayKey,
  getDateTimeFormat,
  resolveHourCycle,
  resolveLanguage,
  resolveTimeZone,
} from '../utils/datetime';
import {
  isSolidSurface,
  surfaceBackground,
  surfaceStyles,
  transparencySelector,
  validateTransparency,
} from '../utils/surface';
import { getServerTimeDelta } from '../viewassist/store';
import {
  formatCountdown,
  isIntervalTimer,
  isRinging,
  listedTimers,
  timerExpiry,
  timerName,
} from '../viewassist/timers';
import type { VATimer, VATimerClass } from '../viewassist/types';
import { formSection, numberedChoice } from '../utils/form-sections';
import { VAWidget, defineWidget } from './base-widget';
import type { WidgetConfig } from './types';

const DAY_MS = 86_400_000;

/**
 * `full`: tiles two wide, centred while they fit, a single timer larger in the middle.
 * `panel`: a titled panel with one timer per row.
 */
export const TIMERS_LAYOUTS = ['full', 'panel'] as const;
export type TimersLayout = (typeof TIMERS_LAYOUTS)[number];

export interface TimersWidgetConfig extends WidgetConfig {
  type: 'timers';
  layout?: TimersLayout;
  /** Panel heading; defaults to the localised "Timers". */
  title?: string;
  /** Theme card background in the full layout (the panel always has one). */
  show_background?: boolean;
  /** Background transparency 0-100 (0 = the theme's solid card background). */
  transparency?: number;
  /** Ask before cancelling (HA's confirmation dialog). */
  confirm_cancel?: boolean;
}

const CLASS_ICONS: Record<VATimerClass, string> = {
  timer: mdiTimerOutline,
  alarm: mdiAlarm,
  reminder: mdiBellOutline,
  command: mdiTimerCogOutline,
};

/**
 * Every View Assist timer, alarm, reminder and delayed command on this device, with a live
 * countdown and a cancel (or, once ringing, dismiss) button.
 *
 * `full`: tiles two wide (one on narrow cards) with a capped height, centred while they fit; a
 * single timer is one larger tile in the middle. `panel`: on the theme's card background, a title
 * then one timer per row. Either way, timers that don't fit scroll inside the widget, so the card
 * header (and the panel title) stay in place.
 */
class TimersWidget extends VAWidget<TimersWidgetConfig> {
  /** Timers the user cancelled that VA hasn't removed yet (shown dimmed meanwhile). */
  @state() private _cancelling: ReadonlySet<string> = new Set();

  /** Bumped every second while something counts down (every minute otherwise, for day labels). */
  @state() private _tick = 0;

  private _ticker?: number;

  private _tickPeriod?: number;

  private get _layout(): TimersLayout {
    return this.config?.layout === 'panel' ? 'panel' : 'full';
  }

  /** Re-renders for VA status changes and HA locale/theme changes, but no entity updates. */
  protected override get entities(): readonly string[] {
    return [];
  }

  public override disconnectedCallback(): void {
    super.disconnectedCallback();
    this._stopTicker();
  }

  protected override willUpdate(changedProps: PropertyValues): void {
    super.willUpdate(changedProps);
    // The host's fallback shape depends on the layout (see styles).
    if (this.dataset.layout !== this._layout) this.dataset.layout = this._layout;
    if (changedProps.has('va') && this._cancelling.size) {
      // Forget cancelled timers once VA has dropped them.
      const ids = new Set((this.va?.timers ?? []).map((timer) => timer.id));
      const still = [...this._cancelling].filter((id) => ids.has(id));
      if (still.length !== this._cancelling.size) this._cancelling = new Set(still);
    }
  }

  protected override updated(changedProps: PropertyValues): void {
    super.updated(changedProps);
    // Seconds while something counts down; minutes while only day/time labels are shown (so
    // "Today" rolls over at midnight); nothing when there's nothing to update.
    const timers = this._timers().filter((timer) => !isRinging(timer));
    if (timers.some(isIntervalTimer)) this._startTicker(1000);
    else if (timers.length) this._startTicker(60_000);
    else this._stopTicker();
  }

  private _timers(): VATimer[] {
    return listedTimers(this.va?.timers);
  }

  /** Ticks on server-time boundaries, so every countdown changes together and exactly once. */
  private _startTicker(period: number): void {
    if (this._ticker !== undefined && this._tickPeriod === period) return;
    this._stopTicker();
    this._tickPeriod = period;
    const schedule = () => {
      const now = Date.now() + getServerTimeDelta();
      this._ticker = window.setTimeout(tick, period - (now % period) || period);
    };
    const tick = () => {
      this._tick += 1;
      schedule();
    };
    schedule();
  }

  private _stopTicker(): void {
    window.clearTimeout(this._ticker);
    this._ticker = undefined;
    this._tickPeriod = undefined;
  }

  /* ---------- Render ---------- */

  protected override render() {
    const timers = this._timers();
    const now = Date.now() + getServerTimeDelta();

    const panel = this._layout === 'panel';
    const background = panel || !!this.config.show_background;
    const title = panel
      ? this.config.title?.trim() || localize(this.hass, 'widgets.timers.title')
      : undefined;
    return html`
      <div
        class=${classMap({
          timers: true,
          [this._layout]: true,
          surface: background,
          solid: background && isSolidSurface(this.config.transparency),
        })}
        style=${styleMap({
          '--surface-background': background
            ? surfaceBackground(this.config.transparency)
            : undefined,
        })}
      >
        ${title ? html`<div class="title" role="heading" aria-level="2">${title}</div>` : nothing}
        <div class="scroller">
          ${
            timers.length
              ? html`<div
                  class=${classMap({ list: true, single: !panel && timers.length === 1 })}
                  role="list"
                  aria-label=${title ?? nothing}
                >
                  ${repeat(
                    timers,
                    (timer) => timer.id,
                    (timer) => this._renderTimer(timer, now),
                  )}
                </div>`
              : this._renderEmpty()
          }
        </div>
      </div>
    `;
  }

  private _renderEmpty() {
    return html`
      <div class="empty-state">
        <ha-svg-icon .path=${mdiTimerOffOutline}></ha-svg-icon>
        <div>${localize(this.hass, 'widgets.timers.empty')}</div>
      </div>
    `;
  }

  private _renderTimer(timer: VATimer, now: number) {
    const t = (key: string, values?: Record<string, string>) =>
      localize(this.hass, `widgets.timers.${key}`, values);
    const ringing = isRinging(timer);
    const snoozed = timer.status === 'snoozed';
    const cancelling = this._cancelling.has(timer.id);
    const kind = t(`classes.${timer.timer_class}`);
    const expiry = timerExpiry(timer);
    const action = ringing ? t('dismiss') : t('cancel');
    const interval = isIntervalTimer(timer);
    // Interval timers are always titled (name, the spoken request, or the duration). Time-based
    // ones only show a name the user gave; their time and day say the rest.
    const name = interval
      ? (timerName(timer) ?? this._duration(timer) ?? kind)
      : timer.name?.trim() || undefined;
    const label = name ?? `${kind} ${this._time(expiry)}`;
    const snoozedChip = snoozed ? html`<span class="chip">${t('snoozed')}</span>` : nothing;

    return html`
      <div
        class=${classMap({
          timer: true,
          [`class-${timer.timer_class}`]: true,
          ringing,
          snoozed,
          cancelling,
        })}
        role="listitem"
      >
        <div class="badge" role="img" aria-label=${kind} title=${kind}>
          <ha-svg-icon
            .path=${ringing ? mdiBellRing : snoozed ? mdiAlarmSnooze : (CLASS_ICONS[timer.timer_class] ?? mdiTimerOutline)}
          ></ha-svg-icon>
        </div>
        <div class="info">
          ${name ? html`<div class="name">${name}</div>` : nothing}
          ${
            ringing
              ? html`<div class="main sounding" role="status">${t('sounding')}</div>`
              : interval
                ? html`<div class="main" role="timer">${this._countdown(expiry - now)}</div>
                    ${snoozed ? html`<div class="sub">${snoozedChip}</div>` : nothing}`
                : html`<div class="main">${this._time(expiry)}</div>
                    <div class="sub"><span>${this._day(expiry, now)}</span>${snoozedChip}</div>`
          }
        </div>
        <button
          class="cancel"
          aria-label=${`${action}: ${label}`}
          title=${action}
          ?disabled=${cancelling}
          @click=${() => this._cancel(timer)}
        >
          <ha-svg-icon .path=${ringing ? mdiBellOff : mdiClose}></ha-svg-icon>
        </button>
      </div>
    `;
  }

  /** `4:05`, `1:02:03`, or with days (`2d 3:04:05`) for alarms further ahead. */
  private _countdown(ms: number): string {
    const days = Math.floor(Math.max(ms, 0) / DAY_MS);
    const rest = formatCountdown(ms - days * DAY_MS);
    return days
      ? `${localize(this.hass, 'widgets.timers.days', { days: String(days) })} ${rest}`
      : rest;
  }

  /** The interval set, e.g. "1 hour 30 minutes", for unnamed timers without a spoken request. */
  private _duration(timer: VATimer): string | undefined {
    const info = timer.timer_info;
    const locale = this._language;
    const parts = (
      [
        ['day', info?.days],
        ['hour', info?.hours],
        ['minute', info?.minutes],
        ['second', info?.seconds],
      ] as const
    )
      .filter(([, value]) => typeof value === 'number' && value > 0)
      .map(([unit, value]) =>
        new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'long' }).format(value!),
      );
    return parts.length ? parts.join(' ') : undefined;
  }

  private get _language(): string | undefined {
    return resolveLanguage(this.hass?.locale?.language, this.hass?.language);
  }

  /** `07:00` / `7:00 AM`, following the device, then HA, 12/24h setting. */
  private _time(expiry: number): string {
    const locale = this._language;
    return getDateTimeFormat(locale, {
      timeZone: resolveTimeZone(this.hass),
      hour: 'numeric',
      minute: '2-digit',
      hourCycle: resolveHourCycle(
        'auto',
        this.hass,
        locale,
        this.va?.config?.dashboard?.display_settings?.time_format,
      ),
    }).format(expiry);
  }

  /** "Today", "Tomorrow", a weekday within the week, then a date. */
  private _day(expiry: number, now: number): string {
    const locale = this._language;
    const timeZone = resolveTimeZone(this.hass);
    const key = dayKey(new Date(expiry), timeZone);
    const today = dayKey(new Date(now), timeZone);
    const offset = key === today ? 0 : key === dayKey(new Date(now + DAY_MS), timeZone) ? 1 : 2;
    if (offset < 2) {
      const text = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(offset, 'day');
      return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
    }
    return getDateTimeFormat(
      locale,
      expiry - now < 6 * DAY_MS
        ? { timeZone, weekday: 'long' }
        : { timeZone, weekday: 'short', day: 'numeric', month: 'short' },
    ).format(expiry);
  }

  /** Cancel through HA's action handler (the same service the stock VA timers view calls). */
  private _cancel(timer: VATimer): void {
    if (this.preview) return;
    const tapAction: PerformActionConfig = {
      action: 'perform-action',
      perform_action: 'view_assist.cancel_timer',
      data: { timer_id: timer.id },
      ...(this.config.confirm_cancel ? { confirmation: true } : {}),
    };
    fireTapAction(this, { tap_action: tapAction });
    // With a confirmation dialog the user may still back out, so only dim without one.
    if (!this.config.confirm_cancel) this._cancelling = new Set([...this._cancelling, timer.id]);
  }

  static override styles = [
    VAWidget.styles,
    surfaceStyles,
    css`
      /*
       * Like the weather widget, the host is a size container (stretched to its grid box, or a
       * ratio capped at the available height elsewhere), so everything sizes against both
       * dimensions. The scroller scrolls when the timers don't fit, leaving the card header (and
       * the panel title) in place.
       */
      :host {
        container-type: size;
        width: 100%;
        aspect-ratio: var(--va-timers-aspect-ratio, 16 / 9);
        max-height: 100%;
        color: var(--primary-text-color);
        --timers-ringing-color: var(--va-timers-sounding-color, var(--error-color, #db4437));
      }
      /* A panel is portrait-shaped where nothing gives it a height. */
      :host([data-layout='panel']) {
        aspect-ratio: var(--va-timers-aspect-ratio, 3 / 4);
      }
      .timers {
        height: var(--va-item-height, 100%);
        max-height: var(--va-item-max-height, 100%);
        flex: none;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        gap: var(--timers-gap);
        overflow: var(--va-item-overflow, hidden);
      }
      .scroller {
        flex: 1;
        min-height: 0;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        overflow-y: auto;
        overscroll-behavior: contain;
        -webkit-overflow-scrolling: touch;
      }

      /* ---- Full layout ---- */
      .full {
        --timers-gap: min(2cqw, 2.5cqh);
      }
      .full .scroller {
        padding-block: var(--va-card-padding, min(3cqw, 3cqh));
        padding-inline: var(--va-timers-padding-inline, max(24px, min(5cqw, 8cqh)));
      }
      /* Two wide, rows as needed; tiles keep their own height rather than filling the page. */
      .full .list {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--timers-gap);
        align-content: start;
        /*
         * Centred vertically while the timers fit. Auto margins (not justify-content: center) fall
         * back to 0 when the list overflows, so it then starts at the top and scrolls normally
         * instead of being pushed out of reach above the scroll area.
         */
        margin-block: auto;
        --name-size: max(14px, min(2.4cqw, 4.5cqh));
        --main-size: max(26px, min(6cqw, 11cqh));
        --sub-size: max(12px, min(2.2cqw, 4cqh));
        --badge-size: max(40px, min(7cqw, 12cqh));
        --button-size: max(48px, min(7cqw, 12cqh));
      }
      .full .timer {
        gap: min(2.5cqw, 3cqh);
        padding: min(2cqw, 2.5cqh) min(2.5cqw, 3cqh);
        max-height: var(--va-timers-tile-max-height, max(96px, 30cqh));
      }
      /*
       * A single timer: one larger tile in the centre of the screen. Text and icon grow; the
       * cancel button keeps its usual size.
       */
      .full .list.single {
        grid-template-columns: minmax(0, var(--va-timers-single-width, max(360px, 60cqw)));
        justify-content: center;
        --name-size: max(18px, min(4cqw, 7cqh));
        --main-size: max(40px, min(12cqw, 22cqh));
        --sub-size: max(14px, min(3.4cqw, 6cqh));
        --badge-size: max(56px, min(11cqw, 20cqh));
      }
      .full .single .timer {
        max-height: var(--va-timers-single-max-height, max(160px, 55cqh));
        gap: min(3.5cqw, 4.5cqh);
        padding: min(3cqw, 4cqh) min(3.5cqw, 4.5cqh);
      }
      .full .empty-state {
        font-size: max(16px, min(4cqw, 7cqh));
        --empty-icon-size: max(48px, min(14cqw, 26cqh));
      }
      /* Narrow cards: one column. */
      @container (max-width: 600px) {
        .full .list {
          grid-template-columns: minmax(0, 1fr);
        }
      }

      /* ---- Panel layout ---- */
      /* Height budget, roughly: padding 6 + title 8 + rows of ~14 each (cqh). */
      .panel {
        --timers-gap: max(8px, min(2.5cqw, 1.8cqh));
        --panel-inline: var(--va-timers-padding-inline, max(12px, min(4cqw, 3cqh)));
        padding-block: var(--va-card-padding, max(12px, min(4cqw, 3cqh)));
      }
      .title {
        flex: none;
        padding-inline: var(--panel-inline);
        font-size: var(--va-timers-title-font-size, max(16px, min(6cqw, 4.5cqh)));
        font-weight: var(--ha-font-weight-medium, 500);
        line-height: 1.2;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .panel .scroller {
        padding-inline: var(--panel-inline);
      }
      /* One timer per row, from the top; rows keep their own height rather than filling the panel. */
      .panel .list {
        display: flex;
        flex-direction: column;
        gap: var(--timers-gap);
        --name-size: max(14px, min(4.5cqw, 3.4cqh));
        --main-size: max(24px, min(9cqw, 6.5cqh));
        --sub-size: max(12px, min(3.8cqw, 2.8cqh));
        --badge-size: max(40px, min(12cqw, 9cqh));
        --button-size: 48px;
      }
      .panel .timer {
        flex: none;
        gap: max(10px, min(3cqw, 2.2cqh));
        padding: max(8px, min(2.5cqw, 1.8cqh)) max(10px, min(3cqw, 2.2cqh));
      }
      .panel .empty-state {
        font-size: max(16px, min(5cqw, 4cqh));
        --empty-icon-size: max(48px, min(18cqw, 14cqh));
      }

      /* ---- Tile ---- */
      .timer {
        position: relative;
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) auto;
        align-items: center;
        box-sizing: border-box;
        border-radius: var(--ha-border-radius-xl, 16px);
        background: var(
          --va-timers-tile-background,
          rgba(var(--rgb-primary-text-color, 255, 255, 255), 0.08)
        );
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        overflow: hidden;
        transition: opacity 0.3s;
        --class-color: var(--va-timers-timer-color, var(--blue-color, #2196f3));
      }
      .class-alarm {
        --class-color: var(--va-timers-alarm-color, var(--orange-color, #ff9800));
      }
      .class-reminder {
        --class-color: var(--va-timers-reminder-color, var(--purple-color, #926bc7));
      }
      .class-command {
        --class-color: var(--va-timers-command-color, var(--teal-color, #009688));
      }
      .timer > * {
        position: relative;
      }
      .badge {
        display: flex;
        align-items: center;
        justify-content: center;
        width: var(--badge-size);
        height: var(--badge-size);
        border-radius: 50%;
        color: var(--class-color);
        background: color-mix(in srgb, var(--class-color) 20%, transparent);
      }
      .badge ha-svg-icon {
        --mdc-icon-size: calc(var(--badge-size) * 0.55);
      }
      .info {
        min-width: 0;
      }
      .name {
        font-size: var(--name-size);
        font-weight: var(--ha-font-weight-medium, 500);
        line-height: 1.2;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .main {
        font-size: var(--main-size);
        font-weight: var(--ha-font-weight-light, 300);
        line-height: 1.1;
        font-variant-numeric: tabular-nums;
        letter-spacing: -0.02em;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .sub {
        font-size: var(--sub-size);
        color: var(--secondary-text-color);
        line-height: 1.2;
        display: flex;
        gap: 0.8em;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .chip {
        color: var(--class-color);
        font-weight: var(--ha-font-weight-medium, 500);
      }

      /* ---- Cancel / dismiss ---- */
      .cancel {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--button-size);
        height: var(--button-size);
        padding: 0;
        border: none;
        border-radius: 50%;
        cursor: pointer;
        color: var(--timers-ringing-color);
        background: color-mix(in srgb, var(--timers-ringing-color) 18%, transparent);
        -webkit-tap-highlight-color: transparent;
      }
      .cancel ha-svg-icon {
        --mdc-icon-size: calc(var(--button-size) * 0.5);
      }
      .cancel:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: 2px;
      }
      .cancel:active {
        transform: scale(0.95);
      }
      .cancel:disabled {
        cursor: default;
      }

      /* ---- Ringing ---- */
      .ringing {
        box-shadow: inset 0 0 0 2px var(--timers-ringing-color);
      }
      /* Pulse an overlay's opacity (compositor-only, cheap on slow tablets). */
      .ringing::before {
        content: '';
        position: absolute;
        inset: 0;
        background: var(--timers-ringing-color);
        opacity: 0;
        animation: pulse 1.6s ease-in-out infinite;
        pointer-events: none;
      }
      .ringing .badge {
        color: var(--timers-ringing-color);
        background: color-mix(in srgb, var(--timers-ringing-color) 25%, transparent);
      }
      .ringing .badge ha-svg-icon {
        animation: ring 1.6s ease-in-out infinite;
      }
      .main.sounding {
        color: var(--timers-ringing-color);
        font-weight: var(--ha-font-weight-medium, 500);
      }
      .ringing .cancel {
        color: var(--text-primary-color, #fff);
        background: var(--timers-ringing-color);
      }
      .cancelling {
        opacity: 0.4;
      }
      @keyframes pulse {
        50% {
          opacity: 0.18;
        }
      }
      @keyframes ring {
        0%,
        50%,
        100% {
          transform: rotate(0);
        }
        10%,
        30% {
          transform: rotate(-14deg);
        }
        20%,
        40% {
          transform: rotate(14deg);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .ringing::before,
        .ringing .badge ha-svg-icon {
          animation: none;
        }
        .ringing::before {
          opacity: 0.12;
        }
      }

      /* ---- Empty ---- */
      .empty-state {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        gap: min(2cqw, 3cqh);
        color: var(--secondary-text-color);
      }
      .empty-state ha-svg-icon {
        --mdc-icon-size: var(--empty-icon-size);
        width: var(--mdc-icon-size);
        height: var(--mdc-icon-size);
        opacity: 0.6;
      }
    `,
  ];
}

export const timersWidget = defineWidget<TimersWidgetConfig>(
  {
    type: 'timers',
    element: 'va-card-widget-timers',
    icon: mdiTimerOutline,
    defaults: { layout: 'full', show_background: false, transparency: 0, confirm_cancel: false },
    stub: { type: 'timers' },
    describe: (t, config) =>
      config.layout === 'panel'
        ? [config.title?.trim() || t('title'), t('options.layout.panel')].join(' · ')
        : t('options.layout.full'),
    validate(config) {
      if (config.layout !== undefined && !TIMERS_LAYOUTS.includes(config.layout)) {
        throw new Error(`timers: layout must be one of ${TIMERS_LAYOUTS.join(', ')}`);
      }
      if (config.title !== undefined && typeof config.title !== 'string') {
        throw new Error('timers: title must be text');
      }
      validateTransparency('timers', config.transparency);
    },
    // The panel always has its background and a title; the full layout has neither by default.
    normalize(config) {
      const next = { ...config };
      if (next.layout === 'panel') delete next.show_background;
      else {
        delete next.title;
        if (!next.show_background) delete next.transparency;
      }
      return next;
    },
    schema: (t, config) => {
      const panel = config.layout === 'panel';
      return [
        formSection('style', [
          // The `layout` option, shown as "Mode".
          numberedChoice(
            'layout',
            TIMERS_LAYOUTS.map((value) => ({ value, label: t(`options.layout.${value}`) })),
          ),
          {
            name: '',
            type: 'grid' as const,
            schema: [
              ...(panel ? [] : [{ name: 'show_background', selector: { boolean: {} } }]),
              ...(panel || config.show_background
                ? [{ name: 'transparency', selector: transparencySelector }]
                : []),
            ],
          },
        ]),
        formSection('settings', [
          ...(panel ? [{ name: 'title', selector: { text: {} } }] : []),
          { name: 'confirm_cancel', selector: { boolean: {} } },
        ]),
      ];
    },
  },
  TimersWidget,
);
