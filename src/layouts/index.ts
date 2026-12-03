/**
 * Layout registry. To add a layout: create `src/layouts/<name>.ts` exporting a definition made with
 * `defineLayout()`, add it to LAYOUT_LIST below, and add its strings under `layouts.<name>` in the
 * language files.
 */
import { gridLayout } from './grid';
import { stackLayout } from './stack';
import { timersLayout } from './timers';
import { viewLayout } from './view';
import { weatherLayout } from './weather';
import type { LayoutConfig, LayoutDefinition } from './types';

export type { LayoutConfig, LayoutDefinition } from './types';

const LAYOUT_LIST: readonly LayoutDefinition[] = [
  stackLayout,
  gridLayout,
  weatherLayout,
  timersLayout,
  viewLayout,
];

const LAYOUTS = new Map(LAYOUT_LIST.map((layout) => [layout.type, layout]));

export const DEFAULT_LAYOUT = stackLayout.type;

export const getLayout = (type: string): LayoutDefinition | undefined => LAYOUTS.get(type);

export const layoutList = (): readonly LayoutDefinition[] => LAYOUT_LIST;

/** Accept `layout: stack` shorthand or a full object; default to the stack layout. */
export function normalizeLayout(raw: unknown): LayoutConfig {
  if (typeof raw === 'string' && raw) return { type: raw };
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const config = raw as Partial<LayoutConfig>;
    return { ...config, type: typeof config.type === 'string' ? config.type : DEFAULT_LAYOUT };
  }
  return { type: DEFAULT_LAYOUT };
}
