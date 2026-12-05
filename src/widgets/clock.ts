import { mdiClockOutline } from '@mdi/js';
import { css, html, nothing, type PropertyValues } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';
import type { Translate } from '../localize/localize';
import {
  cssFontWeight,
  cssOffset,
  cssSize,
  fontWeightSelector,
  isCssOffset,
  isCssSize,
  isFontWeight,
  type CssSize,
  type FontWeight,
} from '../utils/css';
import { ClockController, withoutDayPeriod } from '../utils/clock';
import {
  formatTimeParts,
  getDateTimeFormat,
  resolveLanguage,
  resolveTimeZone,
} from '../utils/datetime';
import { VAWidget, defineWidget } from './base-widget';
import type { WidgetConfig } from './types';

const DATE_FORMATS = ['short', 'medium', 'long', 'full'] as const;
type DateFormat = (typeof DATE_FORMATS)[number];

export interface ClockWidgetConfig extends WidgetConfig {
  type: 'clock';
  show_seconds?: boolean;
  show_date?: boolean;
  date_format?: DateFormat;
  /** BCP 47 language for formatting; defaults to the user's HA language. */
  language?: string;
  /** Number (px) or CSS length, e.g. `6rem`, `20cqi`. Empty = scale with the card. */
  time_font_size?: CssSize;
  date_font_size?: CssSize;
  /** Named weight (`light`, `bold`, ...). Empty = stylesheet default. */
  time_font_weight?: FontWeight;
  date_font_weight?: FontWeight;
  /**
   * Extra space between the time and date lines: px number or CSS length (e.g. `2vh`); negative
   * pulls closer. Empty = none (the lines' own spacing, about 8px).
   */
  date_spacing?: CssSize;
}

const SIZE_FIELDS = ['time_font_size', 'date_font_size'] as const;
const WEIGHT_FIELDS = ['time_font_weight', 'date_font_weight'] as const;

const DEFAULTS: Partial<ClockWidgetConfig> = {
  show_seconds: false,
  show_date: true,
  date_format: 'full',
};

/**
 * Digital clock that follows HA locale and time zone settings. 12/24 hour always follows the View
 * Assist device setting, then the HA profile, then the language; 12 hour time has no AM/PM, as on
 * a bedside or kitchen clock.
 */
class ClockWidget extends VAWidget<ClockWidgetConfig> {
  private _clock = new ClockController(this, () => !!this.config?.show_seconds);

  protected override willUpdate(changedProps: PropertyValues): void {
    // Tick rate depends on show_seconds.
    const old = changedProps.get('config') as ClockWidgetConfig | undefined;
    if (old && old.show_seconds !== this.config.show_seconds) this._clock.restart();
  }

  protected override render() {
    const config = this.config;
    const now = this._clock.now;
    const timeParts = formatTimeParts(now, this.hass, {
      format: 'auto',
      seconds: config.show_seconds,
      language: config.language,
      deviceFormat: this.va?.config?.dashboard?.display_settings?.time_format,
    });

    return html`
      <div
        class="time"
        style=${styleMap({
          fontSize: cssSize(config.time_font_size) ?? null,
          fontWeight: cssFontWeight(config.time_font_weight) ?? null,
        })}
      >
        ${withoutDayPeriod(timeParts)
          .map((part) => part.value)
          .join('')}
      </div>
      ${
        config.show_date
          ? html`<div
              class="date"
              style=${styleMap({
                fontSize: cssSize(config.date_font_size) ?? null,
                fontWeight: cssFontWeight(config.date_font_weight) ?? null,
                marginTop: cssOffset(config.date_spacing) ?? null,
              })}
            >
              ${getDateTimeFormat(
                resolveLanguage(config.language, this.hass?.locale?.language, this.hass?.language),
                { timeZone: resolveTimeZone(this.hass), dateStyle: config.date_format },
              ).format(now)}
            </div>`
          : nothing
      }
    `;
  }

  static override styles = [
    VAWidget.styles,
    css`
      :host {
        text-align: var(--va-clock-text-align, center);
        color: var(--primary-text-color);
      }
      .time {
        font-size: var(--va-clock-time-font-size, clamp(2.5rem, 18cqi, 10rem));
        font-weight: var(--va-clock-time-font-weight, var(--ha-font-weight-light, 300));
        line-height: 1;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .date {
        margin-top: var(--va-clock-date-spacing, 0);
        font-size: var(--va-clock-date-font-size, clamp(1rem, 5cqi, 3rem));
        color: var(--secondary-text-color);
      }
    `,
  ];
}

const selectOptions = (t: Translate, field: string, values: readonly string[]) =>
  values.map((value) => ({ value, label: t(`options.${field}.${value}`) }));

export const clockWidget = defineWidget<ClockWidgetConfig>(
  {
    type: 'clock',
    element: 'va-card-widget-clock',
    icon: mdiClockOutline,
    defaults: DEFAULTS,
    stub: { type: 'clock' },
    // 12/24 hour always follows the device / HA, so an old `time_format` option is dropped; the
    // date spacing goes with the date.
    normalize(config) {
      const next = { ...config };
      delete next.time_format;
      if (next.show_date === false) delete next.date_spacing;
      return next;
    },
    schema: (t, config, common) => [
      {
        name: '',
        type: 'grid',
        schema: [
          { name: 'show_seconds', selector: { boolean: {} } },
          { name: 'show_date', selector: { boolean: {} } },
        ],
      },
      ...(config.show_date
        ? [
            {
              name: 'date_format',
              selector: {
                select: {
                  mode: 'dropdown',
                  options: selectOptions(t, 'date_format', DATE_FORMATS),
                },
              },
            },
          ]
        : []),
      // One row per text element: size and weight side by side.
      {
        name: '',
        type: 'grid',
        schema: [
          { name: 'time_font_size', selector: { text: {} } },
          { name: 'time_font_weight', selector: fontWeightSelector(common) },
        ],
      },
      ...(config.show_date
        ? [
            {
              name: '',
              type: 'grid' as const,
              schema: [
                { name: 'date_font_size', selector: { text: {} } },
                { name: 'date_font_weight', selector: fontWeightSelector(common) },
              ],
            },
            { name: 'date_spacing', selector: { text: {} } },
          ]
        : []),
      { name: 'language', selector: { language: {} } },
    ],
    validate(config) {
      if (config.date_format !== undefined && !DATE_FORMATS.includes(config.date_format)) {
        throw new Error(`clock: date_format must be one of ${DATE_FORMATS.join(', ')}`);
      }
      for (const field of SIZE_FIELDS) {
        const value = config[field];
        if (value !== undefined && value !== '' && !isCssSize(value)) {
          throw new Error(`clock: ${field} must be a number (px) or a size such as 6rem or 20cqi`);
        }
      }
      if (
        config.date_spacing !== undefined &&
        config.date_spacing !== '' &&
        !isCssOffset(config.date_spacing)
      ) {
        throw new Error(
          'clock: date_spacing must be a number (px) or a size such as 2vh or 0.5rem; negative pulls the date closer',
        );
      }
      for (const field of WEIGHT_FIELDS) {
        const value: unknown = config[field];
        if (value !== undefined && value !== '' && !isFontWeight(value)) {
          throw new Error(`clock: ${field} must be one of thin, light, regular, medium, bold, ...`);
        }
      }
    },
    describe: (t, config) =>
      [config.show_date !== false ? t('fields.show_date') : undefined, config.language]
        .filter(Boolean)
        .join(' · ') || t('name'),
  },
  ClockWidget,
);
