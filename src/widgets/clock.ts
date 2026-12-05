import {
  mdiCalendarBlankOutline,
  mdiCalendarMonthOutline,
  mdiCalendarTextOutline,
  mdiCalendarWeekOutline,
  mdiClockOutline,
  mdiFormatAlignCenter,
  mdiFormatAlignLeft,
  mdiFormatAlignRight,
} from '@mdi/js';
import { css, html, nothing, type PropertyValues } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';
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
import { formSection, iconChoice } from '../utils/form-sections';
import { VAWidget, defineWidget } from './base-widget';
import type { WidgetConfig } from './types';

const DATE_FORMATS = ['short', 'medium', 'long', 'full'] as const;
type DateFormat = (typeof DATE_FORMATS)[number];

/** Icons for the date formats in the editor: fuller dates, fuller calendars. */
const DATE_FORMAT_ICONS: Record<DateFormat, string> = {
  short: mdiCalendarBlankOutline,
  medium: mdiCalendarMonthOutline,
  long: mdiCalendarTextOutline,
  full: mdiCalendarWeekOutline,
};

export const CLOCK_ALIGNS = ['left', 'center', 'right'] as const;
export type ClockAlign = (typeof CLOCK_ALIGNS)[number];

/** Icons for the alignment tiles in the editor. */
const ALIGN_ICONS: Record<ClockAlign, string> = {
  left: mdiFormatAlignLeft,
  center: mdiFormatAlignCenter,
  right: mdiFormatAlignRight,
};

/** Flex alignment for each text alignment (the lines are stacked in a flex column). */
const FLEX_ALIGN: Record<ClockAlign, string> = {
  left: 'flex-start',
  center: 'center',
  right: 'flex-end',
};

/**
 * Average width of a date character in em, for fitting the date to the width. Generous, so
 * proportional text in any language stays inside (it only makes the date a little smaller).
 */
const DATE_CHAR_EM = 0.55;

export interface ClockWidgetConfig extends WidgetConfig {
  type: 'clock';
  show_seconds?: boolean;
  show_date?: boolean;
  date_format?: DateFormat;
  /** Horizontal alignment of the time and date. */
  align?: ClockAlign;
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
  align: 'center',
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

    const date = config.show_date
      ? getDateTimeFormat(
          resolveLanguage(config.language, this.hass?.locale?.language, this.hass?.language),
          { timeZone: resolveTimeZone(this.hass), dateStyle: config.date_format },
        ).format(now)
      : undefined;
    const align: ClockAlign = CLOCK_ALIGNS.includes(config.align as ClockAlign)
      ? (config.align as ClockAlign)
      : 'center';

    return html`
      <div
        class="clock ${date === undefined ? 'no-date' : ''}"
        style=${styleMap({ alignItems: FLEX_ALIGN[align], textAlign: align })}
      >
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
          date === undefined
            ? nothing
            : html`<div
                class="date"
                style=${styleMap({
                  // The widest the date can be and still fit across (see DATE_CHAR_EM).
                  '--va-clock-date-fit': `${(96 / (DATE_CHAR_EM * Math.max(date.length, 1))).toFixed(2)}cqw`,
                  fontSize: cssSize(config.date_font_size) ?? null,
                  fontWeight: cssFontWeight(config.date_font_weight) ?? null,
                  marginTop: cssOffset(config.date_spacing) ?? null,
                })}
              >
                ${date}
              </div>`
        }
      </div>
    `;
  }

  static override styles = [
    VAWidget.styles,
    css`
      /*
       * Sized to its own box (a size container) so it always fits the space it is given: every
       * default size is the smaller of a width share (cqw) and a height share (cqh). Without a
       * given height (masonry, editor preview) it takes a ratio, capped at the height
       * available; the explicit width stops aspect-ratio narrowing it in a box with a height.
       * Height budget: time 60cqh (line-height 1) + date 17cqh x 1.25 = 81cqh, plus date_spacing.
       * Set font sizes are used as given.
       */
      :host {
        container-type: size;
        width: 100%;
        aspect-ratio: var(--va-clock-aspect-ratio, 10 / 3);
        max-height: 100%;
        color: var(--primary-text-color);
      }
      .clock {
        height: 100%;
        display: flex;
        flex-direction: column;
        justify-content: center;
        overflow: hidden;
      }
      .time {
        /* At most 8 characters (h:mm:ss) of tabular digits, ~0.6em each: 18cqw always fits. */
        font-size: var(--va-clock-time-font-size, min(18cqw, 60cqh, 10rem));
        font-weight: var(--va-clock-time-font-weight, var(--ha-font-weight-light, 300));
        line-height: 1;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .no-date .time {
        font-size: var(--va-clock-time-font-size, min(18cqw, 85cqh, 10rem));
      }
      .date {
        max-width: 100%;
        margin-top: var(--va-clock-date-spacing, 0);
        font-size: var(
          --va-clock-date-font-size,
          min(5cqw, var(--va-clock-date-fit, 5cqw), 17cqh, 3rem)
        );
        line-height: 1.25;
        white-space: nowrap;
        color: var(--secondary-text-color);
      }
    `,
  ];
}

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
      formSection('style', [
        iconChoice(
          'align',
          CLOCK_ALIGNS.map((value) => ({
            value,
            label: t(`options.align.${value}`),
            icon: ALIGN_ICONS[value],
          })),
        ),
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
      ]),
      // (`language` is YAML only: the HA language is right almost always.)
      formSection('settings', [
        // Switches, one per line: a one-column grid, whose rows sit closer together than
        // ha-form's top-level fields (which each get a large gap below).
        {
          name: '',
          type: 'grid',
          column_min_width: '100%',
          schema: [
            { name: 'show_seconds', selector: { boolean: {} } },
            { name: 'show_date', selector: { boolean: {} } },
          ],
        },
        ...(config.show_date
          ? [
              iconChoice(
                'date_format',
                DATE_FORMATS.map((value) => ({
                  value,
                  label: t(`options.date_format.${value}`),
                  icon: DATE_FORMAT_ICONS[value],
                })),
              ),
            ]
          : []),
      ]),
    ],
    validate(config) {
      if (config.align !== undefined && !CLOCK_ALIGNS.includes(config.align)) {
        throw new Error(`clock: align must be one of ${CLOCK_ALIGNS.join(', ')}`);
      }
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
