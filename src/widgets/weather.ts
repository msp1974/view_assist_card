import {
  mdiThermometer,
  mdiWaterOutline,
  mdiWaterPercent,
  mdiWeatherPartlyCloudy,
  mdiWeatherWindy,
} from '@mdi/js';
import { css, html, nothing, type PropertyValues } from 'lit';
import { state } from 'lit/decorators.js';
import { classMap } from 'lit/directives/class-map.js';
import { styleMap } from 'lit/directives/style-map.js';
import { localize } from '../localize/localize';
import type { HassEntity } from '../types/ha';
import {
  getDateTimeFormat,
  resolveHourCycle,
  resolveLanguage,
  resolveTimeZone,
} from '../utils/datetime';
import {
  dayKey,
  pickForecastType,
  cachedForecast,
  subscribeForecast,
  supportsHourly,
  toForecastDays,
  upcomingHours,
  weatherIcon,
  type ForecastDay,
  type ForecastEntry,
  type ForecastType,
} from '../utils/weather';
import {
  isSolidSurface,
  surfaceBackground,
  surfaceStyles,
  transparencySelector,
  validateTransparency,
} from '../utils/surface';
import { formSection, numberedChoice } from '../utils/form-sections';
import {
  cssFontWeight,
  cssSize,
  fontWeightSelector,
  isCssSize,
  isFontWeight,
  type CssSize,
  type FontWeight,
} from '../utils/css';
import {
  FLEX_ALIGN,
  horizontalAlignField,
  isHorizontalAlign,
  validateHorizontalAlign,
  type HorizontalAlign,
} from '../utils/align';
import { validateWeatherStyle, weatherUnitField } from '../header/elements';
import type { HeaderWeatherConfig, WeatherUnit } from '../header/types';
import '../header/weather';
import { VAWidget, defineWidget } from './base-widget';
import type { WidgetConfig } from './types';

export const MIN_DAYS = 3;
export const MAX_DAYS = 7;
export const MIN_HOURS = 3;
export const MAX_HOURS = 12;
/** Up to this many hours fit one column; more are split over two. */
export const MAX_SINGLE_COLUMN_HOURS = 6;
/**
 * `full`: current conditions (optionally with hourly) above a row of day tiles.
 * `panel`: current conditions centred on top, the days as a list underneath.
 * `element`: the header weather element (icon + temperature), scaled to the box.
 */
export const WEATHER_LAYOUTS = ['full', 'panel', 'element'] as const;
export type WeatherLayout = (typeof WEATHER_LAYOUTS)[number];

export interface WeatherWidgetConfig extends WidgetConfig {
  type: 'weather';
  layout?: WeatherLayout;
  /** Number of forecast days (including today). */
  days?: number;
  /** Feels like / humidity / wind line. */
  show_details?: boolean;
  /** Hourly forecast to the right of the current conditions. */
  show_hourly?: boolean;
  /** Number of hours in the hourly forecast (starting with the current hour). */
  hours?: number;
  /**
   * Where the current weather sits across the box (the element mode: the icon and temperature).
   * Unset: left in full, centred in panel and element.
   */
  align?: HorizontalAlign;
  /** Element mode: how the temperature is written, as the header weather element. */
  unit?: WeatherUnit;
  /**
   * Element mode: the icon's and temperature's sizes (px or a CSS length). Unset: a share of the
   * card's width, the same in any box.
   */
  icon_font_size?: CssSize;
  temperature_font_size?: CssSize;
  temperature_font_weight?: FontWeight;
  /** Old element mode size changes (-50 to 50 %), replaced by the sizes; dropped by normalize. */
  icon_size?: number;
  text_size?: number;
  /** Theme card background behind the widget. */
  show_background?: boolean;
  /** Background transparency 0-100 (0 = solid). */
  transparency?: number;
}

/** The alignment a mode uses when `align` is unset. */
export const defaultWeatherAlign = (layout: WeatherLayout | undefined): HorizontalAlign =>
  layout === 'panel' || layout === 'element' ? 'center' : 'left';

/** `--weather-align` / `--weather-text-align` for a set alignment (unset keeps the CSS default). */
function alignStyle(align: unknown): Record<string, string | undefined> {
  if (!isHorizontalAlign(align)) return {};
  return { '--weather-align': FLEX_ALIGN[align], '--weather-text-align': align };
}

const PLACEHOLDER_DAY: ForecastDay = { key: '', date: new Date(0) };
const PLACEHOLDER_HOUR: ForecastEntry & { date: Date } = { datetime: '', date: new Date(0) };
const placeholders = <T>(count: number, item: T): T[] => Array.from({ length: count }, () => item);

/**
 * Weather display, in one of two layouts. `full`: current conditions on top (optionally with an
 * hourly panel to their right), an N-day forecast strip below. `panel`: current conditions
 * centred on top, the days as a list below. Sized against both its width and height, so it fits a
 * grid box, or the whole card in a 1x1 grid.
 */
