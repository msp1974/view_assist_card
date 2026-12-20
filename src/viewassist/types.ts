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
    camera?: string | null;
    music?: string | null;
    /** The card menu's items (the device's Menu options, config_flow.py `MENU_OPTIONS_SCHEMA`). */
    menu?: VAMenuItem[] | null;
    display_settings?: {
      /** `menu_disabled` | `menu_enabled_button_visible` | `menu_enabled_button_hidden`. */
      menu_config?: string | null;
      /** Seconds the menu stays open without a choice (typed.py, default 10); 0 = no limit. */
      menu_timeout?: number | null;
      time_format?: 'hour_12' | 'hour_24' | null;
      status_icons_size?: string | null;
    };
  };
}

/**
 * One card menu item (typed.py `DashboardConfig.menu`, set in VA's Menu options): a name, an
 * optional icon and an `action`, `navigate` (to `view`) or `toggle_entity` (`entity`).
 */
export interface VAMenuItem {
  name?: string;
  icon?: string;
  action?: 'navigate' | 'toggle_entity' | string;
  /** For `navigate`: the view's path, e.g. `/view-assist/clock`. */
  view?: string;
  /** For `toggle_entity`. */
  entity?: string;
}

export interface VAStatus {
  is_mimic?: boolean;
  entity_id?: string | null;
  muted?: boolean;
  do_not_disturb?: boolean;
  mode?: string;
  /** Items for the status bar, already in display order (devices/menu.py). */
  status_icons?: string[] | null;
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
  /** Helper functions for cards (newer view_assist.js). */
  helpers?: VAHelpers;
}

/** `window.viewassist.helpers`. */
export interface VAHelpers {
  /** A screen gesture on the card: View Assist performs the device's action for it (if any). */
  screenTapAction?: (action: ScreenTapName) => unknown;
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

/** The screen gestures passed to View Assist's `screenTapAction()` helper. */
export type ScreenTapName = 'single-tap' | 'double-tap' | 'triple-tap' | 'long-press';
