import type { ActionConfig } from '../types/ha';
import type { CssSize } from '../utils/css';

export const HEADER_POSITIONS = ['left', 'center', 'right'] as const;
export type HeaderPosition = (typeof HEADER_POSITIONS)[number];

/** Options every header element has. */
interface HeaderElementBase {
  type: string;
  /** Whether it is shown; the default depends on the element (weather off, the rest on). */
  show?: boolean;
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

/**
 * Pill with the interval timer due first (else the next alarm / reminder), and a badge with the
 * number of active timers when there are two or more.
 */
export interface HeaderTimersConfig extends HeaderElementBase {
  type: 'timers';
  show_name?: boolean;
}

/**
 * The View Assist device's own status bar items (mic muted, DND, hold, custom `view:` /
 * `entity:` / `service:` items, the menu, ...), rendered as the stock VA dashboard does. Each icon
 * has its own action from VA, so there is no `tap_action`.
 */
export interface HeaderViewAssistIconsConfig extends HeaderElementBase {
  type: 'status_icons';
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
}

export type HeaderElementConfig =
  | HeaderWeatherConfig
  | HeaderClockConfig
  | HeaderTimersConfig
  | HeaderViewAssistIconsConfig
  | HeaderMenuConfig;

export type HeaderElementType = HeaderElementConfig['type'];

/**
 * Every header element, in their fixed order (also their order within a zone, and in the
 * editor). Each is a key of the header config holding that element's options.
 */
export const HEADER_ELEMENT_TYPES = [
  'clock',
  'weather',
  'timers',
  'status_icons',
  'menu',
] as const satisfies readonly HeaderElementType[];

/** Header size: icons and text scale with the card width, from smaller to larger. */
export const HEADER_HEIGHTS = ['small', 'default', 'large', 'x_large'] as const;
export type HeaderHeight = (typeof HEADER_HEIGHTS)[number];

/** One element's options as stored under its key in the header config (no `type`). */
export type HeaderElementOptions<T extends HeaderElementType = HeaderElementType> = Omit<
  Extract<HeaderElementConfig, { type: T }>,
  'type'
>;

/**
 * The header as written in YAML: its own options, plus a key per element type holding that
 * element's options, left out while they are all defaults.
 */
export type HeaderConfig = {
  show?: boolean;
  height?: HeaderHeight;
  /** Draw the header over the content, which then starts at the top of the card. */
  overlay?: boolean;
} & { [T in HeaderElementType]?: HeaderElementOptions<T> };

/** An element with its defaults applied. */
export type Resolved<C extends HeaderElementConfig> = C & { position: HeaderPosition };

/** Header with every default applied - what the header element receives. */
export interface ResolvedHeaderConfig {
  /** The shown elements only. */
  elements: Resolved<HeaderElementConfig>[];
  height: HeaderHeight;
  overlay: boolean;
}
