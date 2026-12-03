import { migrateHeader } from './header/config';
import type { HeaderConfig } from './header/types';
import type { ViewAssistCardConfig } from './types/config';

/** Layouts that became widgets: `layout: weather` / `layout: timers` (with their options). */
const LAYOUTS_NOW_WIDGETS = new Set(['weather', 'timers']);

/**
 * Bring older configs up to date. Returns the same object when nothing changed. Headers with fixed
 * keys become a list of elements (`migrateHeader`).
 *
 * Weather and timers were layouts and are now widgets that can share a grid. A config using one as
 * its layout becomes a 1x1 grid holding that widget (with the same options) first, so it looks as
 * before; any other widgets follow it. The editor saves the migrated config on the next edit.
 */
export function migrateConfig(config: ViewAssistCardConfig): ViewAssistCardConfig {
  const header = migrateHeader(config.header);
  return migrateLayout(
    header === config.header ? config : { ...config, header: header as HeaderConfig },
  );
}

function migrateLayout(config: ViewAssistCardConfig): ViewAssistCardConfig {
  const layout = config.layout;
  const type = typeof layout === 'string' ? layout : layout?.type;
  if (!type || !LAYOUTS_NOW_WIDGETS.has(type)) return config;
  const options = typeof layout === 'object' && layout ? { ...layout } : {};
  delete (options as { type?: string }).type;
  return {
    ...config,
    layout: { type: 'grid', columns: 1, rows: 1 },
    widgets: [{ type, ...options }, ...(Array.isArray(config.widgets) ? config.widgets : [])],
  };
}
