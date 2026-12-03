import { css } from 'lit';

/**
 * A widget's own background ("surface"): the theme's card background, optionally see-through so
 * the View Assist background shows behind it. Shared by the weather and timers widgets, and the
 * transparency maths by embedded cards.
 */

export const MAX_TRANSPARENCY = 100;

/** Up to this transparency a surface counts as solid, so the theme's text colours are used. */
export const SOLID_TRANSPARENCY = 50;

/**
 * `--ha-card-background` for a transparency level, mixed from the theme's card background, which
 * the main card stores as `--va-card-base-background`. (A property can't reference its own
 * inherited value, so the base is captured one level up.) Undefined when solid.
 */
export function cardBackground(transparency: number | undefined): string | undefined {
  if (!transparency) return undefined;
  const opacity = MAX_TRANSPARENCY - Math.min(Math.max(transparency, 0), MAX_TRANSPARENCY);
  return `color-mix(in srgb, var(--va-card-base-background) ${opacity}%, transparent)`;
}

/** The `--surface-background` value for a transparency level (solid theme background at 0). */
export const surfaceBackground = (transparency: number | undefined): string =>
  cardBackground(transparency) ?? 'var(--va-card-base-background)';

export const isSolidSurface = (transparency: number | undefined): boolean =>
  (transparency ?? 0) <= SOLID_TRANSPARENCY;

/** Throws the usual `"<widget>: transparency must be ..."` error for setConfig. */
export function validateTransparency(widget: string, transparency: unknown): void {
  if (
    transparency !== undefined &&
    (typeof transparency !== 'number' || transparency < 0 || transparency > MAX_TRANSPARENCY)
  ) {
    throw new Error(`${widget}: transparency must be a number from 0 to ${MAX_TRANSPARENCY}`);
  }
}

/** Editor slider for a transparency option. */
export const transparencySelector = {
  number: {
    min: 0,
    max: MAX_TRANSPARENCY,
    step: 5,
    mode: 'slider' as const,
    unit_of_measurement: '%',
  },
};

/**
 * `.surface` draws `--surface-background` with the card's corner radius. `.surface.solid`: on a
 * mostly solid theme background the theme's own text colours read best, not the light ones the
 * card switches to over a background image (captured on the card host as `--va-theme-*`).
 */
export const surfaceStyles = css`
  .surface {
    background: var(--surface-background);
    border-radius: var(--ha-card-border-radius, 12px);
  }
  .surface.solid {
    --primary-text-color: var(--va-theme-primary-text-color);
    --secondary-text-color: var(--va-theme-secondary-text-color);
    text-shadow: none;
  }
`;
