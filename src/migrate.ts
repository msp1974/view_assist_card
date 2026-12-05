import { migrateHeader } from './header/config';
import type { HeaderConfig } from './header/types';
import type { DisplayConfig, ViewAssistCardConfig } from './types/config';

/** Layouts that became widgets: `layout: weather` / `layout: timers` (with their options). */
const LAYOUTS_NOW_WIDGETS = new Set(['weather', 'timers']);

/**
 * Bring older configs up to date (stack layouts become grids, `migrateStack`). Returns the same object when nothing changed. Headers with fixed
 * keys become a list of elements (`migrateHeader`).
 *
 * Weather and timers were layouts and are now widgets that can share a grid. A config using one as
 * its layout becomes a 1x1 grid holding that widget (with the same options) first, so it looks as
 * before; any other widgets follow it. The editor saves the migrated config on the next edit.
 */
/**
 * The stack layout was removed. A stack (also what a card without a layout used to get) becomes a
 * grid with a box per widget: one column for a vertical stack, one row for a horizontal one,
 * keeping its gap. The grid has at most 3 rows / 4 columns; further widgets go in rows the grid
 * adds below, as automatic items do. Its align and justify options have no grid equivalent (each
 * widget fills its box).
 */
function migrateStack<T extends DisplayConfig>(config: T): T {
  const layout = typeof config.layout === 'object' && config.layout ? config.layout : {};
  const count = Math.max(Array.isArray(config.widgets) ? config.widgets.length : 0, 1);
  const horizontal = (layout as { direction?: unknown }).direction === 'horizontal';
  const gap = (layout as { gap?: unknown }).gap;
  return {
    ...config,
    layout: {
      type: 'grid',
      columns: horizontal ? Math.min(count, GRID_MAX_COLUMNS) : 1,
      rows: horizontal ? 1 : Math.min(count, GRID_MAX_ROWS),
      ...(typeof gap === 'number' ? { gap } : {}),
    },
  };
}

export function migrateConfig(config: ViewAssistCardConfig): ViewAssistCardConfig {
  const migrated = migrateDisplay(config);
  // Alternate configurations (configs.ts) have the same keys as the top level.
  if (!Array.isArray(config.alternates)) return migrated;
  let changed = false;
  const alternates = config.alternates.map((entry) => {
    if (!entry || typeof entry !== 'object') return entry;
    const next = migrateDisplay(entry);
    changed ||= next !== entry;
    return next;
  });
  return changed ? { ...migrated, alternates } : migrated;
}

function migrateDisplay<T extends DisplayConfig>(config: T): T {
  const header = migrateHeader(config.header);
  return migrateLayout(
    header === config.header ? config : { ...config, header: header as HeaderConfig },
  );
}

/** The grid's size limits (layouts/grid.ts), repeated to keep this module free of elements. */
const GRID_MAX_COLUMNS = 4;
const GRID_MAX_ROWS = 3;

function migrateLayout<T extends DisplayConfig>(config: T): T {
  const layout = config.layout;
  const type = typeof layout === 'string' ? layout : layout?.type;
  if (type === undefined || type === 'stack') return migrateStack(config);
  if (!type || !LAYOUTS_NOW_WIDGETS.has(type)) return config;
  const options = typeof layout === 'object' && layout ? { ...layout } : {};
  delete (options as { type?: string }).type;
  return {
    ...config,
    layout: { type: 'grid', columns: 1, rows: 1 },
    widgets: [{ type, ...options }, ...(Array.isArray(config.widgets) ? config.widgets : [])],
  };
}
