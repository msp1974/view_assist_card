/**
 * Card variables (`variables:` in each display configuration): named values that embedded cards
 * use as `{var:name}`, as they use `{va:path}`. A value is plain (a string, number or boolean,
 * where `{va:path}` placeholders are filled) or a Home Assistant template (`{{ }}` / `{% %}`),
 * rendered by HA and kept live.
 */
export type CardVariableValue = string | number | boolean;
export type CardVariablesConfig = Record<string, CardVariableValue>;

/** A name usable as a Jinja variable too (plain values are passed into templates). */
export const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** A Home Assistant (Jinja) template, rendered by HA, rather than a plain value. */
export const isTemplate = (value: unknown): value is string =>
  typeof value === 'string' && /\{\{|\{%/.test(value);

export function validateVariables(variables: unknown): void {
  if (variables === undefined) return;
  if (!variables || typeof variables !== 'object' || Array.isArray(variables)) {
    throw new Error('variables must be a map of names to values');
  }
  for (const [name, value] of Object.entries(variables)) {
    if (!VARIABLE_NAME.test(name)) {
      throw new Error(
        `variables: "${name}" must start with a letter or _ and use only letters, digits and _`,
      );
    }
    if (!['string', 'number', 'boolean'].includes(typeof value)) {
      throw new Error(`variables: ${name} must be text, a number or true/false`);
    }
  }
}
