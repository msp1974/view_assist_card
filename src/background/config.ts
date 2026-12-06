import type { VAStatus } from '../viewassist/types';
import {
  BACKGROUND_DEFAULTS,
  BACKGROUND_FITS,
  BACKGROUND_SOURCES,
  MAX_DIM,
  type BackgroundConfig,
  type ResolvedBackgroundConfig,
} from './types';

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR.test(value);
}

/** `#rgb` / `#rrggbb` -> [r, g, b] (HA's colour picker value), or undefined. */
export function hexToRgb(hex: unknown): [number, number, number] | undefined {
  if (!isHexColor(hex)) return undefined;
  const digits =
    hex.length === 4
      ? [...hex.slice(1)].map((d) => d + d)
      : [hex.slice(1, 3), hex.slice(3, 5), hex.slice(5, 7)];
  return digits.map((d) => parseInt(d, 16)) as [number, number, number];
}

/** [r, g, b] -> `#rrggbb`. */
export function rgbToHex(rgb: readonly number[]): string {
  return `#${rgb
    .slice(0, 3)
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/** Whether light text reads better than dark on this colour (WCAG relative luminance). */
export function isDarkColor(hex: string): boolean {
  const rgb = hexToRgb(hex);
  if (!rgb) return false;
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  // Contrast with white beats contrast with black below ~0.179.
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.179;
}

/** Expand shorthand strings into a BackgroundConfig. */
export function normalizeBackground(raw: unknown): BackgroundConfig {
  if (raw === undefined || raw === null) return {};
  if (typeof raw === 'string') {
    return BACKGROUND_SOURCES.includes(raw as never)
      ? { source: raw as BackgroundConfig['source'] }
      : isHexColor(raw)
        ? { source: 'color', color: raw }
        : { source: 'image', image: raw };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('background must be an object or a string');
  }
  return raw as BackgroundConfig;
}

/** Validate (throwing for setConfig) and apply defaults. */
export function resolveBackground(raw: unknown): ResolvedBackgroundConfig {
  const config = { ...BACKGROUND_DEFAULTS, ...normalizeBackground(raw) };
  if (!BACKGROUND_SOURCES.includes(config.source)) {
    throw new Error(`background: source must be one of ${BACKGROUND_SOURCES.join(', ')}`);
  }
  if (config.source === 'image' && (typeof config.image !== 'string' || !config.image)) {
    throw new Error('background: image is required when source is image');
  }
  if (config.source === 'color' && !isHexColor(config.color)) {
    throw new Error('background: color must be a hex colour (e.g. "#1e3a5f") when source is color');
  }
  if (!BACKGROUND_FITS.includes(config.fit)) {
    throw new Error(`background: fit must be one of ${BACKGROUND_FITS.join(', ')}`);
  }
  if (typeof config.dim !== 'number' || config.dim < 0 || config.dim > MAX_DIM) {
    throw new Error(`background: dim must be between 0 and ${MAX_DIM}`);
  }
  return config;
}

/** The background colour, for source `color`. */
export function backgroundColor(config: ResolvedBackgroundConfig): string | undefined {
  return config.source === 'color' && isHexColor(config.color) ? config.color : undefined;
}

/** The image URL to show right now, or undefined for the normal theme card background. */
export function backgroundUrl(
  config: ResolvedBackgroundConfig,
  va: VAStatus | undefined,
): string | undefined {
  if (config.source === 'image') return config.image;
  if (config.source === 'view_assist') {
    const url = va?.background;
    return typeof url === 'string' && url ? url : undefined;
  }
  return undefined;
}