class WeatherWidget extends VAWidget<WeatherWidgetConfig> {
  @state() private _days?: ForecastDay[];

  @state() private _hourly?: ForecastEntry[];

  private _unsubscribes: Promise<(() => void) | undefined>[] = [];

  /** Entity + options the current subscriptions were made for. */
  private _subscribedTo?: string;

  /** Entity + options the forecast state was last seeded from the cache for. */
  private _seededFor?: string;

  private get _layout(): WeatherLayout {
    const layout = this.config?.layout;
    return layout === 'panel' || layout === 'element' ? layout : 'full';
  }

  /** Always the View Assist device's weather entity (`config.default.weather_entity`). */
  private get _entityId(): string | undefined {
    return this.va?.config?.default?.weather_entity || undefined;
  }

  protected override get entities(): readonly string[] {
    const entityId = this._entityId;
    return entityId ? [entityId, 'sun.sun'] : ['sun.sun'];
  }

  public override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) this._subscribe();
  }

  public override disconnectedCallback(): void {
    super.disconnectedCallback();
    this._unsubscribeForecast();
  }

  private get _subscriptionKey(): string | undefined {
    const entityId = this._entityId;
    // The element mode shows no forecast, so it subscribes to none.
    if (this._layout === 'element') return undefined;
    return entityId && this.hass ? `${entityId}|${this._wantsHourly}` : undefined;
  }

  /** Hourly data is only shown in the full layout. */
  private get _wantsHourly(): boolean {
    return !!this.config.show_hourly && this._layout === 'full';
  }

  protected override willUpdate(changedProps: PropertyValues): void {
    super.willUpdate(changedProps);
    // The host's fallback shape depends on the layout (see styles).
    if (this.dataset.layout !== this._layout) this.dataset.layout = this._layout;
    // Seed before rendering (state set here doesn't cost another render), so the first paint
    // already has the forecast in place.
    this._seed();
  }

  protected override updated(changedProps: PropertyValues): void {
    super.updated(changedProps);
    if (this._subscriptionKey !== this._subscribedTo) this._subscribe();
  }

  /** Which forecasts to fetch for the current entity and options. */
  private _plan() {
    const entityId = this._entityId;
    const stateObj = entityId ? this.hass?.states[entityId] : undefined;
    const dayType = pickForecastType(stateObj);
    if (!this.hass || !entityId || !dayType || this._layout === 'element') return undefined;
    return {
      entityId,
      dayType,
      wantHourly: this._wantsHourly && supportsHourly(stateObj),
      timeZone: resolveTimeZone(this.hass),
    };
  }

  /** Show the last known forecast for the current entity until fresh data arrives. */
  private _seed(): void {
    const key = this._subscriptionKey;
    if (key === this._seededFor) return;
    this._seededFor = key;
    const plan = this._plan();
    const days = plan && cachedForecast(plan.entityId, plan.dayType);
    this._days = days && plan ? toForecastDays(days, plan.dayType, plan.timeZone) : undefined;
    this._hourly = plan?.wantHourly ? cachedForecast(plan.entityId, 'hourly') : undefined;
  }

  /**
   * One subscription for the day forecast and, with `show_hourly`, one for hourly data. An entity
   * that only provides hourly data gets a single subscription feeding both.
   */
  private _subscribe(): void {
    this._unsubscribeForecast();
    this._seed();
    this._subscribedTo = this._subscriptionKey;
    const plan = this._plan();
    if (!plan) return;
    const { entityId, dayType, wantHourly, timeZone } = plan;

    const subscribe = (type: ForecastType, callback: (forecast: ForecastEntry[]) => void) =>
      this._unsubscribes.push(
        subscribeForecast(this.hass!, entityId, type, callback).catch(() => undefined),
      );

    subscribe(dayType, (forecast) => {
      this._days = toForecastDays(forecast, dayType, timeZone);
      if (wantHourly && dayType === 'hourly') this._hourly = forecast;
    });
    if (wantHourly && dayType !== 'hourly') {
      subscribe('hourly', (forecast) => (this._hourly = forecast));
    }
  }

  private _unsubscribeForecast(): void {
    for (const unsubscribe of this._unsubscribes) {
      void unsubscribe.then((unsub) => unsub?.());
    }
    this._unsubscribes = [];
    this._subscribedTo = undefined;
  }

  /* ---------- Render ---------- */

  protected override render() {
    const entityId = this._entityId;
    const stateObj = entityId ? this.hass?.states[entityId] : undefined;
    if (!this.hass || !stateObj) {
      return html`
        <div class="message">
          <ha-alert alert-type="warning">
            ${
              entityId
                ? localize(this.hass, 'widgets.weather.entity_not_found', { entity: entityId })
                : localize(this.hass, 'widgets.weather.no_entity')
            }
          </ha-alert>
        </div>
      `;
    }

    if (this._layout === 'element') return this._renderElement(entityId!);

    // Until the first forecast arrives, empty tiles hold its space so nothing moves when it does.
    const plan = this._plan();
    const dayCount = Math.min(Math.max(Math.round(this.config.days ?? 5), MIN_DAYS), MAX_DAYS);
    const { today, days } = this._forecastDays(dayCount);
    const hourCount = Math.min(Math.max(Math.round(this.config.hours ?? 6), MIN_HOURS), MAX_HOURS);
    const hours = plan?.wantHourly ? upcomingHours(this._hourly ?? [], new Date(), hourCount) : [];
    const daysPending = !days.length && !!plan;
    const hoursPending = !hours.length && !!plan?.wantHourly;
    const shownHours = hoursPending ? placeholders(hourCount, PLACEHOLDER_HOUR) : hours;
    const shownDays = daysPending ? placeholders(dayCount, PLACEHOLDER_DAY) : days;
    const panel = this._layout === 'panel';
    const background = this.config.show_background;
    return html`
      <div
        class=${classMap({
          weather: true,
          panel,
          'with-hourly': shownHours.length > 0,
          surface: !!background,
          solid: !!background && isSolidSurface(this.config.transparency),
        })}
        style=${styleMap({
          '--surface-background': background
            ? surfaceBackground(this.config.transparency)
            : undefined,
          ...alignStyle(this.config.align),
        })}
      >
        ${
          panel
            ? html`
                ${this._renderCurrent(stateObj, today)}
                ${shownDays.length ? this._renderDayList(shownDays, daysPending) : nothing}
              `
            : html`
                <div class="now">
                  ${this._renderCurrent(stateObj, today)}
                  ${shownHours.length ? this._renderHourly(shownHours, hoursPending) : nothing}
                </div>
                ${shownDays.length ? this._renderForecast(shownDays, daysPending) : nothing}
              `
        }
      </div>
    `;
  }

  /** The header weather element, sized to the box (see `.element` styles). */
  private _renderElement(entityId: string) {
    const background = this.config.show_background;
    const config: HeaderWeatherConfig = { type: 'weather', unit: this.config.unit };
    return html`
      <div
        class=${classMap({
          weather: true,
          element: true,
          surface: !!background,
          solid: !!background && isSolidSurface(this.config.transparency),
        })}
        style=${styleMap({
          '--surface-background': background
            ? surfaceBackground(this.config.transparency)
            : undefined,
          ...alignStyle(this.config.align),
          '--va-header-icon-size': cssSize(this.config.icon_font_size),
          fontSize: cssSize(this.config.temperature_font_size),
          fontWeight: cssFontWeight(this.config.temperature_font_weight),
        })}
      >
        <va-card-header-weather
          .hass=${this.hass}
          .config=${config}
          .entity=${entityId}
        ></va-card-header-weather>
      </div>
    `;
  }

  private _renderCurrent(stateObj: HassEntity, today: ForecastDay | undefined) {
    const attrs = stateObj.attributes;
    const night = this.hass!.states['sun.sun']?.state === 'below_horizon';
    const condition = stateObj.state;
    const t = (key: string) => localize(this.hass, `widgets.weather.${key}`);
    const today_ =
      today && today.key === dayKey(new Date(), resolveTimeZone(this.hass)) ? today : undefined;

    const details = this.config.show_details
      ? [
          attrs.apparent_temperature !== undefined
            ? {
                icon: mdiThermometer,
                label: t('feels_like'),
                value: this._temp(attrs.apparent_temperature),
              }
            : undefined,
          attrs.humidity !== undefined
            ? {
                icon: mdiWaterPercent,
                label: t('humidity'),
                value: this.hass!.formatEntityAttributeValue(stateObj, 'humidity'),
              }
            : undefined,
          attrs.wind_speed !== undefined
            ? {
                icon: mdiWeatherWindy,
                label: t('wind'),
                value: this.hass!.formatEntityAttributeValue(stateObj, 'wind_speed'),
              }
            : undefined,
        ].filter((d) => d !== undefined)
      : [];

    return html`
      <div class="current">
        <div class="hero">
          <ha-svg-icon
            class="hero-icon cond-${condition}"
            .path=${weatherIcon(condition, night)}
          ></ha-svg-icon>
          <div class="temperature">
            ${this._number(attrs.temperature)}<span class="unit"
              >${attrs.temperature_unit ?? '°'}</span
            >
          </div>
        </div>
        <div class="hero-text">
          <div class="condition">${this.hass!.formatEntityState(stateObj)}</div>
          <div class="meta">
            ${attrs.friendly_name ?? ''}
            ${
              today_?.high !== undefined
                ? html`<span class="hilo">
                    ${t('high')} ${this._temp(today_.high)} · ${t('low')} ${this._temp(today_.low)}
                  </span>`
                : nothing
            }
          </div>
          ${
            details.length
              ? html`<div class="details">
                  ${details.map(
                    (d) =>
                      html`<span class="detail" title=${d.label}>
                        <ha-svg-icon .path=${d.icon}></ha-svg-icon>${d.value}
                      </span>`,
                  )}
                </div>`
              : nothing
          }
        </div>
      </div>
    `;
  }

  /** High large and bright, low smaller and muted. */
  private _renderTemps(day: ForecastDay) {
    return html`
      <div class="temps">
        <span class="high">${this._temp(day.high)}</span>
        <span class="low">${this._temp(day.low)}</span>
      </div>
    `;
  }

  private _renderPrecip(probability: number | undefined) {
    return html`
      <div class=${classMap({ precip: true, hidden: !probability })}>
        <ha-svg-icon .path=${mdiWaterOutline}></ha-svg-icon>${Math.round(probability ?? 0)}%
      </div>
    `;
  }

  private _renderForecast(days: ForecastDay[], placeholder = false) {
    return html`
      <div
        class=${classMap({ forecast: true, placeholder })}
        style=${styleMap({ '--days': String(days.length) })}
        aria-busy=${placeholder ? 'true' : nothing}
      >
        ${days.map(
          (day) => html`
            <div class="day">
              <div class="day-name">${this._dayName(day)}</div>
              <ha-svg-icon
                class="day-icon cond-${day.condition ?? 'unknown'}"
                .path=${weatherIcon(day.condition)}
              ></ha-svg-icon>
              ${this._renderTemps(day)} ${this._renderPrecip(day.precipitation)}
            </div>
          `,
        )}
      </div>
    `;
  }

  /** Panel layout: one row per day (name, icon, rain, high and low), spread down. */
  private _renderDayList(days: ForecastDay[], placeholder = false) {
    return html`
      <div
        class=${classMap({ 'day-list': true, placeholder })}
        style=${styleMap({ '--days': String(days.length) })}
        aria-busy=${placeholder ? 'true' : nothing}
      >
        ${days.map(
          (day) => html`
            <div class="day-row">
              <div class="day-name">${this._dayName(day)}</div>
              <ha-svg-icon
                class="day-icon cond-${day.condition ?? 'unknown'}"
                .path=${weatherIcon(day.condition)}
              ></ha-svg-icon>
              ${this._renderPrecip(day.precipitation)} ${this._renderTemps(day)}
            </div>
          `,
        )}
      </div>
    `;
  }

  private _renderHourly(hours: (ForecastEntry & { date: Date })[], placeholder = false) {
    const hourCycle = resolveHourCycle(
      undefined,
      this.hass,
      this._locale,
      this.va?.config?.dashboard?.display_settings?.time_format,
    );
    const columns = hours.length > MAX_SINGLE_COLUMN_HOURS ? 2 : 1;
    const format = getDateTimeFormat(this._locale, {
      timeZone: resolveTimeZone(this.hass),
      hourCycle,
      hour: hourCycle === 'h12' ? 'numeric' : '2-digit',
      minute: hourCycle === 'h12' ? undefined : '2-digit',
    });
    return html`
      <div
        class=${classMap({ hourly: true, placeholder })}
        aria-busy=${placeholder ? 'true' : nothing}
        style=${styleMap({
          '--columns': String(columns),
          '--rows': String(Math.ceil(hours.length / columns)),
        })}
      >
        ${hours.map(
          (hour) => html`
            <div class="hour">
              <div class="hour-time">${format.format(hour.date)}</div>
              <ha-svg-icon
                class="hour-icon cond-${hour.condition ?? 'unknown'}"
                .path=${weatherIcon(hour.condition, hour.is_daytime === false)}
              ></ha-svg-icon>
              <div class="hour-temp">${this._temp(hour.temperature)}</div>
              ${this._renderPrecip(hour.precipitation_probability)}
            </div>
          `,
        )}
      </div>
    `;
  }

  /* ---------- Helpers ---------- */

  /**
   * Today (for the high/low with the current conditions) and the forecast days after it. Today
   * isn't repeated in the forecast, and past days a provider still returns are dropped.
   */
  private _forecastDays(count: number): { today?: ForecastDay; days: ForecastDay[] } {
    const key = dayKey(new Date(), resolveTimeZone(this.hass));
    const all = this._days ?? [];
    return {
      today: all.find((d) => d.key === key),
      days: all.filter((d) => d.key > key).slice(0, count),
    };
  }

  private get _locale(): string | undefined {
    return resolveLanguage(this.hass?.locale?.language, this.hass?.language);
  }

  private _number(value: unknown): string {
    const n = Number(value);
    if (value === undefined || value === null || Number.isNaN(n)) return '–';
    return new Intl.NumberFormat(this._locale, { maximumFractionDigits: 0 }).format(n);
  }

  private _temp(value: unknown): string {
    return value === undefined || value === null ? '–' : `${this._number(value)}°`;
  }

  /** Short weekday name. */
  private _dayName(day: ForecastDay): string {
    return getDateTimeFormat(this._locale, {
      weekday: 'short',
      timeZone: resolveTimeZone(this.hass),
    }).format(day.date);
  }

  static override styles = [
    VAWidget.styles,
    surfaceStyles,
    css`
      /*
       * The host is a size container: every size below is the smaller of a width share (cqw) and
       * a height share (cqh), so the widget fits its grid box (or the space under the header) on
       * any screen shape. Height budget, roughly: padding 6 (on a surface) + current conditions ~46 + gap 2 +
       * forecast ~44 (cqh).
       */
      :host {
        container-type: size;
        /*
         * Without a given height (masonry, editor preview) use a ratio, capped at the
         * height available. The explicit width matters: with a definite height and auto width,
         * aspect-ratio would derive the width from the height and leave it narrower than its box.
         * In a grid box the layout stretches it to the box instead.
         */
        width: 100%;
        aspect-ratio: var(--va-weather-aspect-ratio, 16 / 9);
        max-height: 100%;
        --weather-gap: min(2cqw, 2cqh);
        color: var(--primary-text-color);
      }
      /* A panel is portrait-shaped where nothing gives it a height. */
      :host([data-layout='panel']) {
        aspect-ratio: var(--va-weather-aspect-ratio, 3 / 4);
      }
      /* An element is wide and short, like the header it comes from. */
      /*
       * Not a size container in element mode: its sizes are cqi of the card (ha-card is the next
       * container), so the icon and temperature are the same size in any grid box, like the
       * header's.
       */
      :host([data-layout='element']) {
        aspect-ratio: var(--va-weather-aspect-ratio, 2 / 1);
        container-type: normal;
      }
      /*
       * The header weather element at the box's size: the header's icon / text ratio (0.7),
       * sized so icon + temperature (about 0.3 + 2.6 em of text) fit the width even at +50%.
       * Height budget: icon up to 60cqh (90 at +50%) inside the padding.
       */
      .weather.element {
        align-items: var(--weather-align, center);
        justify-content: center;
        /* Defaults (the options set them inline): the header's icon / text ratio, 0.7. */
        --va-header-icon-size: var(--va-weather-element-icon-size, 10cqi);
        font-size: var(--va-weather-element-font-size, 7cqi);
        /*
         * The header's gap (0.3em) is sized for header text; at this size it leaves a wide hole,
         * on top of the icon glyph's own side bearing (about 1/12 of the icon). A small gap
         * looks like one unit, as in the header.
         */
        --va-header-weather-gap: var(--va-weather-element-gap, 0.08em);
      }
      .weather {
        height: var(--va-item-height, 100%);
        max-height: var(--va-item-max-height, 100%);
        flex: none;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        gap: var(--weather-gap);
        /*
         * Text lines are only as tall as their font, and there is no padding, so the content is
         * as tall as what it shows (an anchored item, or several in one box, then sit tight).
         */
        line-height: 1;
        overflow: var(--va-item-overflow, hidden);
      }
      /* On the background surface, room inside its edge. */
      .weather.surface {
        padding-block: var(--va-card-padding, min(3cqw, 3cqh));
        padding-inline: var(--va-weather-padding-inline, max(24px, min(5cqw, 8cqh)));
      }
      .weather.panel.surface {
        padding-inline: var(--va-weather-padding-inline, max(16px, min(6cqw, 4cqh)));
      }
      .weather.element.surface {
        padding-inline: var(--va-card-padding, min(3cqw, 3cqh));
      }
      .message {
        padding: 16px;
      }

      /* ---- Current conditions ---- */
      .now {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--weather-gap);
        min-height: 0;
        overflow: hidden;
      }
      /* Icon and temperature on top, the condition and details underneath. */
      .current {
        display: flex;
        flex-direction: column;
        align-items: var(--weather-align, flex-start);
        text-align: var(--weather-text-align, start);
        min-width: 0;
      }
      /* Without the hourly panel beside it, the current weather moves across the row. */
      .weather:not(.with-hourly) .now {
        justify-content: var(--weather-align, space-between);
      }
      .hero {
        display: flex;
        align-items: center;
        gap: min(2cqw, 3cqh);
      }
      .hero-icon {
        --mdc-icon-size: var(--va-weather-icon-size, min(16cqw, 24cqh));
        width: var(--mdc-icon-size);
        height: var(--mdc-icon-size);
        flex: none;
        filter: drop-shadow(0 4px 12px rgba(0, 0, 0, 0.25));
      }
      .hero-text {
        min-width: 0;
        max-width: 100%;
      }
      .temperature {
        font-size: var(--va-weather-temp-font-size, max(24px, min(16cqw, 22cqh)));
        font-weight: var(--ha-font-weight-light, 300);
        line-height: 1;
        letter-spacing: -0.03em;
      }
      .unit {
        font-size: 0.35em;
        vertical-align: top;
        margin-inline-start: 0.1em;
        color: var(--secondary-text-color);
        letter-spacing: 0;
      }
      .condition {
        font-size: max(14px, min(4.5cqw, 6cqh));
        font-weight: var(--ha-font-weight-medium, 500);
        margin-top: 0.2em;
        white-space: nowrap;
        overflow: hidden;
        /* Cut off sideways only: descenders reach below a line height of 1. */
        overflow: clip visible;
        text-overflow: ellipsis;
      }
      .meta,
      .details {
        justify-content: var(--weather-align, flex-start);
        font-size: max(11px, min(2.6cqw, 4cqh));
        color: var(--secondary-text-color);
        margin-top: 0.3em;
        display: flex;
        flex-wrap: wrap;
        gap: 0.3em 1em;
      }
      .detail {
        display: inline-flex;
        align-items: center;
        gap: 0.25em;
        white-space: nowrap;
      }
      .detail ha-svg-icon {
        --mdc-icon-size: 1.1em;
      }

      /* ---- Hourly ---- */
      /* Beside the hourly panel the current conditions give up some width. */
      .with-hourly .hero-icon {
        --mdc-icon-size: var(--va-weather-icon-size, min(11cqw, 24cqh));
      }
      .with-hourly .temperature {
        font-size: var(--va-weather-temp-font-size, max(24px, min(10cqw, 22cqh)));
      }
      .with-hourly .current {
        flex: none;
        max-width: 45%;
      }
      /*
       * Hours run down one column, or two (first column first) when there are more than
       * MAX_SINGLE_COLUMN_HOURS; rows spread evenly over the height.
       */
      .hourly {
        flex: 1;
        align-self: stretch;
        min-width: 0;
        max-width: var(--va-weather-hourly-max-width, calc(var(--columns) * max(160px, 50cqh)));
        margin-inline-start: auto;
        box-sizing: border-box;
        display: grid;
        grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
        grid-template-rows: repeat(var(--rows), minmax(0, 1fr));
        grid-auto-flow: column;
        column-gap: min(3cqw, 4cqh);
        padding: min(1.5cqw, 2cqh) min(2.5cqw, 3cqh);
        border-radius: var(--ha-border-radius-xl, 16px);
        background: var(
          --va-weather-tile-background,
          rgba(var(--rgb-primary-text-color, 255, 255, 255), 0.08)
        );
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
      }
      .hour {
        display: flex;
        align-items: center;
        gap: min(1.2cqw, 1.8cqh);
        min-width: 0;
        min-height: 0;
        font-size: max(11px, min(2cqw, 4cqh));
        line-height: 1;
      }
      .hour-time {
        flex: none;
        min-width: 3.2em;
        color: var(--secondary-text-color);
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
      .hour-icon {
        --mdc-icon-size: max(16px, min(3.2cqw, 6cqh));
        width: var(--mdc-icon-size);
        height: var(--mdc-icon-size);
        flex: none;
      }
      .hour-temp {
        font-size: 1.15em;
        font-weight: var(--ha-font-weight-medium, 500);
        font-variant-numeric: tabular-nums;
      }
      .hour .precip {
        margin-inline-start: auto;
        font-size: 0.9em;
      }

      /* Space held for a forecast that hasn't arrived yet: empty tiles, no content. */
      .placeholder .day > *,
      .placeholder .hour > * {
        visibility: hidden;
      }

      /* ---- Forecast ---- */
      /*
       * Tiles share the full width equally, up to a maximum tied to the height so they stay
       * tile-shaped on very wide screens; the row is then centred.
       */
      .forecast {
        --tile-gap: min(1.5cqw, 1.5cqh);
        --tile-max: var(--va-weather-day-max-width, max(140px, 40cqh));
        flex: none;
        display: grid;
        grid-template-columns: repeat(var(--days), minmax(0, 1fr));
        gap: var(--tile-gap);
        width: min(100%, calc(var(--days) * var(--tile-max) + (var(--days) - 1) * var(--tile-gap)));
        align-self: center;
      }
      .day {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: min(1cqw, 1.2cqh);
        padding: min(2cqw, 2.2cqh) min(1cqw, 1.2cqh);
        border-radius: var(--ha-border-radius-xl, 16px);
        background: var(
          --va-weather-tile-background,
          rgba(var(--rgb-primary-text-color, 255, 255, 255), 0.08)
        );
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        min-width: 0;
      }
      .day-name {
        font-size: max(13px, min(3.4cqw, 6cqh));
        font-weight: var(--ha-font-weight-medium, 500);
        line-height: 1;
        white-space: nowrap;
        overflow: hidden;
        /* Cut off sideways only: descenders reach below a line height of 1. */
        overflow: clip visible;
        text-overflow: ellipsis;
        max-width: 100%;
      }
      .day-icon {
        --mdc-icon-size: max(24px, min(9cqw, 13cqh));
        width: var(--mdc-icon-size);
        height: var(--mdc-icon-size);
      }
      /*
       * The high stands out (primary text: white over the View Assist background); the low is
       * smaller and muted.
       */
      .temps {
        display: flex;
        align-items: baseline;
        gap: 0.4em;
        font-size: max(12px, min(2.8cqw, 5cqh));
        line-height: 1;
        font-variant-numeric: tabular-nums;
      }
      .high {
        font-size: 1.5em;
        font-weight: var(--ha-font-weight-medium, 500);
        color: var(--primary-text-color);
      }
      .low {
        color: var(--secondary-text-color);
        opacity: 0.8;
      }
      .precip {
        display: inline-flex;
        align-items: center;
        gap: 0.15em;
        font-size: max(10px, min(2cqw, 4cqh));
        line-height: 1;
        color: var(--va-weather-rain-color, #64b5f6);
      }
      .precip.hidden {
        visibility: hidden;
      }
      .precip ha-svg-icon {
        --mdc-icon-size: 1em;
      }

      /* ---- Condition colours ---- */
      .cond-sunny {
        color: var(--va-weather-sunny-color, #fdb813);
      }
      .cond-clear-night {
        color: var(--va-weather-night-color, #c5cae9);
      }
      .cond-partlycloudy {
        color: var(--va-weather-partlycloudy-color, #ffd54f);
      }
      .cond-cloudy {
        color: var(--va-weather-cloudy-color, #b0bec5);
      }
      .cond-fog {
        color: var(--va-weather-fog-color, #cfd8dc);
      }
      .cond-rainy,
      .cond-snowy-rainy {
        color: var(--va-weather-rainy-color, #64b5f6);
      }
      .cond-pouring {
        color: var(--va-weather-pouring-color, #42a5f5);
      }
      .cond-lightning,
      .cond-lightning-rainy {
        color: var(--va-weather-lightning-color, #ffca28);
      }
      .cond-snowy,
      .cond-hail {
        color: var(--va-weather-snowy-color, #e3f2fd);
      }
      .cond-windy,
      .cond-windy-variant {
        color: var(--va-weather-windy-color, #80cbc4);
      }
      .cond-exceptional {
        color: var(--va-weather-exceptional-color, var(--error-color, #ef5350));
      }

      /* ---- Panel layout ---- */
      /*
       * Height budget, roughly: padding 6 + icon/temperature 16 + condition 5 + meta and details
       * 8 + gap 2 + day list (the rest, rows up to 18cqw each) (cqh).
       */
      .panel .current {
        flex: none;
        align-items: var(--weather-align, center);
        text-align: var(--weather-text-align, center);
      }
      .panel .hero-icon {
        --mdc-icon-size: var(--va-weather-icon-size, min(24cqw, 16cqh));
      }
      .panel .temperature {
        font-size: var(--va-weather-temp-font-size, max(24px, min(20cqw, 14cqh)));
      }
      .panel .condition {
        font-size: max(14px, min(6cqw, 4.5cqh));
      }
      .panel .meta,
      .panel .details {
        justify-content: var(--weather-align, center);
        font-size: max(11px, min(3.8cqw, 2.8cqh));
      }
      /* Rows share the height evenly, up to a comfortable maximum; the list is then centred. */
      .day-list {
        flex: 1;
        min-height: 0;
        display: grid;
        grid-template-rows: repeat(
          var(--days),
          minmax(0, var(--va-weather-row-max, max(40px, 18cqw)))
        );
        align-content: center;
      }
      .day-row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto minmax(3.4em, 1fr) minmax(5em, auto);
        align-items: center;
        column-gap: min(3cqw, 2cqh);
        min-height: 0;
        overflow: hidden;
        font-size: max(13px, min(5cqw, 3.8cqh));
        line-height: 1;
        font-variant-numeric: tabular-nums;
        border-bottom: 1px solid rgba(var(--rgb-primary-text-color, 255, 255, 255), 0.12);
      }
      .day-row:last-child {
        border-bottom: none;
      }
      .day-row .day-name {
        font-size: 1.15em;
      }
      .day-row .day-icon {
        --mdc-icon-size: max(24px, min(11cqw, 8cqh));
      }
      .day-row .precip {
        font-size: 0.8em;
        justify-self: center;
      }
      .day-row .temps {
        font-size: 1em;
        justify-content: flex-end;
      }
      .placeholder .day-row > * {
        visibility: hidden;
      }

      /* Narrow: the hourly panel moves under the current conditions. */
      @container (max-width: 480px) {
        .now {
          flex-direction: column;
          align-items: flex-start;
        }
        .with-hourly .current {
          max-width: none;
        }
        .hourly {
          width: 100%;
          max-width: none;
          margin-inline-start: 0;
          align-self: auto;
        }
      }
    `,
  ];
}

