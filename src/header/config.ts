import { getHeaderElement } from './elements';
import {
  HEADER_HEIGHTS,
  HEADER_POSITIONS,
  type HeaderConfig,
  type HeaderElementConfig,
  type HeaderPosition,
  type ResolvedHeaderConfig,
} from './types';

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** Keys of the header before it became a list of elements. */
const LEGACY_KEYS = ['weather', 'clock', 'timers', 'status_icons', 'view_assist_icons'] as const;

/**
 * Older headers had fixed keys (`weather`, `clock`, `timers`, `status_icons`,
 * `view_assist_icons`), each with `show`. They become `elements`, in the order the old header
 * drew them within a zone (weather, clock, timers, status icons, View Assist icons), so the header
 * looks the same. Weather and timers used to show unless turned off; the clock and View Assist
 * icons only when turned on. Hidden items are dropped. Returns the same object when nothing
 * changed.
 */
export function migrateHeader(header: unknown): unknown {
  if (!isObject(header) || header.elements !== undefined) return header;
  const legacy = (key: (typeof LEGACY_KEYS)[number]) =>
    isObject(header[key]) ? header[key] : undefined;
  const elements: Record<string, unknown>[] = [];
  const add = (type: string, options: Record<string, unknown> | undefined, shown: boolean) => {
    if (!shown) return;
    const element: Record<string, unknown> = { type, ...options };
    delete element.show;
    elements.push(element);
  };
  add('weather', legacy('weather'), legacy('weather')?.show !== false);
  add('clock', legacy('clock'), legacy('clock')?.show === true);
  add('timers', legacy('timers'), legacy('timers')?.show !== false);
  if (Array.isArray(header.status_icons)) {
    for (const icon of header.status_icons) {
      if (isObject(icon)) elements.push({ type: 'status_icon', ...icon });
    }
  }
  add('view_assist_icons', legacy('view_assist_icons'), legacy('view_assist_icons')?.show === true);

  const migrated: Record<string, unknown> = { ...header, elements };
  for (const key of LEGACY_KEYS) delete migrated[key];
  return migrated;
}

/** Validate (throwing for setConfig) and apply defaults. Returns undefined when hidden. */
export function resolveHeader(input: unknown): ResolvedHeaderConfig | undefined {
  if (input === undefined || input === null) return undefined;
  if (!isObject(input)) throw new Error('header must be an object');
  const header = migrateHeader(input) as HeaderConfig;
  if (header.height !== undefined && !HEADER_HEIGHTS.includes(header.height)) {
    throw new Error(`header: height must be one of ${HEADER_HEIGHTS.join(', ')}`);
  }
  if (header.overlay !== undefined && typeof header.overlay !== 'boolean') {
    throw new Error('header: overlay must be true or false');
  }
  if (header.elements !== undefined && !Array.isArray(header.elements)) {
    throw new Error('header.elements must be a list');
  }

  const elements = (header.elements ?? []).map((element: unknown, index) => {
    const prefix = `header.elements[${index}]`;
    if (!isObject(element) || typeof element.type !== 'string') {
      throw new Error(`${prefix}: each element needs a type`);
    }
    const definition = getHeaderElement(element.type);
    if (!definition) throw new Error(`${prefix}: unknown element type "${element.type}"`);
    const where = `${prefix} (${element.type})`;
    if (element.position !== undefined && !HEADER_POSITIONS.includes(element.position as never)) {
      throw new Error(`${where}: position must be one of ${HEADER_POSITIONS.join(', ')}`);
    }
    const config = element as unknown as HeaderElementConfig;
    definition.validate?.(config, where);
    return { ...definition.defaults, ...config } as HeaderElementConfig & {
      position: HeaderPosition;
    };
  });

  if (header.show === false) return undefined;
  return { elements, height: header.height ?? 'default', overlay: header.overlay ?? false };
}
