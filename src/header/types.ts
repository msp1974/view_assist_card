import type { ActionConfig } from '../types/ha';
import type { CssSize } from '../utils/css';

export const HEADER_POSITIONS = ['left', 'center', 'right'] as const;
export type HeaderPosition = (typeof HEADER_POSITIONS)[number];

/** Options every header element has. */
interface HeaderElementBase {
  type: string;
  position?: HeaderPosition;
  tap_action?: ActionConfig;
}

/** Weather condition icon + current temperature. */
export interface HeaderWeatherConfig extends HeaderElementBase {
  type: 'weather';
  /** Defaults to the View Assist device's weather entity. */
  entity?: string;
  /** How the temperature is written: `21`, `21°` or `21 °C` (default). */
  unit?: WeatherUnit;
  /** Icon / text size relative to the header's, -50 to 50 (%). */
  icon_size?: number;
  text_size?: number;
}

export const WEATHER_UNITS = ['none', 'degree', 'full'] as const;
export type WeatherUnit = (typeof WEATHER_UNITS)[number];

/** How far the header weather's icon and text sizes can be changed, in % either way. */
export const MAX_SIZE_CHANGE = 50;

/** Time-only clock (no date - use the clock widget for that). */
export interface HeaderClockConfig extends HeaderElementBase {
  type: 'clock';
  show_seconds?: boolean;
  /** Number (px) or CSS length; defaults to the header font size. */
  font_size?: CssSize;
}

/** Pill with the next expiring timers / alarms / reminders. */
export interface HeaderTimersConfig extends HeaderElementBase {
  type: 'timers';
  /** How many of the next expiring timers/alarms/reminders to show (1-2). */
  count?: number;
  show_name?: boolean;
  /** Unset: open the View Assist device's timers view (`config.dashboard.timers`). */
  tap_action?: ActionConfig;
}

/**
 * An icon shown while a View Assist status value matches - same semantics as HA's conditional
 * card: `state` (equals / one of), `state_not`, or neither (truthy). List values such as
 * `status_icons` match when they contain the state.
 */
export interface HeaderStatusIconConfig extends HeaderElementBase {
  type: 'status_icon';
  icon: string;
  /** Dot path into `window.viewassist.config`, e.g. `muted`, `mode`, `config.default.mode`. */
  attribute: string;
  state?: string | number | boolean | (string | number | boolean)[];
  state_not?: string | number | boolean | (string | number | boolean)[];
  name?: string;
  /** HA UI colour name (`red`, `primary`, ...) or any CSS colour. */
  color?: string;
}

/**
 * The View Assist device's own status bar items (mic muted, DND, hold, custom `view:` /
 * `entity:` / `service:` items, the menu, ...), rendered as the stock VA dashboard does. Each icon
 * has its own action from VA, so there is no `tap_action`.
 */
export interface HeaderViewAssistIconsConfig extends HeaderElementBase {
  type: 'view_assist_icons';
  /** Include open-menu items and the menu button, per the device's menu settings. */
  show_menu?: boolean;
}

/**
 * The card menu's button: opens the panel listing the View Assist device's `card_menu_items`
 * (`<va-card-menu>`, which the card renders over itself). It always opens the menu, so there is
 * no `tap_action`.
 */
export interface HeaderMenuConfig extends HeaderElementBase {
  type: 'menu';
  /** Text shown beside the icon. */
  name?: string;
  /** How see-through the menu panel is, 0-100 % (default 0, solid). */
  transparency?: number;
  /** How much of the card's width the menu panel covers, 0-100 % (default 30). */
  width?: number;
}

export type HeaderElementConfig =
  | HeaderWeatherConfig
  | HeaderClockConfig
  | HeaderTimersConfig
  | HeaderStatusIconConfig
  | HeaderViewAssistIconsConfig
  | HeaderMenuConfig;

export type HeaderElementType = HeaderElementConfig['type'];

/** Header size: icons and text scale with the card width, from smaller to larger. */
export const HEADER_HEIGHTS = ['small', 'default', 'large', 'x_large'] as const;
export type HeaderHeight = (typeof HEADER_HEIGHTS)[number];

export interface HeaderConfig {
  show?: boolean;
  height?: HeaderHeight;
  /** Draw the header over the content, which then starts at the top of the card. */
  overlay?: boolean;
  /** Rendered in their zone (`position`) in list order. */
  elements?: HeaderElementConfig[];
}

/** An element with its defaults applied. */
export type Resolved<C extends HeaderElementConfig> = C & { position: HeaderPosition };

/** Header with every default applied - what the header element receives. */
export interface ResolvedHeaderConfig {
  elements: Resolved<HeaderElementConfig>[];
  height: HeaderHeight;
  overlay: boolean;
}

export const MAX_TIMERS = 2;

/** Common View Assist status paths, offered as suggestions in the editor. */
export const STATUS_ATTRIBUTES = [
  'muted',
  'do_not_disturb',
  'mode',
  'hold',
  'alarm_sounding',
  'has_timers',
  'is_music_playing',
  'assist_state',
  'menu_active',
  'browser_connected',
  'status_icons',
] as const;
