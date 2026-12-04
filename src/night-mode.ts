import type { VAStatus } from './viewassist/types';

/**
 * Night mode: while the View Assist device's `night_mode` status is on, the card turns black and
 * is dimmed and warmed, so it stays readable in a dark room without lighting it up. (VA keeps it
 * separate from `mode`: setting the mode to "night" turns `night_mode` on without changing
 * `mode`, and "normal" turns it off; devices/status.py `_on_set_mode`.)
 */
export interface NightModeConfig {
  /** How bright the card is at night, in percent (0-50; 0 is a black screen). */
  brightness?: number;
}

export type ResolvedNightModeConfig = Required<NightModeConfig>;

export const MIN_NIGHT_BRIGHTNESS = 0;
export const MAX_NIGHT_BRIGHTNESS = 50;

export const NIGHT_MODE_DEFAULTS: ResolvedNightModeConfig = { brightness: 10 };

/** Validate (throwing for setConfig) and apply defaults. */
export function resolveNightMode(input: unknown): ResolvedNightModeConfig {
  if (input === undefined || input === null) return { ...NIGHT_MODE_DEFAULTS };
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('night_mode must be an object');
  }
  const brightness: unknown = (input as NightModeConfig).brightness;
  if (
    brightness !== undefined &&
    (typeof brightness !== 'number' ||
      !(brightness >= MIN_NIGHT_BRIGHTNESS && brightness <= MAX_NIGHT_BRIGHTNESS))
  ) {
    throw new Error(
      `night_mode: brightness must be a percentage from ${MIN_NIGHT_BRIGHTNESS} to ${MAX_NIGHT_BRIGHTNESS}`,
    );
  }
  // Only the brightness: an older `enabled` key is ignored (night mode always follows the device).
  return { brightness: (brightness as number | undefined) ?? NIGHT_MODE_DEFAULTS.brightness };
}

export const isNightMode = (status: VAStatus | undefined) => status?.night_mode === true;

/**
 * The card's night filter: dimmed, then warmed (sepia takes out most of the blue light).
 * Brightness is a CSS filter so it covers everything alike: widgets, icons, images and embedded
 * HA cards.
 */
export const nightFilter = (brightness: number) =>
  `brightness(${brightness / 100}) sepia(0.4) saturate(1.2)`;
