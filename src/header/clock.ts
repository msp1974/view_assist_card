import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { property } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';
import type { HomeAssistant } from '../types/ha';
import { activateOnKey, fireTapAction, hasAction } from '../utils/action';
import { ClockController, renderTimeParts } from '../utils/clock';
import { cssSize } from '../utils/css';
import { formatTimeParts } from '../utils/datetime';
import { safeDefine } from '../utils/define';
import { hasConfigOrEntitiesChanged } from '../utils/has-changed';
import type { HeaderClockConfig, Resolved } from './types';

/** Time-only header clock. Shares ticking and formatting with the clock widget. */
export class HeaderClock extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public config!: Resolved<HeaderClockConfig>;

  /** View Assist device time format (`hour_12` | `hour_24`), if set. */
  @property({ attribute: false }) public deviceTimeFormat?: string | null;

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
    const interactive = hasAction(this.config.tap_action) && !this.preview;
    const parts = formatTimeParts(this._clock.now, this.hass, {
      format: this.config.time_format,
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
        ${renderTimeParts(parts)}
      </div>
    `;
  }

  private _tap = (): void => {
    if (this.preview) return;
    fireTapAction(this, { tap_action: this.config.tap_action });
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
    .period {
      font-size: 0.6em;
      margin-inline: 0.15em;
    }
  `;
}

safeDefine('va-card-header-clock', HeaderClock);
