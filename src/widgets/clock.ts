import {
  mdiCalendarBlankOutline,
  mdiCalendarMonthOutline,
  mdiCalendarTextOutline,
  mdiCalendarWeekOutline,
  mdiAlphaABoxOutline,
  mdiArrowExpandAll,
  mdiFormatSize,
  mdiClockDigital,
  mdiClockOutline,
  mdiHours12,
  mdiHours24,
  mdiNumeric0BoxOutline,
  mdiTabletDashboard,
} from '@mdi/js';
import { css, html, nothing, type PropertyValues } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';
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
  HORIZONTAL_ALIGNS,
  horizontalAlignField,
  validateHorizontalAlign,
  type HorizontalAlign,
} from '../utils/align';
import { ClockController, withoutDayPeriod } from '../utils/clock';
import {
  formatTimeParts,
  getDateTimeFormat,
  resolveHourCycle,
  resolveLanguage,
  resolveTimeZone,
  TIME_FORMATS,
  withoutHourZero,
  type HourCycle,
  type TimeFormat,
} from '../utils/datetime';
import { formSection, iconChoice } from '../utils/form-sections';
import { VAWidget, defineWidget } from './base-widget';
import type { HomeAssistant } from '../types/ha';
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

/** 12/24 hour: `auto` follows the View Assist device, then the HA profile, then the language. */
const TIME_FORMAT_ICONS: Record<TimeFormat, string> = {
  auto: mdiTabletDashboard,
  '12': mdiHours12,
  '24': mdiHours24,
};

/** How the time is written: leading zero on the hour (`hh`), AM/PM (` a`, 12 hour only). */
export const TIME_STYLES = ['h:mm', 'hh:mm', 'h:mm a', 'hh:mm a'] as const;
export type TimeStyle = (typeof TIME_STYLES)[number];

const TIME_STYLE_ICONS: Record<TimeStyle, string> = {
  'h:mm': mdiClockDigital,
  'hh:mm': mdiNumeric0BoxOutline,
  'h:mm a': mdiAlphaABoxOutline,
  'hh:mm a': mdiAlphaABoxOutline,
};

const hasAmPm = (style: TimeStyle) => style.endsWith(' a');

/** The style used while none is set: as HA writes times (09:05 in 24 hour, 9:05 in 12). */
export function defaultTimeStyle(cycle: HourCycle): TimeStyle {
  return cycle === 'h12' ? 'h:mm' : 'hh:mm';
}

/** The 12/24 hour option as given (YAML may have the number 12 or 24). */
function timeFormatOf(config: Pick<ClockWidgetConfig, 'time_format'>): TimeFormat {
  const value = String(config.time_format ?? 'auto');
  return (TIME_FORMATS as readonly string[]).includes(value) ? (value as TimeFormat) : 'auto';
}

/** A time-style tile's label: 9:05 in the morning written in that style, in the language. */
export function timeStyleExample(style: TimeStyle, locale: string | undefined): string {
  const parts = getDateTimeFormat(locale, {
    timeZone: 'UTC',
    hourCycle: hasAmPm(style) ? 'h12' : 'h23',
    hour: style.startsWith('hh') ? '2-digit' : 'numeric',
    minute: '2-digit',
  }).formatToParts(new Date(Date.UTC(2026, 0, 1, 9, 5)));
  const hour = style.startsWith('hh') ? parts : withoutHourZero(parts);
  return (hasAmPm(style) ? hour : withoutDayPeriod(hour)).map((part) => part.value).join('');
}

export const CLOCK_ALIGNS = HORIZONTAL_ALIGNS;
export type ClockAlign = HorizontalAlign;

/** `date_spacing` slider range: each step adds LINE_HEIGHT_STEP to the time's line height. */
export const DATE_SPACING_MAX = 5;
const LINE_HEIGHT_BASE = 0.6;
const LINE_HEIGHT_STEP = 0.2;

/**
 * `size_mode`: `auto` sizes the time and date to fit the box (the date at `date_ratio` % of the
 * time); `manual` uses the font size and weight options (or the 40vh / 10vh defaults).
 */
export const SIZE_MODES = ['auto', 'manual'] as const;
export type SizeMode = (typeof SIZE_MODES)[number];

const SIZE_MODE_ICONS: Record<SizeMode, string> = {
  auto: mdiArrowExpandAll,
  manual: mdiFormatSize,
};

/** `date_ratio` range (%) and default (the manual defaults' 10vh / 40vh). */
export const DATE_RATIO_MIN = 10;
export const DATE_RATIO_MAX = 100;
export const DATE_RATIO_DEFAULT = 25;

