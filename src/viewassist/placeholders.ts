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
/** `{va:path}` or a card variable, `{var:name}` (`{var:name.key}` into an object value). */
const ANY_KIND = new RegExp(`\\{(va|var):(${PATH})\\}`, 'g');
const WHOLE_ANY_KIND = new RegExp(`^\\{(va|var):(${PATH})\\}$`);
const VAR_ANYWHERE = new RegExp(`\\{var:(${PATH})\\}`);

/**
 * Where placeholder values come from. A kind whose key is absent is left as written (`vars`
 * unset leaves `{var:...}`; no `va` key leaves `{va:...}`, while `va: undefined` is off-device).
 */
export interface PlaceholderSources {
  va?: VAStatus;
  vars?: Readonly<Record<string, unknown>>;
}

/** Whether a value is exactly one `{va:...}` or `{var:...}` placeholder. */
export const isWholePlaceholder = (value: unknown): value is string =>
  typeof value === 'string' && WHOLE_ANY_KIND.test(value);

/** The value a whole `{va:...}` / `{var:...}` placeholder stands for (undefined: none). */
export function resolveWholePlaceholder(placeholder: string, sources: PlaceholderSources): unknown {
  const whole = WHOLE_ANY_KIND.exec(placeholder);
  if (!whole) return undefined;
  const found = lookup(whole[1]!, whole[2]!, sources);
  return found === null ? undefined : found;
}

const lookup = (kind: string, path: string, sources: PlaceholderSources): unknown =>
  kind === 'va'
    ? getStatusValue(sources.va, path)
    : getStatusValue(sources.vars as VAStatus | undefined, path);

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

/** Whether a config uses a card variable (`{var:name}`). */
export function hasVarPlaceholders(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('{var:') && VAR_ANYWHERE.test(value);
  if (Array.isArray(value)) return value.some(hasVarPlaceholders);
  if (value && typeof value === 'object') return Object.values(value).some(hasVarPlaceholders);
  return false;
}

/** Whether a config contains any placeholder (checked once per config, not per VA update). */
export function hasVaPlaceholders(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('{va:') && new RegExp(ANYWHERE).test(value);
  if (Array.isArray(value)) return value.some(hasVaPlaceholders);
  if (value && typeof value === 'object') return Object.values(value).some(hasVaPlaceholders);
  return false;
}

export const asText = (value: unknown): string => {
  if (value === undefined || value === null) return '';
  if (Array.isArray(value)) return value.map(asText).join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

/**
 * Every `{va:...}` / `{var:...}` in a text replaced by its value as text passed through `format`
 * (e.g. HTML escaping), a missing value as ''. Kinds absent from `sources` are left as written.
 */
export function fillTextPlaceholders(
  text: string,
  sources: PlaceholderSources,
  format: (value: string) => string = (value) => value,
): string {
  if (!text.includes('{va')) return text;
  return text.replace(ANY_KIND, (match, kind: string, path: string) => {
    if (kind === 'var' ? !sources.vars : !('va' in sources)) return match;
    return format(asText(lookup(kind, path, sources)));
  });
}

type OnMissing = () => void;

function resolve(value: unknown, sources: PlaceholderSources, missing: OnMissing): unknown {
  if (typeof value === 'string') {
    if (!value.includes('{va')) return value;
    const skip = (kind: string) => (kind === 'var' ? !sources.vars : !('va' in sources));
    // The whole value: keep the value's type (number, boolean, list), or drop the option when
    // there is none so the card falls back to its default.
    const whole = WHOLE_ANY_KIND.exec(value);
    if (whole) {
      if (skip(whole[1]!)) return value;
      const found = lookup(whole[1]!, whole[2]!, sources);
      if (found !== undefined && found !== null) return found;
      missing();
      return REMOVE;
    }
    return value.replace(ANY_KIND, (match, kind: string, path: string) => {
      if (skip(kind)) return match;
      const found = lookup(kind, path, sources);
      if (found === undefined || found === null) missing();
      return asText(found);
    });
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolve(item, sources, missing)).filter((item) => item !== REMOVE);
  }
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const resolved = resolve(item, sources, missing);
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
  return resolvePlaceholdersDetailed(config, { va: status });
}

/** `{va:...}` and `{var:...}` placeholders filled from `sources`, and whether all had a value. */
export function resolvePlaceholdersDetailed<T>(
  config: T,
  sources: PlaceholderSources,
): { config: T; complete: boolean } {
  let complete = true;
  const resolved = resolve(config, sources, () => (complete = false)) as T;
  return { config: resolved, complete };
}
