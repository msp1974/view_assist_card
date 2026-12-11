/**
 * Shapes published by the View Assist integration's browser helper (view_assist.js) on
 * `window.viewassist`. `config` is the device Status (devices/status.py `Status.as_dict()`), sent on
 * the `registered` and `status_change` websocket events. Only fields used by the card are typed;
 * everything else is reachable through `getStatusValue()` by path.
 */

export type VATimerClass = 'timer' | 'alarm' | 'reminder' | 'command';
export type VATimerStatus = 'inactive' | 'running' | 'expired' | 'sounding' | 'snoozed';

/** core/timers/typed.py `Timer.to_dict()` (datetimes arrive as ISO strings). */
export interface VATimer {
  id: string;
  timer_class: VATimerClass;
  timer_type?: 'time' | 'interval';
  name?: string | null;
  status: VATimerStatus;
  timer_info?: {
    /** The interval requested (typed.py TimerInfo). */
    days?: number;
    hours?: number;
    minutes?: number;
    seconds?: number;
    expires_at?: string;
    is_interval?: boolean;
    /** Spoken request, normalised (e.g. "10 minutes"); the stock VA view uses it as a name. */
    normalised_sentence?: string;
  } | null;
}

/** typed.py DisplayConfig / DashboardConfig / DefaultConfig (subset). */
export interface VADeviceConfig {
  core?: {
    /** The device's name in the integration (picks the card's alternate configuration). */
    name?: string | null;
    mic_device?: string | null;
    mediaplayer_device?: string | null;
  };
  default?: { weather_entity?: string | null };
  dashboard?: {
    /** Dashboard base path, e.g. `/view-assist`. */
    dashboard?: string | null;
    home?: string | null;
    timers?: string | null;
    weather?: string | null;
    display_settings?: {
      /** `menu_disabled` | `menu_enabled_button_visible` | `menu_enabled_button_hidden`. */
      menu_config?: string | null;
      time_format?: 'hour_12' | 'hour_24' | null;
      status_icons_size?: string | null;
    };
  };
}

/**
 * One card menu item (devices/card_menu.py loads them as-is from menu.yaml): a name, an icon and
 * an HA tap action, either as the action name with its options beside it
 * (`tap_action: navigate`, `navigation_path: /x`) or HA's nested form.
 */
export interface VACardMenuItem {
  name?: string;
  icon?: string;
  /** For `toggle` / `more-info`. */
  entity?: string;
  tap_action?: string | Record<string, unknown>;
  [key: string]: unknown;
}

export interface VAStatus {
  is_mimic?: boolean;
  entity_id?: string | null;
  muted?: boolean;
  do_not_disturb?: boolean;
  mode?: string;
  /** Items for the status bar, already in display order (devices/menu.py). */
  status_icons?: string[] | null;
  /** Extra items shown while the menu is open. */
  menu_items?: string[] | null;
  menu_active?: boolean;
  /**
   * Items for the card's own menu (`<va-card-menu>`), from the `default` list in View Assist's
   * `dashboard/menu.yaml` (devices/card_menu.py).
   */
  card_menu_items?: VACardMenuItem[] | null;
  current_path?: string | null;
  /** Current background image URL (rotates; devices/background.py). */
  background?: string | null;
  timers?: VATimer[] | null;
  /** Night mode is on (devices/status.py `night_mode`; set by mode "night", cleared by "normal"). */
  night_mode?: boolean;
  /** The to-do list entity the device last showed (devices/status.py `list`). */
  list?: string | null;
  config?: VADeviceConfig | null;
  [key: string]: unknown;
}

/** One View Assist integration entry (core/websocket.py `view_assist/get_all_instances`). */
export interface VAInstance {
  config_entry_id: string;
  /** The entry title, i.e. the device name. */
  name: string;
}

export interface VAInstances {
  instances: VAInstance[];
}

/** The `VAData` instance view_assist.js assigns to `window.viewassist`. */
export interface VAGlobal {
  config?: VAStatus;
  server_time_delta?: number;
  browser_id?: string;
  registered?: boolean;
  /** Every View Assist device set up in HA (newer view_assist.js; undefined on error). */
  getAllInstances?: () => Promise<VAInstances | undefined>;
}

declare global {
  interface Window {
    viewassist?: VAGlobal;
  }
}

/** Read a value from the status by dot path, e.g. `config.default.weather_entity`. */
export function getStatusValue(status: VAStatus | undefined, path: string): unknown {
  let node: unknown = status;
  for (const part of path.split('.')) {
    if (node === null || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return node;
}
