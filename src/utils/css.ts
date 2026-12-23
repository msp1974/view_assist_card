/** Units accepted for size options. `cqi` = % of the card's width, so text scales with the card. */
const SIZE_UNITS = ['px', 'rem', 'em', '%', 'vw', 'vh', 'vmin', 'vmax', 'cqi', 'cqw', 'cqh'];

const SIZE_PATTERN = new RegExp(`^\\d+(\\.\\d+)?(${SIZE_UNITS.join('|')})?$`);

/** A size option: a number (px) or a CSS length string such as `6rem` or `20cqi`. */
export type CssSize = number | string;

export function isCssSize(value: unknown): value is CssSize {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0;
  return typeof value === 'string' && SIZE_PATTERN.test(value.trim());
}

/** Normalise a size option to a CSS value; unitless numbers/strings are px. */
export function cssSize(value: CssSize | undefined | null): string | undefined {
  if (value === undefined || value === null || value === '' || !isCssSize(value)) return undefined;
  const text = String(value).trim();
  return /\d$/.test(text) ? `${text}px` : text;
}

/**
 * Any CSS colour: a name (`crimson`), hex, `rgb()` / `hsl()` / ..., or `var(--primary-color)`.
 * Checked with the browser's own parser; where there is none, any non-empty text passes.
 */
export function isCssColor(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim()) return false;
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return true;
  return CSS.supports('color', value.trim());
}

export const CSS_SIZE_UNITS: readonly string[] = SIZE_UNITS;

/** Named font weights (readable in YAML) and their CSS values. */
export const FONT_WEIGHTS = {
  thin: 100,
  extra_light: 200,
  light: 300,
  regular: 400,
  medium: 500,
  semi_bold: 600,
  bold: 700,
  extra_bold: 800,
  black: 900,
} as const;

export type FontWeight = keyof typeof FONT_WEIGHTS;

export const isFontWeight = (value: unknown): value is FontWeight =>
  typeof value === 'string' && Object.hasOwn(FONT_WEIGHTS, value);

/** CSS value for a named weight, or undefined (= keep the stylesheet default). */
export function cssFontWeight(value: FontWeight | undefined | null): string | undefined {
  return value && isFontWeight(value) ? String(FONT_WEIGHTS[value]) : undefined;
}

/**
 * ha-form select selector for a font weight. `common` is the translator for the `common.*` keys,
 * so every widget shares the same labels.
 */
export function fontWeightSelector(common: (key: string) => string) {
  return {
    select: {
      mode: 'dropdown',
      options: (Object.keys(FONT_WEIGHTS) as FontWeight[]).map((value) => ({
        value,
        label: `${common(`font_weights.${value}`)} (${FONT_WEIGHTS[value]})`,
      })),
    },
  };
}
