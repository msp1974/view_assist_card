import type { ActionConfig } from '../types/ha';
import type { VACardMenuItem, VAStatus } from './types';

/** One row of the card menu, ready to render. */
export interface CardMenuItem {
  name: string;
  icon?: string;
  /** Passed to `fireTapAction` (HA performs it: navigate, url, toggle, more-info, ...). */
  action: { entity?: string; tap_action: ActionConfig };
  /** A `navigate` item for the page the browser is on. */
  active: boolean;
}

/** The item keys that describe the row; anything else is an option of a flattened action. */
const ROW_KEYS = new Set(['name', 'icon', 'entity', 'tap_action']);

/**
 * An item's HA action. View Assist's `menu.yaml` (devices/card_menu.py) gives the action name as
 * `tap_action` with its options beside it (`tap_action: navigate` + `navigation_path`); HA's own
 * nested form (`tap_action: { action: navigate, navigation_path }`) works too.
 */
function itemAction(item: VACardMenuItem): ActionConfig | undefined {
  const tap = item.tap_action;
  if (tap && typeof tap === 'object' && typeof (tap as { action?: unknown }).action === 'string') {
    return tap as unknown as ActionConfig;
  }
  if (typeof tap !== 'string' || !tap) return undefined;
  const options = Object.fromEntries(Object.entries(item).filter(([key]) => !ROW_KEYS.has(key)));
  return { ...options, action: tap } as ActionConfig;
}

const trimPath = (path: string) => path.split(/[?#]/)[0].replace(/\/+$/, '') || '/';

/**
 * The card menu's rows: the device's `card_menu_items` in order. Items without a usable action
 * are left out; a missing name falls back to the navigation path or entity.
 */
export function resolveCardMenuItems(
  status: VAStatus | undefined,
  currentPath: string = window.location.pathname,
): CardMenuItem[] {
  const items = status?.card_menu_items;
  if (!Array.isArray(items)) return [];
  const rows: CardMenuItem[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const tapAction = itemAction(item);
    if (!tapAction) continue;
    const entity = typeof item.entity === 'string' && item.entity ? item.entity : undefined;
    const path =
      tapAction.action === 'navigate' && typeof tapAction.navigation_path === 'string'
        ? tapAction.navigation_path
        : undefined;
    const name =
      (typeof item.name === 'string' && item.name) ||
      path ||
      entity ||
      (tapAction as { perform_action?: string }).perform_action ||
      tapAction.action;
    rows.push({
      name,
      icon: typeof item.icon === 'string' && item.icon ? item.icon : undefined,
      action: { entity, tap_action: tapAction },
      active: path !== undefined && trimPath(path) === trimPath(currentPath),
    });
  }
  return rows;
}
