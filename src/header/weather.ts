import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { property } from 'lit/decorators.js';
import type { HomeAssistant } from '../types/ha';
import { activateOnKey, fireTapAction, hasAction } from '../utils/action';
import { safeDefine } from '../utils/define';
import { hasConfigOrEntitiesChanged } from '../utils/has-changed';
import type { HeaderWeatherConfig } from './types';

/** Weather condition icon + current temperature. */
export class HeaderWeather extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public config!: HeaderWeatherConfig;

  /** Resolved entity id (config, else the View Assist device's weather entity). */
  @property({ attribute: false }) public entity?: string;

  @property({ type: Boolean }) public preview = false;

  protected override shouldUpdate(changedProps: PropertyValues): boolean {
    return hasConfigOrEntitiesChanged(changedProps, this.hass, [this.entity]);
  }

  protected override render() {
    const stateObj = this.entity ? this.hass?.states[this.entity] : undefined;
    if (!this.hass || !stateObj) return nothing;

    const temperature = stateObj.attributes.temperature;
    const interactive = hasAction(this.config.tap_action) && !this.preview;
    return html`
      <div
        class="weather"
        role=${interactive ? 'button' : nothing}
        tabindex=${interactive ? '0' : nothing}
        @click=${this._tap}
        @keydown=${activateOnKey(this._tap)}
      >
        <ha-state-icon .hass=${this.hass} .stateObj=${stateObj}></ha-state-icon>
        ${
          temperature !== undefined && temperature !== null
            ? html`<span class="temperature">
                ${this.hass.formatEntityAttributeValue(stateObj, 'temperature')}
              </span>`
            : nothing
        }
      </div>
    `;
  }

  private _tap = (): void => {
    if (this.preview) return;
    fireTapAction(this, { entity: this.entity, tap_action: this.config.tap_action });
  };

  static override styles = css`
    :host {
      display: block;
    }
    .weather {
      display: flex;
      align-items: center;
      gap: 0.3em;
      white-space: nowrap;
    }
    .weather[role='button'] {
      cursor: pointer;
    }
    /*
     * Both boxes are only as tall as what they show, so centring lines them up: the icon's
     * inline wrappers would otherwise sit on a text line (the header font's line height, with
     * room for descenders below the icon), and the temperature's line adds leading above it.
     */
    ha-state-icon {
      --mdc-icon-size: var(--va-header-icon-size);
      --ha-icon-display: block;
      display: flex;
      line-height: 0;
    }
    .temperature {
      line-height: 1;
    }
  `;
}

safeDefine('va-card-header-weather', HeaderWeather);
