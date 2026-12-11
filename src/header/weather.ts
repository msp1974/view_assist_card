import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { property } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';
import type { HomeAssistant } from '../types/ha';
import { activateOnKey, fireTapAction } from '../utils/action';
import { safeDefine } from '../utils/define';
import { hasConfigOrEntitiesChanged } from '../utils/has-changed';
import { vaViewAction } from '../viewassist/status-items';
import { MAX_SIZE_CHANGE, type HeaderWeatherConfig, type WeatherUnit } from './types';

/** The number alone from HA's formatted temperature (`21 °C` -> `21`), in its number format. */
export function temperatureNumber(formatted: string): string {
  return formatted.replace(/[\s\u00a0\u202f]*°?[A-Za-z]*$/, '');
}

/** The temperature as the `unit` option writes it: `21`, `21°` or HA's own `21 °C`. */
export function formatTemperature(formatted: string, unit: WeatherUnit | undefined): string {
  if (unit === 'none') return temperatureNumber(formatted);
  if (unit === 'degree') return `${temperatureNumber(formatted)}°`;
  return formatted;
}

/** A size change option (-50 to 50 %) as a CSS scale factor, or null for none. */
export function sizeScale(change: unknown): string | null {
  if (typeof change !== 'number' || !Number.isFinite(change) || change === 0) return null;
  const clamped = Math.min(Math.max(change, -MAX_SIZE_CHANGE), MAX_SIZE_CHANGE);
  return String(1 + clamped / 100);
}

/** Weather condition icon + current temperature. */
export class HeaderWeather extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public config!: HeaderWeatherConfig;

  /** Resolved entity id (config, else the View Assist device's weather entity). */
  @property({ attribute: false }) public entity?: string;

  /** The View Assist device's entity, the target of the navigate service. */
  @property({ attribute: false }) public device?: string | null;

  /** The device's weather view (`config.dashboard.weather`), e.g. `/view-assist/weather`. */
  @property({ attribute: false }) public weatherPath?: string | null;

  @property({ type: Boolean }) public preview = false;

  protected override shouldUpdate(changedProps: PropertyValues): boolean {
    return hasConfigOrEntitiesChanged(changedProps, this.hass, [this.entity]);
  }

  protected override render() {
    const stateObj = this.entity ? this.hass?.states[this.entity] : undefined;
    if (!this.hass || !stateObj) return nothing;

    const temperature = stateObj.attributes.temperature;
    const interactive = !!this._action && !this.preview;
    return html`
      <div
        class="weather"
        style=${styleMap({
          '--va-header-weather-icon-scale': sizeScale(this.config.icon_size),
          '--va-header-weather-text-scale': sizeScale(this.config.text_size),
        })}
        role=${interactive ? 'button' : nothing}
        tabindex=${interactive ? '0' : nothing}
        @click=${this._tap}
        @keydown=${activateOnKey(this._tap)}
      >
        <ha-state-icon .hass=${this.hass} .stateObj=${stateObj}></ha-state-icon>
        ${
          temperature !== undefined && temperature !== null
            ? html`<span class="temperature">
                ${formatTemperature(
                  this.hass.formatEntityAttributeValue(stateObj, 'temperature'),
                  this.config.unit,
                )}
              </span>`
            : nothing
        }
      </div>
    `;
  }

  /**
   * The device's weather view via VA's navigate (no tap action option, as the timers pill).
   * Off-device, or in the weather widget's element mode (no device given), not tappable.
   */
  private get _action() {
    return vaViewAction(this.device, this.weatherPath);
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
    .weather {
      display: flex;
      align-items: center;
      gap: var(--va-header-weather-gap, 0.3em);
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
      --mdc-icon-size: calc(var(--va-header-icon-size) * var(--va-header-weather-icon-scale, 1));
      --ha-icon-display: block;
      display: flex;
      line-height: 0;
    }
    .temperature {
      line-height: 1;
      font-size: calc(1em * var(--va-header-weather-text-scale, 1));
    }
  `;
}

safeDefine('va-card-header-weather', HeaderWeather);
