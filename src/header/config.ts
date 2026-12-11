import { stripDefaults } from '../utils/config';
import { getHeaderElement } from './elements';
import {
  HEADER_ELEMENT_TYPES,
  HEADER_HEIGHTS,
  HEADER_POSITIONS,
  type HeaderConfig,
  type HeaderElementConfig,
  type HeaderElementType,
  type HeaderPosition,
  type ResolvedHeaderConfig,
} from './types';

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * Every element, in the fixed `HEADER_ELEMENT_TYPES` order, as written under its key (`type`
 * plus the options set there; no defaults applied). What the editor lists and edits.
 */
export function headerElements(header: HeaderConfig | undefined): HeaderElementConfig[] {
  return HEADER_ELEMENT_TYPES.map((type) => {
    const options = (header as Record<string, unknown> | undefined)?.[type];
    return { ...(isObject(options) ? options : {}), type } as HeaderElementConfig;
  });
}

/**
 * The header with one element's options stored under its key: normalised, without defaults or
 * `type`, and the key left out when nothing differs from the defaults.
 */
export function setHeaderElement(header: HeaderConfig, element: HeaderElementConfig): HeaderConfig {
  const definition = getHeaderElement(element.type);
  if (!definition) return header;
  const next = { ...header } as Record<string, unknown>;
  const options = stripDefaults(
    definition.normalize ? definition.normalize(element) : element,
    definition.defaults,
  ) as unknown as Record<string, unknown>;
  delete options.type;
  if (Object.keys(options).length) next[element.type] = options;
  else delete next[element.type];
  return next as HeaderConfig;
}

/** Element types of older headers: renamed, or removed (their entries dropped). */
const RENAMED_TYPES: Readonly<Record<string, HeaderElementType>> = {
  view_assist_icons: 'status_icons',
};
const REMOVED_TYPES: ReadonlySet<string> = new Set(['status_icon']);

/** In an `elements` list, these were on when not listed; the others off. */
const ON_WHEN_UNLISTED: ReadonlySet<string> = new Set(['clock', 'status_icons', 'menu']);

/**
 * Turns older headers into the current shape, a key per element type:
 * - an `elements` list: the first entry of each type moves to its key (with `show`: an unlisted
 *   clock, status icons or menu was on, the weather and timers off); repeats and removed types
 *   are dropped;
 * - a `view_assist_icons` key (from before the list, off unless `show: true`) becomes
 *   `status_icons`;
 * - a `status_icons` list (the removed custom status icons) is dropped.
 * Moved options are stored as `setHeaderElement()` does (defaults left out). Returns the same
 * object when nothing changed.
 */
export function migrateHeader(header: unknown): unknown {
  if (!isObject(header)) return header;
  const next: Record<string, unknown> = { ...header };
  let changed = false;

  if (Array.isArray(header.elements)) {
    const listed = new Map<string, Record<string, unknown>>();
    for (const entry of header.elements) {
      if (!isObject(entry) || typeof entry.type !== 'string') continue;
      const type = RENAMED_TYPES[entry.type] ?? entry.type;
      if (!REMOVED_TYPES.has(type) && !listed.has(type)) listed.set(type, { ...entry, type });
    }
    for (const type of HEADER_ELEMENT_TYPES) {
      const entry = listed.get(type);
      next[type] = entry
        ? { ...entry, show: entry.show !== false }
        : { show: ON_WHEN_UNLISTED.has(type) };
    }
  }
  if ('elements' in header) {
    delete next.elements;
    changed = true;
  }
  if (isObject(header.view_assist_icons)) {
    const legacy = header.view_assist_icons;
    next.status_icons = { ...legacy, show: legacy.show === true };
  }
  if ('view_assist_icons' in header) {
    delete next.view_assist_icons;
    changed = true;
  }
  if (Array.isArray(header.status_icons)) {
    if (!isObject(next.status_icons)) delete next.status_icons;
    changed = true;
  }
  if (!changed) return header;

  let result = next as HeaderConfig;
  for (const type of HEADER_ELEMENT_TYPES) {
    if (isObject(next[type])) {
      result = setHeaderElement(result, { ...next[type], type } as HeaderElementConfig);
    }
  }
  return result;
}

/** Validate (throwing for setConfig) and apply defaults. Returns undefined when hidden. */
export function resolveHeader(input: unknown): ResolvedHeaderConfig | undefined {
  if (input === undefined || input === null) return undefined;
  if (!isObject(input)) throw new Error('header must be an object');
  // An older `elements` list, checked as written, since migrating drops what it doesn't know.
  if (input.elements !== undefined) {
    if (!Array.isArray(input.elements)) throw new Error('header.elements must be a list');
    input.elements.forEach((element: unknown, index) => {
      const prefix = `header.elements[${index}]`;
      if (!isObject(element) || typeof element.type !== 'string') {
        throw new Error(`${prefix}: each element needs a type`);
      }
      const type = element.type;
      if (!getHeaderElement(RENAMED_TYPES[type] ?? type) && !REMOVED_TYPES.has(type)) {
        throw new Error(`${prefix}: unknown element type "${type}"`);
      }
    });
  }
  const header = migrateHeader(input) as HeaderConfig & Record<string, unknown>;
  if (header.height !== undefined && !HEADER_HEIGHTS.includes(header.height)) {
    throw new Error(`header: height must be one of ${HEADER_HEIGHTS.join(', ')}`);
  }
  if (header.overlay !== undefined && typeof header.overlay !== 'boolean') {
    throw new Error('header: overlay must be true or false');
  }

  const elements = HEADER_ELEMENT_TYPES.map((type) => {
    const definition = getHeaderElement(type)!;
    const where = `header.${type}`;
    const options: unknown = header[type];
    if (options !== undefined && options !== null && !isObject(options)) {
      throw new Error(`${where} must be a set of options`);
    }
    const element = { ...options, type } as HeaderElementConfig;
    if (element.position !== undefined && !HEADER_POSITIONS.includes(element.position)) {
      throw new Error(`${where}: position must be one of ${HEADER_POSITIONS.join(', ')}`);
    }
    if (element.show !== undefined && typeof element.show !== 'boolean') {
      throw new Error(`${where}: show must be true or false`);
    }
    definition.validate?.(element, where);
    return { ...definition.defaults, ...element } as HeaderElementConfig & {
      position: HeaderPosition;
    };
  });

  if (header.show === false) return undefined;
  return {
    elements: elements.filter((element) => element.show !== false),
    height: header.height ?? 'default',
    overlay: header.overlay ?? false,
  };
}
