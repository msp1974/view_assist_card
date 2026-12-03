import { getStatusValue, type VAStatus } from '../viewassist/types';
import type { HeaderStatusIconConfig } from './types';

const asList = <T>(value: T | T[] | undefined): T[] | undefined =>
  value === undefined ? undefined : Array.isArray(value) ? value : [value];

/** YAML may give `true` or `"true"`, VA may send either - compare as strings. */
const matches = (value: unknown, candidates: readonly unknown[]): boolean => {
  const values = Array.isArray(value) ? value : [value];
  return values.some((v) => candidates.some((c) => String(v) === String(c)));
};

/** Whether a status icon should currently show, per HA conditional-card semantics. */
export function isStatusIconVisible(
  icon: Pick<HeaderStatusIconConfig, 'attribute' | 'state' | 'state_not'>,
  status: VAStatus | undefined,
): boolean {
  if (!status) return false;
  const value = getStatusValue(status, icon.attribute);
  const state = asList(icon.state);
  const stateNot = asList(icon.state_not);

  if (state === undefined && stateNot === undefined) {
    return Array.isArray(value) ? value.length > 0 : !!value && value !== 'false';
  }
  if (state !== undefined && !matches(value, state)) return false;
  if (stateNot !== undefined && matches(value, stateNot)) return false;
  return true;
}

/** HA UI colour names (as produced by the `ui_color` selector) map to theme variables. */
const UI_COLORS = new Set([
  'primary',
  'accent',
  'red',
  'pink',
  'purple',
  'deep-purple',
  'indigo',
  'blue',
  'light-blue',
  'cyan',
  'teal',
  'green',
  'light-green',
  'lime',
  'yellow',
  'amber',
  'orange',
  'deep-orange',
  'brown',
  'light-grey',
  'grey',
  'dark-grey',
  'blue-grey',
  'black',
  'white',
  'disabled',
]);

export function computeCssColor(color: string | undefined): string | undefined {
  if (!color) return undefined;
  return UI_COLORS.has(color) ? `var(--${color}-color)` : color;
}
