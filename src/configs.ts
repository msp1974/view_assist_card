import type { DisplayConfig, NamedDisplayConfig, ViewAssistCardConfig } from './types/config';

/**
 * Alternate display configurations (experimental). The card's top-level display keys are the first
 * configuration, `default`; `alternates` lists further named ones with the same keys plus
 * `devices`, the View Assist device names (`config.core.name`) that show it. A device draws the
 * first alternate listing its name, else the default.
 */
export const DEFAULT_CONFIG_NAME = 'default';

export const DISPLAY_KEYS = ['background', 'night_mode', 'header', 'layout', 'widgets'] as const;

const namedConfigs = (config: ViewAssistCardConfig | undefined): NamedDisplayConfig[] =>
  Array.isArray(config?.alternates) ? config.alternates : [];

/** Every configuration name, the default first. */
export function configNames(config: ViewAssistCardConfig | undefined): string[] {
  return [DEFAULT_CONFIG_NAME, ...namedConfigs(config).map((c) => c.name)];
}

/** The configuration a View Assist device draws: the first alternate listing it, else default. */
export function selectConfigName(
  alternates: readonly Pick<NamedDisplayConfig, 'name' | 'devices'>[],
  deviceName: unknown,
): string {
  if (typeof deviceName !== 'string' || !deviceName) return DEFAULT_CONFIG_NAME;
  const match = alternates.find((c) => Array.isArray(c.devices) && c.devices.includes(deviceName));
  return match?.name ?? DEFAULT_CONFIG_NAME;
}

/** The display keys of one configuration (the top level for the default). */
export function getDisplayConfig(config: ViewAssistCardConfig, name: string): DisplayConfig {
  const source =
    name === DEFAULT_CONFIG_NAME ? config : namedConfigs(config).find((c) => c.name === name);
  const display: DisplayConfig = {};
  if (!source) return display;
  for (const key of DISPLAY_KEYS) {
    if (source[key] !== undefined) (display as Record<string, unknown>)[key] = source[key];
  }
  return display;
}

/** A new card config with one configuration's display keys replaced (unset keys dropped). */
export function setDisplayConfig(
  config: ViewAssistCardConfig,
  name: string,
  display: DisplayConfig,
): ViewAssistCardConfig {
  const replace = <T extends object>(target: T): T => {
    const next = { ...target } as Record<string, unknown>;
    for (const key of DISPLAY_KEYS) {
      const value = display[key];
      if (value === undefined) delete next[key];
      else next[key] = value;
    }
    return next as T;
  };
  if (name === DEFAULT_CONFIG_NAME) return replace(config);
  return {
    ...config,
    alternates: namedConfigs(config).map((c) => (c.name === name ? replace(c) : c)),
  };
}

/** Key order of saved configurations (HA writes the YAML in key order). */
const DISPLAY_KEY_ORDER = ['header', 'background', 'night_mode', 'layout', 'widgets'];
// The configuration's version right after the type; card-wide variables next, as the
// configurations below use them.
const CARD_KEY_ORDER = ['type', 'version', 'variables', ...DISPLAY_KEY_ORDER, 'alternates'];
const ALTERNATE_KEY_ORDER = ['name', 'devices', ...DISPLAY_KEY_ORDER];

function orderKeys<T extends object>(source: T, order: readonly string[]): T {
  const ordered: Record<string, unknown> = {};
  for (const key of order) {
    if (key in source) ordered[key] = (source as Record<string, unknown>)[key];
  }
  // Anything else (e.g. HA's own keys such as grid_options) follows in its existing order.
  for (const [key, value] of Object.entries(source)) {
    if (!(key in ordered)) ordered[key] = value;
  }
  return ordered as T;
}

/**
 * A widget's (or card item's) keys: `type` first, the rest alphabetical. Only its own keys: an
 * embedded card's `card` config (HA's) and nested options keep their order.
 */
export function orderWidget<T extends object>(widget: T): T {
  const keys = Object.keys(widget)
    .filter((key) => key !== 'type')
    .sort();
  return orderKeys(widget, ['type', ...keys]);
}

