/**
 * View Assist status bar items -> icons + actions.
 *
 * Mirrors the stock View Assist dashboard (`status_icons_content` and the system item button-card
 * templates in dashboard.yaml), so the header shows exactly what a View Assist dashboard would:
 *  - system items by name: mic, dnd, hold, cycle, mediaplayer, weather, home, menu, camera, music,
 *    wake (unknown names render a warning icon, as the dashboard does)
 *  - `view:<path>|<icon>`           navigate the device (relative paths are under the dashboard)
 *  - `entity:<id>|<on>,<off>`       toggle; icon follows the entity state
 *  - `service:<domain.svc>|<icon>`  call the service
 * Order: open-menu items (reversed), then status_icons, then the menu button when
 * `menu_config` is `menu_enabled_button_visible`. Items for the current view are hidden.
 */
import type { ActionConfig, HomeAssistant } from '../types/ha';
import type { VAStatus } from './types';

export interface StatusItem {
  /** Original item string; unique within the list. */
  key: string;
  icon: string;
  label: string;
  /** Passed to `fireTapAction`. */
  action: { entity?: string; tap_action: ActionConfig };
  /** Unknown system item name. */
  unknown?: boolean;
}

const DEFAULT_DASHBOARD = '/view-assist';

interface Context {
  hass: HomeAssistant | undefined;
  status: VAStatus;
  entityId: string;
  dashboard: string;
}

const perform = (service: string, data: Record<string, unknown> = {}): StatusItem['action'] => ({
  tap_action: { action: 'perform-action', perform_action: service, data },
});

/** The device's menu is on with its button shown (VA dashboard `menu_config`). */
export const isMenuButtonVisible = (status: VAStatus | undefined): boolean =>
  status?.config?.dashboard?.display_settings?.menu_config === 'menu_enabled_button_visible';

/** Navigate the View Assist device (by its entity) with VA's own service, as its dashboard does. */
export const vaNavigateAction = (device: string, path: string): StatusItem['action'] =>
  perform('view_assist.navigate', { device, path });

/**
 * Show one of the device's views (e.g. its `config.dashboard.timers` or `weather` path) with
 * `view_assist.navigate`, so VA knows the device moved there. VA adds a missing leading slash, so
 * do the same. Undefined off-device or without a path (nothing to tap).
 */
export function vaViewAction(
  device: string | null | undefined,
  path: string | null | undefined,
): StatusItem['action'] | undefined {
  const trimmed = path?.trim();
  if (!device || !trimmed) return undefined;
  return vaNavigateAction(device, trimmed.startsWith('/') ? trimmed : `/${trimmed}`);
}

const navigate = (ctx: Context, path: string) => vaNavigateAction(ctx.entityId, path);

const sensorAttr = (ctx: Context, name: string): unknown =>
  ctx.hass?.states[ctx.entityId]?.attributes[name];

/** The integration currently publishes `mute_switch` as a one-item list; accept both. */
function muteSwitch(ctx: Context): string | undefined {
  const value = sensorAttr(ctx, 'mute_switch');
  const id = Array.isArray(value) ? value[0] : value;
  return typeof id === 'string' && id ? id : undefined;
}

/** `assist_satellite.kitchen` -> `button.kitchen_wake`, if that entity exists. */
function wakeButton(ctx: Context): string | undefined {
  const mic = ctx.status.config?.core?.mic_device;
  if (!mic?.startsWith('assist_satellite.')) return undefined;
  const button = `${mic.replace('assist_satellite.', 'button.')}_wake`;
  return ctx.hass?.states[button] ? button : undefined;
}

const SYSTEM_ITEMS: Record<
  string,
  { icon: string; action: (ctx: Context) => StatusItem['action'] }
