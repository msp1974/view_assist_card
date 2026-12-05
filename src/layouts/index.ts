/**
 * Layout registry. To add a layout: create `src/layouts/<name>.ts` exporting a definition made with
 * `defineLayout()`, add it to LAYOUT_LIST below, and add its strings under `layouts.<name>` in the
 * language files.
 */
import { gridLayout } from './grid';
import { viewLayout } from './view';
import type { LayoutConfig, LayoutDefinition } from './types';

export type { LayoutConfig, LayoutDefinition } from './types';

const LAYOUT_LIST: readonly LayoutDefinition[] = [gridLayout, viewLayout];

const LAYOUTS = new Map(LAYOUT_LIST.map((layout) => [layout.type, layout]));

export const DEFAULT_LAYOUT = gridLayout.type;

export const getLayout = (type: string): LayoutDefinition | undefined => LAYOUTS.get(type);

export const layoutList = (): readonly LayoutDefinition[] => LAYOUT_LIST;

/**
 * Accept `layout: grid` shorthand or a full object; default to the grid. (A missing or stack
 * layout is already a grid by now: migrateConfig converts it.)
 */
export function normalizeLayout(raw: unknown): LayoutConfig {
  if (typeof raw === 'string' && raw) return { type: raw };
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const config = raw as Partial<LayoutConfig>;
    return { ...config, type: typeof config.type === 'string' ? config.type : DEFAULT_LAYOUT };
  }
  return { type: DEFAULT_LAYOUT };
}