const orderWidgets = (widgets: unknown): unknown =>
  Array.isArray(widgets)
    ? widgets.map((widget: unknown) =>
        widget && typeof widget === 'object' && !Array.isArray(widget)
          ? orderWidget(widget)
          : widget,
      )
    : widgets;

/**
 * The config with its keys in a readable order: type, header, background, night mode, layout,
 * widgets (each `orderWidget()`), then the alternates (each name, devices, then the same order).
 */
export function orderConfig(config: ViewAssistCardConfig): ViewAssistCardConfig {
  const ordered = orderKeys(config, CARD_KEY_ORDER);
  if ('widgets' in ordered)
    ordered.widgets = orderWidgets(ordered.widgets) as typeof ordered.widgets;
  if (Array.isArray(ordered.alternates)) {
    ordered.alternates = ordered.alternates.map((alternate) => {
      if (!alternate || typeof alternate !== 'object') return alternate;
      const next = orderKeys(alternate, ALTERNATE_KEY_ORDER);
      if ('widgets' in next) next.widgets = orderWidgets(next.widgets) as typeof next.widgets;
      return next;
    });
  }
  return ordered;
}

/** Why a configuration name can't be used, or undefined when it can. */
export function configNameError(
  name: unknown,
  others: readonly string[],
): 'empty' | 'reserved' | 'duplicate' | undefined {
  if (typeof name !== 'string' || !name.trim()) return 'empty';
  if (name === DEFAULT_CONFIG_NAME) return 'reserved';
  if (others.includes(name)) return 'duplicate';
  return undefined;
}

/** Throws (for setConfig) unless `version` is text or a number. */
export function validateVersion(version: unknown): void {
  if (
    version !== undefined &&
    typeof version !== 'string' &&
    !(typeof version === 'number' && Number.isFinite(version))
  ) {
    throw new Error('version must be text or a number, e.g. 1.2.0');
  }
}

/**
 * Throws (for setConfig) unless `alternates` is a list of objects with valid, unique names and
 * `devices` (if any) a list of names.
 */
export function validateConfigs(alternates: unknown): void {
  if (alternates === undefined) return;
  if (!Array.isArray(alternates)) throw new Error('alternates must be a list');
  const seen: string[] = [];
  alternates.forEach((entry: unknown, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`alternates: entry ${index + 1} must be an object`);
    }
    const name = (entry as { name?: unknown }).name;
    const error = configNameError(name, seen);
    if (error === 'empty') throw new Error(`alternates: entry ${index + 1} must have a name`);
    if (error === 'reserved') {
      throw new Error(`alternates: "${DEFAULT_CONFIG_NAME}" is the top-level configuration`);
    }
    if (error === 'duplicate')
      throw new Error(`alternates: the name "${String(name)}" is used twice`);
    const devices: unknown = (entry as { devices?: unknown }).devices;
    if (
      devices !== undefined &&
      (!Array.isArray(devices) || devices.some((device) => typeof device !== 'string'))
    ) {
      throw new Error(`alternates "${String(name)}": devices must be a list of device names`);
    }
    seen.push(name as string);
  });
}

/** A free name for a new alternate: Alt1, Alt2, ... */
export function newConfigName(names: readonly string[]): string {
  let index = 1;
  while (names.includes(`Alt${index}`)) index++;
  return `Alt${index}`;
}

/*
 * The configuration open in the card editor, so the preview shows the one being edited. The
 * editor and the preview card are separate elements (HA builds the preview from the saved
 * config), so they share it here; it is cleared when the editor closes.
 */
type PreviewListener = (name: string | undefined) => void;
const previewListeners = new Set<PreviewListener>();
let previewName: string | undefined;

export function getPreviewConfigName(): string | undefined {
  return previewName;
}

export function setPreviewConfigName(name: string | undefined): void {
  if (name === previewName) return;
  previewName = name;
  previewListeners.forEach((listener) => listener(name));
}

export function subscribePreviewConfigName(listener: PreviewListener): () => void {
  previewListeners.add(listener);
  return () => previewListeners.delete(listener);
}
