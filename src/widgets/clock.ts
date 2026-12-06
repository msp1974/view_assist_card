import {
  mdiCalendarBlankOutline,
  mdiCalendarMonthOutline,
  mdiCalendarTextOutline,
  mdiCalendarWeekOutline,
  mdiAlphaABoxOutline,
  mdiClockDigital,
  mdiClockOutline,
  mdiFormatAlignCenter,
  mdiFormatAlignLeft,
  mdiFormatAlignRight,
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

/** `date_spacing` slider range: each step adds LINE_HEIGHT_STEP to the time's line height. */
export const DATE_SPACING_MAX = 5;
const LINE_HEIGHT_BASE = 0.6;
const LINE_HEIGHT_STEP = 0.2;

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
 * The clock's date. `short` is strftime `%a, %b %-d` ("Sun, Dec 6"): the names in the language,
 * in that fixed order; the others are Intl's date styles.
 */
export function formatClockDate(
  now: Date,
  format: DateFormat | undefined,
  locale: string | undefined,
  timeZone: string | undefined,
): string {
  if (format === 'short') {
    const parts = getDateTimeFormat(locale, {
      timeZone,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }).formatToParts(now);
    const part = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((p) => p.type === type)?.value ?? '';
    return `${part('weekday')}, ${part('month')} ${part('day')}`;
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
  /** Number (px) or CSS length, e.g. `6rem`, `20cqi`. Empty = scale with the card. */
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
const WEIGHT_FIELDS = ['time_font_weight', 'date_font_weight'] as const;

const DEFAULTS: Partial<ClockWidgetConfig> = {
  show_seconds: false,
  show_date: true,
  date_format: 'full',
  time_format: 'auto',
  align: 'center',
  date_spacing: 2,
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
            lineHeight: date === undefined ? null : String(timeLineHeight(config.date_spacing)),
          })}
        >
          ${shownParts.map((part) => part.value).join('')}
        </div>
        ${
          date === undefined
            ? nothing
            : html`<div
                class="date"
                style=${styleMap({
                  fontSize: cssSize(config.date_font_size) ?? null,
                  fontWeight: cssFontWeight(config.date_font_weight) ?? null,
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
       * Default sizes are a share of the screen height (time 40vh, date 10vh); set font sizes
       * are used as given. Without a given height (masonry, editor preview) the host takes a
       * ratio, capped at the height available. The time's line height (date_spacing) sets the
       * space between the time and the date.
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
        font-size: var(--va-clock-time-font-size, 40vh);
        font-weight: var(--va-clock-time-font-weight, var(--ha-font-weight-light, 300));
        line-height: 1;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .date {
        max-width: 100%;
        font-size: var(--va-clock-date-font-size, 10vh);
        line-height: 1.25;
        white-space: nowrap;
        color: var(--secondary-text-color);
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
      return next;
    },
    schema: (t, config, common, hass) => [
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
      if (config.align !== undefined && !CLOCK_ALIGNS.includes(config.align)) {
        throw new Error(`clock: align must be one of ${CLOCK_ALIGNS.join(', ')}`);
      }
      if (
        config.time_format !== undefined &&
        !(TIME_FORMATS as readonly string[]).includes(String(config.time_format))
      ) {
        throw new Error(`clock: time_format must be one of ${TIME_FORMATS.join(', ')}`);
      }
      if (config.time_style !== undefined && !TIME_STYLES.includes(config.time_style)) {
        throw new Error(`clock: time_style must be one of ${TIME_STYLES.join(', ')}`);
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