> = {
  mediaplayer: {
    icon: 'mdi:volume-off',
    action: (ctx) =>
      perform('media_player.volume_mute', {
        entity_id: ctx.status.config?.core?.mediaplayer_device,
        is_volume_muted: false,
      }),
  },
  mic: {
    icon: 'mdi:microphone-off',
    action: (ctx) => perform('homeassistant.turn_off', { entity_id: muteSwitch(ctx) }),
  },
  hold: {
    icon: 'mdi:hand-back-left',
    action: (ctx) => perform('view_assist.set_state', { entity_id: ctx.entityId, mode: 'normal' }),
  },
  cycle: {
    icon: 'mdi:sync',
    action: (ctx) => perform('view_assist.set_state', { entity_id: ctx.entityId, mode: 'normal' }),
  },
  dnd: {
    icon: 'mdi:minus-circle',
    action: (ctx) =>
      perform('view_assist.set_state', { entity_id: ctx.entityId, do_not_disturb: false }),
  },
  weather: {
    icon: 'mdi:weather-sunny',
    action: (ctx) => navigate(ctx, `${ctx.dashboard}/weather`),
  },
  home: { icon: 'mdi:home', action: (ctx) => navigate(ctx, 'home') },
  menu: {
    icon: 'mdi:menu',
    action: (ctx) =>
      perform('view_assist.toggle_menu', {
        entity_id: ctx.entityId,
        show: !ctx.status.menu_active,
      }),
  },
  camera: { icon: 'mdi:cctv', action: (ctx) => navigate(ctx, `${ctx.dashboard}/camera`) },
  music: { icon: 'mdi:music', action: (ctx) => navigate(ctx, `${ctx.dashboard}/music`) },
  wake: {
    icon: 'mdi:button-pointer',
    action: (ctx) => perform('button.press', { entity_id: wakeButton(ctx) }),
  },
};

const lastSegment = (path: string | null | undefined): string | undefined =>
  path?.split(/[?#]/)[0].replace(/\/+$/, '').split('/').pop() || undefined;

function isCurrentView(item: string, ctx: Context, currentView: string | undefined): boolean {
  if (!currentView) return false;
  if (!item.includes(':')) {
    if (item === currentView) return true;
    return item === 'home' && lastSegment(ctx.status.config?.dashboard?.home) === currentView;
  }
  const [type, target = ''] = item.split('|')[0].split(':');
  return type === 'view' && lastSegment(target) === currentView;
}

function resolveDynamic(item: string, ctx: Context): StatusItem | undefined {
  const [typeAndTarget, iconSpec] = item.split('|');
  const separator = typeAndTarget.indexOf(':');
  const type = typeAndTarget.slice(0, separator);
  const target = typeAndTarget.slice(separator + 1);
  const icons = (iconSpec ?? '').split(',').filter(Boolean);

  switch (type) {
    case 'view':
      return {
        key: item,
        icon: `mdi:${icons[0] ?? 'view-dashboard'}`,
        label: target,
        action: navigate(ctx, target.startsWith('/') ? target : `${ctx.dashboard}/${target}`),
      };
    case 'entity': {
      const state = ctx.hass?.states[target]?.state;
      const icon = state === 'off' && icons[1] ? icons[1] : (icons[0] ?? 'help-circle');
      return {
        key: item,
        icon: `mdi:${icon}`,
        label: String(ctx.hass?.states[target]?.attributes.friendly_name ?? target),
        action: { entity: target, tap_action: { action: 'toggle' } },
      };
    }
    case 'service':
      return {
        key: item,
        icon: `mdi:${icons[0] ?? 'cog'}`,
        label: target,
        action: perform(target),
      };
    default:
      return undefined;
  }
}

function resolveItem(item: string, ctx: Context): StatusItem | undefined {
  if (item.includes(':')) return resolveDynamic(item, ctx);
  const system = SYSTEM_ITEMS[item];
  if (!system) {
    return {
      key: item,
      icon: 'mdi:alert-circle-outline',
      label: item,
      action: { tap_action: { action: 'none' } },
      unknown: true,
    };
  }
  return { key: item, icon: system.icon, label: item, action: system.action(ctx) };
}

export interface StatusItemOptions {
  /** Include open-menu items and the menu button (default true). */
  showMenu?: boolean;
  /** Current view name; defaults to the last segment of the browser path. */
  currentView?: string;
}

export function resolveStatusItems(
  status: VAStatus | undefined,
  hass: HomeAssistant | undefined,
  options: StatusItemOptions = {},
): StatusItem[] {
  if (!status?.entity_id) return [];
  const ctx: Context = {
    hass,
    status,
    entityId: status.entity_id,
    dashboard: status.config?.dashboard?.dashboard || DEFAULT_DASHBOARD,
  };
  const showMenu = options.showMenu ?? true;
  const currentView = options.currentView ?? lastSegment(window.location.pathname);

  const names: string[] = [];
  if (showMenu && status.menu_active) names.push(...[...(status.menu_items ?? [])].reverse());
  names.push(...(status.status_icons ?? []));

  const items: StatusItem[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    if (typeof name !== 'string' || !name || name === 'menu' || seen.has(name)) continue;
    if (isCurrentView(name, ctx, currentView)) continue;
    const item = resolveItem(name, ctx);
    if (!item) continue;
    seen.add(name);
    items.push(item);
  }
  if (showMenu && isMenuButtonVisible(status)) {
    items.push(resolveItem('menu', ctx)!);
  }
  return items;
}
