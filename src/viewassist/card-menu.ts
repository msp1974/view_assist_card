import type { HomeAssistant } from '../types/ha';
import { vaNavigateAction, type StatusItem } from './status-items';
import type { VAMenuItem, VAStatus } from './types';

/** One row of the card menu, ready to render. */
export interface CardMenuItem {
  name: string;
  icon?: string;
  /** Passed to `fireTapAction` (HA performs the service call). */
  action: StatusItem['action'];
  /** A `navigate` item for the page the browser is on. */
  active: boolean;
  /** A `toggle_entity` item's entity, whose state colours the icon. */
  entity?: string;
}

/** States HA draws as off (its `stateActive()` for the domains a toggle is used with). */
const OFF_STATES = new Set(['off', 'closed', 'locked', 'idle', 'standby', 'paused', 'not_home']);
const UNAVAILABLE_STATES = new Set(['unavailable', 'unknown']);

/**
 * A toggle item's icon colour from its entity's state, through the theme's state colours as HA's
 * tile icons do: `--state-<domain>-active-color` / `--state-active-color` while on,
 * `--state-<domain>-inactive-color` / `--state-inactive-color` while off, and
 * `--state-unavailable-color` when unavailable. Undefined for a missing entity (the default
 * icon colour).
 */
export function entityIconColor(
  hass: HomeAssistant | undefined,
  entity: string | undefined,
): string | undefined {
  const state = entity ? hass?.states[entity]?.state : undefined;
  if (!entity || state === undefined) return undefined;
  if (UNAVAILABLE_STATES.has(state)) {
    return 'var(--state-unavailable-color, var(--disabled-text-color))';
  }
  // Entity ids are `domain.object_id`, lowercase letters, digits and underscores only.
  const domain = /^([a-z0-9_]+)\./.exec(entity)?.[1];
  const kind = OFF_STATES.has(state) ? 'inactive' : 'active';
  // HA's themes define both; the fallbacks are for a frontend without them.
  const general =
    kind === 'active'
      ? 'var(--state-active-color, var(--primary-color))'
      : 'var(--state-inactive-color, var(--state-icon-color))';
  return domain ? `var(--state-${domain}-${kind}-color, ${general})` : general;
}

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

const trimPath = (path: string) => path.split(/[?#]/)[0].replace(/\/+$/, '') || '/';

/**
 * The card menu's rows: the device's `config.dashboard.menu` items in order (VA's options flow,
 * `MENU_OPTIONS_SCHEMA` in config_flow.py). Each `action` is one of:
 *  - `navigate`: `view_assist.navigate` of the device to `view`, exactly as written;
 *  - `toggle_entity`: `homeassistant.toggle` of `entity`.
 * Items with another action, or without the value it needs, are left out (as is a `navigate` off
 * the device); a missing name falls back to the view or entity.
 */
export function resolveCardMenuItems(
  status: VAStatus | undefined,
  currentPath: string = window.location.pathname,
): CardMenuItem[] {
  const items = status?.config?.dashboard?.menu;
  if (!Array.isArray(items)) return [];
  const rows: CardMenuItem[] = [];
  for (const item of items as unknown[]) {
    if (!item || typeof item !== 'object') continue;
    const { name, icon, action, view, entity } = item as VAMenuItem;
    let row: Pick<CardMenuItem, 'action' | 'active' | 'entity'> | undefined;
    let fallback: string | undefined;
    if (action === 'navigate') {
      // Passed to VA exactly as written (VA itself adds a missing leading slash).
      if (status?.entity_id && typeof view === 'string' && text(view)) {
        row = {
          action: vaNavigateAction(status.entity_id, view),
          active: trimPath(view.startsWith('/') ? view : `/${view}`) === trimPath(currentPath),
        };
        fallback = view;
      }
    } else if (action === 'toggle_entity' && text(entity)) {
      fallback = text(entity)!;
      row = {
        action: {
          tap_action: {
            action: 'perform-action',
            perform_action: 'homeassistant.toggle',
            target: { entity_id: fallback },
          },
        },
        active: false,
        entity: fallback,
      };
    }
    if (!row) continue;
    rows.push({ ...row, name: text(name) ?? fallback!, icon: text(icon) });
  }
  return rows;
}