export const weatherWidget = defineWidget<WeatherWidgetConfig>(
  {
    type: 'weather',
    element: 'va-card-widget-weather',
    icon: mdiWeatherPartlyCloudy,
    defaults: {
      layout: 'full',
      days: 5,
      show_details: true,
      show_hourly: false,
      hours: 6,
      unit: 'full',
      show_background: false,
      transparency: 0,
    },
    stub: { type: 'weather' },
    describe: (t, config) => t(`options.layout.${config.layout ?? 'full'}`),
    validate(config) {
      if (config.layout !== undefined && !WEATHER_LAYOUTS.includes(config.layout)) {
        throw new Error(`weather: layout must be one of ${WEATHER_LAYOUTS.join(', ')}`);
      }
      validateTransparency('weather', config.transparency);
      validateWeatherStyle({ unit: config.unit }, 'weather');
      for (const field of ['icon_font_size', 'temperature_font_size'] as const) {
        const value = config[field];
        if (value !== undefined && value !== '' && !isCssSize(value)) {
          throw new Error(
            `weather: ${field} must be a number (px) or a size such as 6rem or 10cqi`,
          );
        }
      }
      const weight: unknown = config.temperature_font_weight;
      if (weight !== undefined && weight !== '' && !isFontWeight(weight)) {
        throw new Error(
          'weather: temperature_font_weight must be one of thin, light, regular, medium, bold, ...',
        );
      }
      validateHorizontalAlign(config.align, 'weather');
    },
    normalize(config) {
      const next = { ...config };
      // The entity option was removed (the device's weather entity is always used), and the
      // element's size changes became sizes.
      delete next.entity;
      delete next.icon_size;
      delete next.text_size;
      if (next.layout === 'element') {
        // Only the current weather: no forecast options.
        delete next.days;
        delete next.show_details;
        delete next.show_hourly;
        delete next.hours;
      } else {
        delete next.unit;
        delete next.icon_font_size;
        delete next.temperature_font_size;
        delete next.temperature_font_weight;
      }
      if (next.layout === 'panel') {
        delete next.show_hourly;
        delete next.hours;
      }
      if (!next.show_background) delete next.transparency;
      // The mode's own alignment needn't be saved (it follows the mode if that changes).
      if (next.align === defaultWeatherAlign(next.layout)) delete next.align;
      return next;
    },
    schema: (t, config, common, hass) => [
      formSection('layout', [
        { ...horizontalAlignField(common), default: defaultWeatherAlign(config.layout) },
      ]),
      formSection('style', [
        // The `layout` option, shown as "Mode".
        numberedChoice(
          'layout',
          WEATHER_LAYOUTS.map((value) => ({ value, label: t(`options.layout.${value}`) })),
        ),
        ...(config.layout === 'element'
          ? [
              weatherUnitField(t, hass),
              // One row per part: the icon's size, then the temperature's size and weight.
              { name: 'icon_font_size', selector: { text: {} } },
              {
                name: '',
                type: 'grid' as const,
                schema: [
                  { name: 'temperature_font_size', selector: { text: {} } },
                  { name: 'temperature_font_weight', selector: fontWeightSelector(common) },
                ],
              },
            ]
          : []),
        {
          name: '',
          type: 'grid',
          schema: [
            { name: 'show_background', selector: { boolean: {} } },
            ...(config.show_background
              ? [{ name: 'transparency', selector: transparencySelector }]
              : []),
          ],
        },
      ]),
      formSection(
        'settings',
        config.layout === 'element'
          ? []
          : [
              // Each on its own line.
              {
                name: 'days',
                selector: { number: { min: MIN_DAYS, max: MAX_DAYS, step: 1, mode: 'slider' } },
              },
              { name: 'show_details', selector: { boolean: {} } },
              // The hourly panel only fits beside the current conditions in the full layout.
              ...(config.layout !== 'panel'
                ? [
                    {
                      name: '',
                      type: 'grid' as const,
                      schema: [
                        { name: 'show_hourly', selector: { boolean: {} } },
                        ...(config.show_hourly
                          ? [
                              {
                                name: 'hours',
                                selector: {
                                  number: {
                                    min: MIN_HOURS,
                                    max: MAX_HOURS,
                                    step: 1,
                                    mode: 'slider' as const,
                                  },
                                },
                              },
                            ]
                          : []),
                      ],
                    },
                  ]
                : []),
            ],
      ),
    ],
  },
  WeatherWidget,
);
