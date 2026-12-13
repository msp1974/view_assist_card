import { getStatusValue, type VAStatus } from './types';

/**
 * `{va:<dot.path>}` placeholders in embedded card configs, filled from the View Assist device
 * status (`window.viewassist.config`), e.g. `entity: "{va:config.default.weather_entity}"`.
 *
 * The syntax is chosen not to clash with anything HA or common custom cards interpret: HA's Jinja
 * templates use `{{ }}` / `{% %}` / `{# #}`, button-card `[[[ ]]]`, config-template-card `${ }`.
 * Only this exact pattern is replaced; other braces are left alone.
 */
const PATH = '[A-Za-z0-9_-]+(?:\\.[A-Za-z0-9_-]+)*';
const ANYWHERE = new RegExp(`\\{va:(${PATH})\\}`, 'g');
const WHOLE = new RegExp(`^\\{va:(${PATH})\\}$`);

/** Marks an option to drop: a whole-value placeholder with no value. */
const REMOVE = Symbol('remove');

/** Whether a value is exactly one placeholder (`"{va:path}"`), standing for a whole value. */
export const isVaPlaceholder = (value: unknown): value is string =>
  typeof value === 'string' && WHOLE.test(value);

/** The VA value a whole-value placeholder stands for (undefined when missing or off-device). */
export function resolveVaValue(placeholder: string, status: VAStatus | undefined): unknown {
  const whole = WHOLE.exec(placeholder);
  if (!whole) return undefined;
  const found = getStatusValue(status, whole[1]);
  return found === null ? undefined : found;
}

/** Whether a config contains any placeholder (checked once per config, not per VA update). */
export function hasVaPlaceholders(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('{va:') && new RegExp(ANYWHERE).test(value);
  if (Array.isArray(value)) return value.some(hasVaPlaceholders);
  if (value && typeof value === 'object') return Object.values(value).some(hasVaPlaceholders);
  return false;
}

const asText = (value: unknown): string => {
  if (value === undefined || value === null) return '';
  if (Array.isArray(value)) return value.map(asText).join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

type OnMissing = () => void;

function resolve(value: unknown, status: VAStatus | undefined, missing: OnMissing): unknown {
  if (typeof value === 'string') {
    // The whole value: keep the VA value's type (number, boolean, list), or drop the option when
    // there is none so the card falls back to its default.
    const whole = WHOLE.exec(value);
    if (whole) {
      const found = getStatusValue(status, whole[1]);
      if (found !== undefined && found !== null) return found;
      missing();
      return REMOVE;
    }
    if (!value.includes('{va:')) return value;
    return value.replace(ANYWHERE, (_match, path: string) => {
      const found = getStatusValue(status, path);
      if (found === undefined || found === null) missing();
      return asText(found);
    });
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolve(item, status, missing)).filter((item) => item !== REMOVE);
  }
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const resolved = resolve(item, status, missing);
      if (resolved !== REMOVE) result[key] = resolved;
    }
    return result;
  }
  return value;
}

/**
 * A copy of `config` with every placeholder filled from `status` (undefined off-device: whole
 * values are then dropped and text placeholders become empty). Nested cards are included.
 */
export function resolveVaPlaceholders<T extends object>(
  config: T,
  status: VAStatus | undefined,
): T {
  return resolveVaPlaceholdersDetailed(config, status).config;
}

/** As `resolveVaPlaceholders`, also telling whether every placeholder had a value. */
export function resolveVaPlaceholdersDetailed<T extends object>(
  config: T,
  status: VAStatus | undefined,
): { config: T; complete: boolean } {
  let complete = true;
  const resolved = resolve(config, status, () => (complete = false)) as T;
  return { config: resolved, complete };
}
