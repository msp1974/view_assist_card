import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { property } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';
import type { HomeAssistant } from '../types/ha';
import { activateOnKey, fireTapAction } from '../utils/action';
import { ClockController, withoutDayPeriod } from '../utils/clock';
import { cssSize } from '../utils/css';
import { formatTimeParts } from '../utils/datetime';
import { safeDefine } from '../utils/define';
import { hasConfigOrEntitiesChanged } from '../utils/has-changed';
import { vaViewAction } from '../viewassist/status-items';
import type { HeaderClockConfig, Resolved } from './types';

/**
 * Time-only header clock. Shares ticking and formatting with the clock widget: 12/24 hour follows
 * the View Assist device, then the HA profile, then the language, and 12-hour time has no AM/PM.
 */
export class HeaderClock extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public config!: Resolved<HeaderClockConfig>;

  /** View Assist device time format (`hour_12` | `hour_24`), if set. */
  @property({ attribute: false }) public deviceTimeFormat?: string | null;

  /** The View Assist device's entity, the target of the navigate service. */
  @property({ attribute: false }) public device?: string | null;

  /** The device's home view (`config.dashboard.home`). */
  @property({ attribute: false }) public homePath?: string | null;

  @property({ type: Boolean }) public preview = false;

  private _clock = new ClockController(this, () => !!this.config?.show_seconds);

  protected override shouldUpdate(changedProps: PropertyValues): boolean {
    // hass only matters here for locale/time zone settings.
    return hasConfigOrEntitiesChanged(changedProps, this.hass, []);
  }

  protected override willUpdate(changedProps: PropertyValues): void {
    const old = changedProps.get('config') as Resolved<HeaderClockConfig> | undefined;
    if (old && old.show_seconds !== this.config.show_seconds) this._clock.restart();
  }

  protected override render() {
    if (!this.config) return nothing;
    const interactive = !!this._action && !this.preview;
    const parts = formatTimeParts(this._clock.now, this.hass, {
      format: 'auto',
      seconds: this.config.show_seconds,
      deviceFormat: this.deviceTimeFormat,
    });
    return html`
      <div
        class="clock"
        role=${interactive ? 'button' : nothing}
        tabindex=${interactive ? '0' : nothing}
        style=${styleMap({ fontSize: cssSize(this.config.font_size) ?? null })}
        @click=${this._tap}
        @keydown=${activateOnKey(this._tap)}
      >
        ${withoutDayPeriod(parts)
          .map((part) => part.value)
          .join('')}
      </div>
    `;
  }

  /**
   * The device's home view via VA's navigate (no tap action option, as the weather and timers).
   * Off-device, or without a home path, not tappable.
   */
  private get _action() {
    return vaViewAction(this.device, this.homePath);
  }

  private _tap = (): void => {
    const action = this._action;
    if (this.preview || !action) return;
    fireTapAction(this, action);
  };

  static override styles = css`
    :host {
      display: block;
    }
    .clock {
      font-size: var(--va-header-clock-font-size, inherit);
      font-weight: var(--va-header-clock-font-weight, var(--ha-font-weight-medium, 500));
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      line-height: 1;
    }
    .clock[role='button'] {
      cursor: pointer;
    }
  `;
}

safeDefine('va-card-header-clock', HeaderClock);