/**
 * The size mode in use: set, or manual for a config from before the option that sets a font size
 * or weight (so it keeps its sizes), else auto.
 */
export function clockSizeMode(config: ClockWidgetConfig): SizeMode {
  if (config.size_mode === 'auto' || config.size_mode === 'manual') return config.size_mode;
  return [...SIZE_FIELDS, ...WEIGHT_FIELDS].some(
    (field) => config[field] !== undefined && config[field] !== '',
  )
    ? 'manual'
    : 'auto';
}

/**
 * About how wide `text` is, in em of its font (Roboto-like proportions; a little generous so
 * it fits). A 1-digit run counts as 2 digits, so the time keeps its size from 9:59 to 10:00.
 */
export function textWidthEm(text: string): number {
  let width = 0;
  for (const run of text.match(/\d+|\D/g) ?? []) {
    if (/^\d/.test(run)) width += Math.max(run.length, 2) * 0.57;
    else if (/[:.,'’;|!il]/.test(run)) width += 0.27;
    else if (/[\s\u00a0\u202f]/.test(run)) width += 0.25;
    else if (/[A-Z]/.test(run)) width += 0.66;
    else if (/[mwMW]/.test(run)) width += 0.82;
    else width += 0.54;
  }
  return width;
}

/** AM/PM is drawn at this share of the time's size, close beside it. */
export const PERIOD_SCALE = 0.6;
/** The gap between the time and AM/PM, in em of the time. */
const PERIOD_GAP_EM = 0.06;

/**
 * The time and its AM/PM (if any) apart: the spaces between them are dropped, since the marker is
 * drawn smaller and close beside the time. `periodFirst` for locales that write it before the time.
 */
export function splitDayPeriod(parts: Intl.DateTimeFormatPart[]): {
  time: string;
  period?: string;
  periodFirst: boolean;
} {
  const index = parts.findIndex((part) => part.type === 'dayPeriod');
  if (index < 0) return { time: parts.map((part) => part.value).join(''), periodFirst: false };
  const time = withoutDayPeriod(parts)
    .map((part) => part.value)
    .join('')
    .trim();
  const periodFirst = parts.slice(0, index).every((part) => part.value.trim() === '');
  return { time, period: parts[index].value.trim(), periodFirst };
}

/** The time's width in em of its font, with any AM/PM at PERIOD_SCALE. */
export function timeWidthEm(time: string, period?: string): number {
  return period === undefined
    ? textWidthEm(time)
    : textWidthEm(time) + textWidthEm(period) * PERIOD_SCALE + PERIOD_GAP_EM;
}

/** Share of the box the auto-sized text may use, each way (the rest is breathing room). */
const AUTO_FILL = 94;

/**
 * Auto mode font sizes (CSS, in container units of the clock's box): the time as large as fits
 * both the width (the wider of the time and the date at its ratio) and the height (the time's
 * line plus the date's), and the date at `ratio` of it.
 */
export function autoFontSizes(
  time: string,
  date: string | undefined,
  ratio: number,
  timeLineHeight_: number,
  period?: string,
): { time: string; date: string } {
  const r = ratio / 100;
  const wide = Math.max(
    timeWidthEm(time, period),
    date === undefined ? 0 : textWidthEm(date) * r,
    0.1,
  );
  // Both lines are their font's height; the spacing margin (lineHeight - 1 em of the time,
  // negative below 1) adds to or overlaps that.
  const tall = date === undefined ? 1 : Math.max(1, timeLineHeight_ + r);
  const size = (scale: number) =>
    `min(${round((AUTO_FILL * scale) / wide)}cqw, ${round((AUTO_FILL * scale) / tall)}cqh)`;
  return { time: size(1), date: size(r) };
}

const round = (value: number) => Math.round(value * 100) / 100;

/** The time's line height for a `date_spacing` value (0 -> 0.6, the default 2 -> 1, 5 -> 1.6). */
export function timeLineHeight(spacing: unknown): number {
  const value =
    typeof spacing === 'number' && Number.isFinite(spacing)
      ? Math.max(0, Math.min(DATE_SPACING_MAX, spacing))
      : 2;
  return Math.round((LINE_HEIGHT_BASE + value * LINE_HEIGHT_STEP) * 100) / 100;
}

/**
 * A date-format tile's label: today's date in that format (the clock's language and HA time
 * zone), so the choice shows what the clock will display. The format's name without `hass`.
 */
export function dateFormatExample(
  format: DateFormat,
  config: Pick<ClockWidgetConfig, 'language'>,
  hass: HomeAssistant | undefined,
  now = new Date(),
): string | undefined {
  if (!hass) return undefined;
  return formatClockDate(
    now,
    format,
    resolveLanguage(config.language, hass.locale?.language, hass.language),
    resolveTimeZone(hass),
  );
}

/**
 * The clock's date, always in the locale's own order and punctuation (Intl): `short` is the
 * abbreviated weekday, month and day ("Sun, Dec 6" in US English, "Sun 6 Dec" in British
 * English), the others are Intl's date styles.
 */
export function formatClockDate(
  now: Date,
  format: DateFormat | undefined,
  locale: string | undefined,
  timeZone: string | undefined,
): string {
  if (format === 'short') {
    return getDateTimeFormat(locale, {
      timeZone,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }).format(now);
  }
  return getDateTimeFormat(locale, { timeZone, dateStyle: format }).format(now);
}

export interface ClockWidgetConfig extends WidgetConfig {
  type: 'clock';
  show_seconds?: boolean;
  show_date?: boolean;
  date_format?: DateFormat;
  /** 12/24 hour; `auto` follows the View Assist device, then the HA profile, then the language. */
  time_format?: TimeFormat;
  /** Leading zero and AM/PM (12 hour only); unset = 09:05 in 24 hour, 9:05 in 12 hour. */
  time_style?: TimeStyle;
  /** Horizontal alignment of the time and date. */
  align?: ClockAlign;
  /** BCP 47 language for formatting; defaults to the user's HA language. */
  language?: string;
  /** `auto` (default) fits the box; `manual` uses the font size and weight options below. */
  size_mode?: SizeMode;
  /** Auto: the date's size as a % of the time's (10-100, default 25). */
  date_ratio?: number;
  /** Manual: number (px) or CSS length, e.g. `6rem`, `20cqi`. Empty = 40vh (date 10vh). */
  time_font_size?: CssSize;
  date_font_size?: CssSize;
  /** Named weight (`light`, `bold`, ...). Empty = stylesheet default. */
  time_font_weight?: FontWeight;
  date_font_weight?: FontWeight;
  /**
   * Space between the time and date, 0-5 (default 2): sets the time's line height to
   * 0.6 + 0.2 x value.
   */
  date_spacing?: number;
}

const SIZE_FIELDS = ['time_font_size', 'date_font_size'] as const;

/** The auto mode's date ratio (%), within range. */
const dateRatio = (config: ClockWidgetConfig): number =>
  typeof config.date_ratio === 'number' && Number.isFinite(config.date_ratio)
    ? Math.min(Math.max(config.date_ratio, DATE_RATIO_MIN), DATE_RATIO_MAX)
    : DATE_RATIO_DEFAULT;
const WEIGHT_FIELDS = ['time_font_weight', 'date_font_weight'] as const;

const DEFAULTS: Partial<ClockWidgetConfig> = {
  show_seconds: false,
  show_date: true,
  date_format: 'full',
  time_format: 'auto',
  align: 'center',
  date_spacing: 2,
  date_ratio: DATE_RATIO_DEFAULT,
};

/**
 * Digital clock that follows HA locale and time zone settings. 12/24 hour is set, or follows the
 * View Assist device setting, then the HA profile, then the language. 12 hour time has no AM/PM
 * unless the time style asks for it, as on a bedside or kitchen clock.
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
    const style = TIME_STYLES.includes(config.time_style as TimeStyle)
      ? (config.time_style as TimeStyle)
      : undefined;
    const timeParts = formatTimeParts(now, this.hass, {
      format: timeFormatOf(config),
      seconds: config.show_seconds,
      language: config.language,
      deviceFormat: this.va?.config?.dashboard?.display_settings?.time_format,
      leadingZero: style ? style.startsWith('hh') : undefined,
    });
    const shownParts = style && hasAmPm(style) ? timeParts : withoutDayPeriod(timeParts);
    const { time, period, periodFirst } = splitDayPeriod(shownParts);

    const date = config.show_date
      ? formatClockDate(
          now,
          config.date_format,
          resolveLanguage(config.language, this.hass?.locale?.language, this.hass?.language),
          resolveTimeZone(this.hass),
        )
      : undefined;
    const align: ClockAlign = CLOCK_ALIGNS.includes(config.align as ClockAlign)
      ? (config.align as ClockAlign)
      : 'center';
    const lineHeight = timeLineHeight(config.date_spacing);
    const manual = clockSizeMode(config) === 'manual';
    const auto = manual
      ? undefined
      : autoFontSizes(time, date, dateRatio(config), lineHeight, period);

    return html`
      <div
        class="clock ${date === undefined ? 'no-date' : ''} ${auto ? 'auto' : ''}"
        style=${styleMap({
          alignItems: FLEX_ALIGN[align],
          textAlign: align,
          '--clock-auto-time-size': auto?.time,
          '--clock-auto-date-size': auto?.date,
        })}
      >
        <div
          class="time"
          style=${styleMap({
            fontSize: manual ? (cssSize(config.time_font_size) ?? null) : null,
            fontWeight: manual ? (cssFontWeight(config.time_font_weight) ?? null) : null,
            // The space to the date as a margin, so the time's own box stays its font's height.
            marginBottom: date === undefined ? null : `${round(lineHeight - 1)}em`,
          })}
        >
          ${
            period === undefined
              ? time
              : periodFirst
                ? html`<span class="period first">${period}</span>${time}`
                : html`${time}<span class="period">${period}</span>`
          }
        </div>
        ${
          date === undefined
            ? nothing
            : html`<div
                class="date"
                style=${styleMap({
                  fontSize: manual ? (cssSize(config.date_font_size) ?? null) : null,
                  fontWeight: manual ? (cssFontWeight(config.date_font_weight) ?? null) : null,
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
       * Auto (size_mode, the default): inline sizes from autoFontSizes() in container units, so
       * the text fits the box. Manual: default sizes are a share of the screen height (time
       * 40vh, date 10vh); set font sizes are used as given. Without a given height (masonry, editor preview) the host takes a
       * ratio, capped at the height available. Both lines are only their font's height (line
       * height 1, no padding); date_spacing sets a margin between them (timeLineHeight() - 1
       * em of the time, negative to overlap the time's empty space under its digits).
       */
      :host {
        container-type: size;
        width: 100%;
        aspect-ratio: var(--va-clock-aspect-ratio, 10 / 3);
        max-height: 100%;
        color: var(--primary-text-color);
      }
      /* Anchored (grid alignment), the lines keep to that edge if they overflow. */
      .clock {
        height: var(--va-item-height, 100%);
        max-height: var(--va-item-max-height, 100%);
        flex: none;
        display: flex;
        flex-direction: column;
        justify-content: var(--va-item-align, center);
        overflow: var(--va-item-overflow, hidden);
      }
      .time {
        font-size: var(--va-clock-time-font-size, 40vh);
        font-weight: var(--va-clock-time-font-weight, var(--ha-font-weight-light, 300));
        line-height: 1;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      /*
       * AM/PM: smaller (PERIOD_SCALE), close beside the time (PERIOD_GAP_EM), its bottom on the
       * time's baseline, so the line stays the time's font height.
       */
      .period {
        font-size: 0.6em;
        margin-inline-start: 0.1em;
        vertical-align: baseline;
      }
      .period.first {
        margin-inline: 0 0.1em;
      }
      .date {
        max-width: 100%;
        font-size: var(--va-clock-date-font-size, 10vh);
        line-height: 1;
        white-space: nowrap;
        color: var(--secondary-text-color);
      }
      /* Auto size mode: fitted to the box (autoFontSizes()). */
      .auto .time {
        font-size: var(--clock-auto-time-size);
      }
      .auto .date {
        font-size: var(--clock-auto-date-size);
      }
    `,
  ];
}

/**
 * The time style tiles for the chosen 12/24 hour: AM/PM ones only where 12 hour time can show
 * (12 hour, or following View Assist, whose device may use it). Unset shows the usual style for
 * the cycle the editor resolves (the device's own setting isn't known here).
 */
function clockTimeStyleField(
  t: (key: string) => string,
  config: ClockWidgetConfig,
  hass: HomeAssistant | undefined,
) {
  const format = timeFormatOf(config);
  const locale = resolveLanguage(config.language, hass?.locale?.language, hass?.language);
  const styles = TIME_STYLES.filter((style) => format !== '24' || !hasAmPm(style));
  return {
    ...iconChoice(
      'time_style',
      styles.map((value) => ({
        value,
        label: hass ? timeStyleExample(value, locale) : t(`options.time_style.${value}`),
        icon: TIME_STYLE_ICONS[value],
      })),
    ),
    default: defaultTimeStyle(resolveHourCycle(format, hass, locale)),
  };
}

export const clockWidget = defineWidget<ClockWidgetConfig>(
  {
    type: 'clock',
    element: 'va-card-widget-clock',
    icon: mdiClockOutline,
    defaults: DEFAULTS,
    stub: { type: 'clock' },
    // AM/PM goes in 24 hour time; the date spacing goes with the date.
    normalize(config) {
      const next = { ...config };
      if (next.time_format !== undefined) next.time_format = timeFormatOf(next);
      if (next.time_format === '24' && next.time_style && hasAmPm(next.time_style)) {
        next.time_style = next.time_style.replace(' a', '') as TimeStyle;
      }
      if (next.show_date === false || typeof next.date_spacing !== 'number') {
        delete next.date_spacing;
      }
      // Auto (implied when no sizes are set) needs no key and drops the manual sizes; manual is
      // kept, so it stays manual with the 40vh / 10vh defaults too.
      if (clockSizeMode(next) === 'auto') {
        delete next.size_mode;
        for (const field of [...SIZE_FIELDS, ...WEIGHT_FIELDS]) delete next[field];
      } else {
        delete next.date_ratio;
      }
      if (next.show_date === false) delete next.date_ratio;
      return next;
    },
    schema: (t, config, common, hass) => [
      formSection('layout', [horizontalAlignField(common)]),
      formSection('style', [
        {
          ...iconChoice(
            'size_mode',
            SIZE_MODES.map((value) => ({
              value,
              label: t(`options.size_mode.${value}`),
              icon: SIZE_MODE_ICONS[value],
            })),
          ),
          default: clockSizeMode(config),
        },
        // Auto: the date's size relative to the time. Manual: one row per text element, size
        // and weight side by side.
        ...(clockSizeMode(config) === 'auto'
          ? config.show_date
            ? [
                {
                  name: 'date_ratio',
                  selector: {
                    number: {
                      min: DATE_RATIO_MIN,
                      max: DATE_RATIO_MAX,
                      step: 5,
                      mode: 'slider' as const,
                      unit_of_measurement: '%',
                    },
                  },
                },
              ]
            : []
          : [
              {
                name: '',
                type: 'grid' as const,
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
                  ]
                : []),
            ]),
        ...(config.show_date
          ? [
              {
                name: 'date_spacing',
                selector: { number: { min: 0, max: DATE_SPACING_MAX, step: 1, mode: 'slider' } },
              },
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
        iconChoice(
          'time_format',
          TIME_FORMATS.map((value) => ({
            value,
            label: t(`options.time_format.${value}`),
            icon: TIME_FORMAT_ICONS[value],
          })),
        ),
        clockTimeStyleField(t, config, hass),
        ...(config.show_date
          ? [
              iconChoice(
                'date_format',
                DATE_FORMATS.map((value) => ({
                  value,
                  label:
                    dateFormatExample(value, config, hass) ?? t(`options.date_format.${value}`),
                  icon: DATE_FORMAT_ICONS[value],
                })),
              ),
            ]
          : []),
      ]),
    ],
    validate(config) {
      validateHorizontalAlign(config.align, 'clock');
      if (
        config.time_format !== undefined &&
        !(TIME_FORMATS as readonly string[]).includes(String(config.time_format))
      ) {
        throw new Error(`clock: time_format must be one of ${TIME_FORMATS.join(', ')}`);
      }
      if (config.time_style !== undefined && !TIME_STYLES.includes(config.time_style)) {
        throw new Error(`clock: time_style must be one of ${TIME_STYLES.join(', ')}`);
      }
      if (config.size_mode !== undefined && !SIZE_MODES.includes(config.size_mode)) {
        throw new Error(`clock: size_mode must be one of ${SIZE_MODES.join(', ')}`);
      }
      const ratio: unknown = config.date_ratio;
      if (
        ratio !== undefined &&
        !(typeof ratio === 'number' && ratio >= DATE_RATIO_MIN && ratio <= DATE_RATIO_MAX)
      ) {
        throw new Error(
          `clock: date_ratio must be a number from ${DATE_RATIO_MIN} to ${DATE_RATIO_MAX}`,
        );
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
      const spacing: unknown = config.date_spacing;
      // An old CSS size string is ignored (and dropped by normalize), not an error.
      if (
        typeof spacing === 'number' &&
        !(Number.isFinite(spacing) && spacing >= 0 && spacing <= DATE_SPACING_MAX)
      ) {
        throw new Error(`clock: date_spacing must be a number from 0 to ${DATE_SPACING_MAX}`);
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
