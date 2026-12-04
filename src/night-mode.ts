import type { VAStatus } from './viewassist/types';

/**
 * Night mode: while the View Assist device is in its `night` mode (VAMode.NIGHT in VA's
 * const.py), the card turns black and is dimmed and warmed, so it stays readable in a dark room
 * without lighting it up.
 */
export interface NightModeConfig {
  /** Follow the device's night mode. Default true. */
  enabled?: boolean;
  /** How bright the card is at night, in percent (10-80). */
  brightness?: number;
}

export type ResolvedNightModeConfig = Required<NightModeConfig>;

export const MIN_NIGHT_BRIGHTNESS = 10;
export const MAX_NIGHT_BRIGHTNESS = 80;

export const NIGHT_MODE_DEFAULTS: ResolvedNightModeConfig = { enabled: true, brightness: 35 };

/** The View Assist device mode that turns night mode on. */
export const VA_NIGHT_MODE = 'night';

/** Validate (throwing for setConfig) and apply defaults. */
export function resolveNightMode(input: unknown): ResolvedNightModeConfig {
  if (input === undefined || input === null) return { ...NIGHT_MODE_DEFAULTS };
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('night_mode must be an object');
  }
  const config = input as NightModeConfig;
  if (config.enabled !== undefined && typeof config.enabled !== 'boolean') {
    throw new Error('night_mode: enabled must be true or false');
  }
  const brightness: unknown = config.brightness;
  if (
    brightness !== undefined &&
    (typeof brightness !== 'number' ||
      !(brightness >= MIN_NIGHT_BRIGHTNESS && brightness <= MAX_NIGHT_BRIGHTNESS))
  ) {
    throw new Error(
      `night_mode: brightness must be a percentage from ${MIN_NIGHT_BRIGHTNESS} to ${MAX_NIGHT_BRIGHTNESS}`,
    );
  }
  return { ...NIGHT_MODE_DEFAULTS, ...config };
}

export const isNightMode = (config: ResolvedNightModeConfig, status: VAStatus | undefined) =>
  config.enabled && status?.mode === VA_NIGHT_MODE;

/**
 * The card's night filter: dimmed, then warmed (sepia takes out most of the blue light).
 * Brightness is a CSS filter so it covers everything alike: widgets, icons, images and embedded
 * HA cards.
 */
export const nightFilter = (brightness: number) =>
  `brightness(${brightness / 100}) sepia(0.4) saturate(1.2)`;
