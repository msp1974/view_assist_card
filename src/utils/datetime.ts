import type { HomeAssistant } from '../types/ha';

export type HourCycle = 'h12' | 'h23';

/** `auto` follows the user's HA profile setting, like core HA cards do. */
export type TimeFormat = 'auto' | '12' | '24';

export const TIME_FORMATS: readonly TimeFormat[] = ['auto', '12', '24'];

/** Return a valid BCP 47 tag, or `undefined` (= browser default) if Intl rejects it. */
export function resolveLanguage(...candidates: (string | undefined)[]): string | undefined {
  for (const lang of candidates) {
    if (!lang) continue;
    try {
      if (Intl.DateTimeFormat.supportedLocalesOf(lang).length) return lang;
    } catch {
      // RangeError: invalid language tag - try the next candidate.
    }
  }
  return undefined;
}

export function localeUses12h(language: string | undefined): boolean {
  const { hourCycle } = new Intl.DateTimeFormat(language, { hour: 'numeric' }).resolvedOptions();
  return hourCycle === 'h11' || hourCycle === 'h12';
}

/**
 * Resolve the hour cycle. Explicit `12`/`24` wins. `auto` uses the View Assist device setting
 * (`hour_12` | `hour_24`) when present, then mirrors HA's own `useAmPm()` using the profile
 * `time_format` (`language` | `system` | `12` | `24`).
 */
export function resolveHourCycle(
  format: TimeFormat | undefined,
  hass: HomeAssistant | undefined,
  language: string | undefined,
  deviceFormat?: string | null,
): HourCycle {
  if (format === '12') return 'h12';
  if (format === '24') return 'h23';
  if (deviceFormat === 'hour_12') return 'h12';
  if (deviceFormat === 'hour_24') return 'h23';
  switch (hass?.locale?.time_format) {
    case '12':
      return 'h12';
    case '24':
      return 'h23';
    case 'system':
      return localeUses12h(undefined) ? 'h12' : 'h23';
    default:
      return localeUses12h(language) ? 'h12' : 'h23';
  }
}

/** HA lets users show times in the server's time zone instead of the browser's. */
export function resolveTimeZone(hass: HomeAssistant | undefined): string | undefined {
  return hass?.locale?.time_zone === 'server' ? hass.config?.time_zone : undefined;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Intl formatters are expensive to build - shared cache keyed by locale + options. */
export function getDateTimeFormat(
  locale: string | undefined,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = `${locale ?? ''}|${JSON.stringify(options)}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options);
    formatters.set(key, formatter);
  }
  return formatter;
}

export interface TimeOptions {
  format?: TimeFormat;
  seconds?: boolean;
  /** Explicit language; otherwise the HA language. */
  language?: string;
  /** View Assist device time format (`hour_12` | `hour_24`). */
  deviceFormat?: string | null;
  /** Hours with a leading zero (09:05). Unset: the usual for the cycle (24 hour yes, 12 no). */
  leadingZero?: boolean;
}

/** Locale-aware time of day as Intl parts (so the day period can be styled separately). */
export function formatTimeParts(
  date: Date,
  hass: HomeAssistant | undefined,
  options: TimeOptions = {},
): Intl.DateTimeFormatPart[] {
  const locale = resolveLanguage(options.language, hass?.locale?.language, hass?.language);
  const hourCycle = resolveHourCycle(options.format, hass, locale, options.deviceFormat);
  const leadingZero = options.leadingZero ?? hourCycle !== 'h12';
  const parts = getDateTimeFormat(locale, {
    timeZone: resolveTimeZone(hass),
    hourCycle,
    hour: leadingZero ? '2-digit' : 'numeric',
    minute: '2-digit',
    second: options.seconds ? '2-digit' : undefined,
  }).formatToParts(date);
  return leadingZero ? parts : withoutHourZero(parts);
}

/**
 * Drop a leading zero from the hour. Some locales (e.g. English in 24 hour time) pad the hour
 * even when asked for `numeric`.
 */
export function withoutHourZero(parts: Intl.DateTimeFormatPart[]): Intl.DateTimeFormatPart[] {
  return parts.map((part) =>
    part.type === 'hour' && /^0\d$/.test(part.value)
      ? { ...part, value: part.value.slice(1) }
      : part,
  );
}

/** Calendar-day key in a time zone (`en-CA` formats as YYYY-MM-DD). */
export function dayKey(date: Date, timeZone?: string): string {
  return getDateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}
