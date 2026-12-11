import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { property, state } from 'lit/decorators.js';
import type { HomeAssistant } from '../types/ha';
import { activateOnKey, fireTapAction } from '../utils/action';
import { resolveHourCycle, resolveLanguage, resolveTimeZone } from '../utils/datetime';
import { localize } from '../localize/localize';
import { safeDefine } from '../utils/define';
import { hasConfigOrEntitiesChanged } from '../utils/has-changed';
import { vaNavigateAction } from '../viewassist/status-items';
import { getServerTimeDelta } from '../viewassist/store';
import {
  activeTimers,
  formatCountdown,
  isCountdown,
  pillTimer,
  TIMER_ICONS,
  timerExpiry,
} from '../viewassist/timers';
import type { VATimer } from '../viewassist/types';
import type { HeaderTimersConfig, Resolved } from './types';

const DAY_MS = 86_400_000;

/**
 * Pill showing one View Assist timer: the interval timer due first, else the next alarm or
 * reminder. A badge gives the number of active timers when there are two or more.
 */
export class HeaderTimers extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public config!: Resolved<HeaderTimersConfig>;

  @property({ attribute: false }) public timers?: VATimer[] | null;

  /** The View Assist device's timers view (`config.dashboard.timers`), e.g. `/view-assist/alarm`. */
  @property({ attribute: false }) public timersPath?: string | null;

  /** The View Assist device's entity, the target of the navigate service. */
  @property({ attribute: false }) public device?: string | null;

  /** View Assist device time format (`hour_12` | `hour_24`), if set. */
  @property({ attribute: false }) public deviceTimeFormat?: string | null;

  @property({ type: Boolean }) public preview = false;

  @state() private _now = Date.now();

  private _ticker?: number;

  public override connectedCallback(): void {
    super.connectedCallback();
    this._ticker = window.setInterval(() => {
      // Only re-render while something is counting down.
      if (pillTimer(this.timers)) this._now = Date.now();
    }, 1000);
  }

  public override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this._ticker);
  }

  protected override shouldUpdate(changedProps: PropertyValues): boolean {
    // hass only matters here for locale/time zone settings.
    return hasConfigOrEntitiesChanged(changedProps, this.hass, []);
  }

  protected override render() {
    const timer = pillTimer(this.timers);
    if (!timer) return nothing;

    const count = activeTimers(this.timers).length;
    const now = this._now + getServerTimeDelta();
    const interactive = !!this._action && !this.preview;
    const badge = count > 1 ? localize(this.hass, 'card.timers.active', { count }) : undefined;
    return html`
      <div
        class="pill"
        role=${interactive ? 'button' : nothing}
        tabindex=${interactive ? '0' : nothing}
        aria-label=${badge ?? nothing}
        @click=${this._tap}
        @keydown=${activateOnKey(this._tap)}
      >
        <span class="timer ${timer.status}">
          <ha-icon .icon=${TIMER_ICONS[timer.timer_class] ?? TIMER_ICONS.timer}></ha-icon>
          ${
            this.config.show_name && timer.name
              ? html`<span class="name">${timer.name}</span>`
              : nothing
          }
          <span class="value">${this._formatValue(timer, now)}</span>
        </span>
        ${
          badge
            ? html`<span class="badge" title=${badge} aria-hidden="true">${count}</span>`
            : nothing
        }
      </div>
    `;
  }

  private _formatValue(timer: VATimer, now: number): string {
    const expiry = timerExpiry(timer);
    if (isCountdown(timer)) return formatCountdown(expiry - now);

    const locale = resolveLanguage(this.hass?.locale?.language, this.hass?.language);
    const options: Intl.DateTimeFormatOptions = {
      hour: 'numeric',
      minute: '2-digit',
      hourCycle: resolveHourCycle('auto', this.hass, locale, this.deviceTimeFormat),
      timeZone: resolveTimeZone(this.hass),
    };
    // Alarms more than a day away also show the weekday.
    if (expiry - now >= DAY_MS - 60_000) options.weekday = 'short';
    return new Intl.DateTimeFormat(locale, options).format(expiry);
  }

  /**
   * Show the device's timers view (the same view VA opens when a timer goes off) with VA's
   * `view_assist.navigate` service, so VA knows the device moved there. VA adds a missing
   * leading slash, so do the same. Off-device (no entity or path) it does nothing.
   */
  private get _action() {
    const path = this.timersPath?.trim();
    if (!path || !this.device) return undefined;
    return vaNavigateAction(this.device, path.startsWith('/') ? path : `/${path}`);
  }

  private _tap = (): void => {
    const action = this._action;
    if (this.preview || !action) return;
    fireTapAction(this, action);
  };

  static override styles = css`
    :host {
      display: block;
      min-width: 0;
    }
    /*
     * The theme's card background (the night palette at night), with the theme's own text colour
     * on it, as solid widget surfaces: the card's light text over a background image would be lost
     * on a light theme's pill (25% see-through, still solid enough for those colours). Slightly
     * smaller text than the header's, and a snug pill. Line height 1 and flex boxes throughout, so
     * the icon (1em, the text's size) and the text are centred on each other and in the pill.
     */
    .pill {
      display: flex;
      align-items: center;
      gap: 0.6em;
      padding: 0.2em 0.6em;
      border-radius: 999px;
      font-size: var(--va-header-pill-font-size, 0.85em);
      line-height: 1;
      background: var(
        --va-header-pill-background,
        color-mix(
          in srgb,
          var(
              --va-card-base-background,
              var(--ha-card-background, var(--card-background-color, #fff))
            )
            75%,
          transparent
        )
      );
      color: var(--va-theme-primary-text-color, var(--primary-text-color));
      --primary-text-color: var(--va-theme-primary-text-color);
      --secondary-text-color: var(--va-theme-secondary-text-color);
      text-shadow: none;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .pill[role='button'] {
      cursor: pointer;
    }
    .timer {
      display: flex;
      align-items: center;
      gap: 0.25em;
    }
    /*
     * Number of active timers (two or more) in the theme's primary colour, inside the pill at its
     * end, centred: a corner badge would stick out of the header (off the top of the screen when
     * the header is at the top). Smaller than the text's line, so the pill keeps its height.
     */
    .badge {
      flex: none;
      margin-inline-end: -0.3em;
      box-sizing: border-box;
      min-width: 1.4em;
      height: 1.4em;
      padding: 0 0.3em;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 0.7em;
      font-size: var(--va-header-pill-badge-font-size, 0.65em);
      font-weight: 600;
      line-height: 1;
      background: var(--va-header-pill-badge-color, var(--primary-color));
      color: var(--va-header-pill-badge-text-color, var(--text-primary-color, #fff));
    }
    ha-icon {
      --mdc-icon-size: 1em;
      display: flex;
      flex: none;
    }
    .name,
    .value {
      display: block;
    }
    .name {
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 8em;
    }
    .sounding {
      color: var(--va-header-timer-sounding-color, var(--error-color));
      animation: blink 1s step-start infinite;
    }
    @keyframes blink {
      50% {
        opacity: 0.4;
      }
    }
  `;
}

safeDefine('va-card-header-timers', HeaderTimers);
