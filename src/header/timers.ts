import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { property, state } from 'lit/decorators.js';
import type { ActionConfig, HomeAssistant } from '../types/ha';
import { activateOnKey, fireTapAction, hasAction } from '../utils/action';
import { resolveHourCycle, resolveLanguage, resolveTimeZone } from '../utils/datetime';
import { safeDefine } from '../utils/define';
import { hasConfigOrEntitiesChanged } from '../utils/has-changed';
import { getServerTimeDelta } from '../viewassist/store';
import {
  formatCountdown,
  isCountdown,
  TIMER_ICONS,
  timerExpiry,
  upcomingTimers,
} from '../viewassist/timers';
import type { VATimer } from '../viewassist/types';
import type { HeaderTimersConfig, Resolved } from './types';

const DAY_MS = 86_400_000;

/** Pill showing the next expiring View Assist timers, alarms and reminders. */
export class HeaderTimers extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public config!: Resolved<HeaderTimersConfig>;

  @property({ attribute: false }) public timers?: VATimer[] | null;

  /** The View Assist device's timers view (`config.dashboard.timers`), e.g. `/view-assist/alarm`. */
  @property({ attribute: false }) public timersPath?: string | null;

  /** View Assist device time format (`hour_12` | `hour_24`), if set. */
  @property({ attribute: false }) public deviceTimeFormat?: string | null;

  @property({ type: Boolean }) public preview = false;

  @state() private _now = Date.now();

  private _ticker?: number;

  public override connectedCallback(): void {
    super.connectedCallback();
    this._ticker = window.setInterval(() => {
      // Only re-render while something is counting down.
      if (this._visible().length) this._now = Date.now();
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

  private _visible(): VATimer[] {
    return upcomingTimers(this.timers, this.config?.count ?? 0);
  }

  protected override render() {
    const timers = this._visible();
    if (!timers.length) return nothing;

    const now = this._now + getServerTimeDelta();
    const interactive = hasAction(this._action) && !this.preview;
    return html`
      <div
        class="pill"
        role=${interactive ? 'button' : nothing}
        tabindex=${interactive ? '0' : nothing}
        @click=${this._tap}
        @keydown=${activateOnKey(this._tap)}
      >
        ${timers.map(
          (timer) => html`
            <span class="timer ${timer.status}">
              <ha-icon .icon=${TIMER_ICONS[timer.timer_class] ?? TIMER_ICONS.timer}></ha-icon>
              ${
                this.config.show_name && timer.name
                  ? html`<span class="name">${timer.name}</span>`
                  : nothing
              }
              <span class="value">${this._formatValue(timer, now)}</span>
            </span>
          `,
        )}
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
   * The configured tap action, else navigate to the device's timers view (the same view VA opens
   * when a timer goes off). VA adds a missing leading slash, so do the same.
   */
  private get _action(): ActionConfig | undefined {
    if (this.config.tap_action) return this.config.tap_action;
    const path = this.timersPath?.trim();
    if (!path) return undefined;
    return { action: 'navigate', navigation_path: path.startsWith('/') ? path : `/${path}` };
  }

  private _tap = (): void => {
    if (this.preview) return;
    fireTapAction(this, { tap_action: this._action });
  };

  static override styles = css`
    :host {
      display: block;
      min-width: 0;
    }
    .pill {
      display: flex;
      align-items: center;
      gap: 0.75em;
      padding: 0.2em 0.8em;
      border-radius: 999px;
      background: var(
        --va-header-pill-background,
        rgba(var(--rgb-primary-text-color, 0, 0, 0), 0.08)
      );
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
    .timer + .timer {
      padding-inline-start: 0.75em;
      border-inline-start: 1px solid var(--divider-color);
    }
    ha-icon {
      --mdc-icon-size: 1.1em;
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
