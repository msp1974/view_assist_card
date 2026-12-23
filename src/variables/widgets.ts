import { hasVarPlaceholders, resolvePlaceholdersDetailed } from '../viewassist/placeholders';
import type { WidgetConfig } from '../widgets/types';

/**
 * Options their widget fills itself: embedded card configs (the card item and the Card Grid wait
 * for a template's first result and update the built card in place) and the HTML widget's
 * `html`, whose values must be escaped as they go into the markup.
 */
const SELF_RESOLVED_KEYS = new Set(['card', 'cards', 'html']);

const optionEntries = (widget: WidgetConfig) =>
  Object.entries(widget).filter(([key]) => !SELF_RESOLVED_KEYS.has(key));

/** Whether a widget's own options use card variables (`{var:...}`). */
export const usesVarOptions = (widget: WidgetConfig): boolean =>
  optionEntries(widget).some(([, value]) => hasVarPlaceholders(value));

/**
 * The widget without the options that use variables, for `setConfig`'s validation: their
 * values are only known at render time (and checked then).
 */
export function withoutVarOptions(widget: WidgetConfig): WidgetConfig {
  const next = { ...widget } as Record<string, unknown>;
  for (const [key, value] of optionEntries(widget)) {
    if (hasVarPlaceholders(value)) delete next[key];
  }
  return next as WidgetConfig;
}

/**
 * A widget's options with `{var:...}` filled in (`{va:...}` is left alone; self-resolved options
 * are left for the widget). An option with no value falls back to the widget's default.
 */
export function resolveWidgetVars(
  widget: WidgetConfig,
  defaults: Partial<WidgetConfig>,
  values: Readonly<Record<string, unknown>>,
): WidgetConfig {
  const options = Object.fromEntries(optionEntries(widget));
  const { config } = resolvePlaceholdersDetailed(options, { vars: values });
  const embedded = Object.fromEntries(
    Object.entries(widget).filter(([key]) => SELF_RESOLVED_KEYS.has(key)),
  );
  return { ...defaults, ...config, ...embedded } as WidgetConfig;
}
