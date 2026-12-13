import { asText } from '../viewassist/placeholders';
import { getStatusValue, type VAStatus } from '../viewassist/types';

const PATH = '[A-Za-z0-9_-]+(?:\\.[A-Za-z0-9_-]+)*';
/** A `{va:path}` placeholder starting exactly at `lastIndex`. */
const PLACEHOLDER_AT = new RegExp(`\\{va:(${PATH})\\}`, 'y');

const BLOCK_ENDS: Record<string, string> = { '{{': '}}', '{%': '%}', '{#': '#}' };

/**
 * Fills `{va:path}` in a Home Assistant template by where it is:
 * - in template code (inside `{{ }}` / `{% %}`, not in quotes) it becomes a Jinja variable
 *   (`_va_0`, ...) holding the value itself, so `{{ {va:cameras} | count }}` gets the list and
 *   `{% if {va:muted} %}` the boolean (a missing value is `none`);
 * - inside a quoted string there (`states('{va:entity}')`) or in the template's plain text, it
 *   is inserted as text, as in card options.
 */
export function fillVaInTemplate(
  template: string,
  status: VAStatus | undefined,
): { template: string; variables: Record<string, unknown> } {
  const variables: Record<string, unknown> = {};
  const names = new Map<string, string>();
  let out = '';
  let end: string | undefined; // the open block's closing marker
  let quote: string | undefined;
  let i = 0;
  while (i < template.length) {
    const ch = template[i]!;
    const pair = template.slice(i, i + 2);
    if (!end && BLOCK_ENDS[pair]) {
      end = BLOCK_ENDS[pair];
      out += pair;
      i += 2;
      continue;
    }
    if (end && !quote && pair === end) {
      end = undefined;
      out += pair;
      i += 2;
      continue;
    }
    const code = end !== undefined && end !== '#}';
    if (code && quote && ch === '\\') {
      out += template.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (code && (ch === '"' || ch === "'") && (!quote || quote === ch)) {
      quote = quote ? undefined : ch;
      out += ch;
      i++;
      continue;
    }
    PLACEHOLDER_AT.lastIndex = i;
    const match = PLACEHOLDER_AT.exec(template);
    if (match) {
      const path = match[1]!;
      const value = getStatusValue(status, path);
      if (code && !quote) {
        let name = names.get(path);
        if (!name) {
          name = `_va_${names.size}`;
          names.set(path, name);
          variables[name] = value ?? null;
        }
        out += name;
      } else {
        out += asText(value);
      }
      i += match[0].length;
      continue;
    }
    out += ch;
    i++;
  }
  return { template: out, variables };
}
