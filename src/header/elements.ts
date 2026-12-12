import {
  mdiAlignHorizontalCenter,
  mdiAlignHorizontalLeft,
  mdiAlignHorizontalRight,
  mdiCircleSmall,
  mdiClockOutline,
  mdiDotsHorizontalCircleOutline,
  mdiMenu,
  mdiNumeric,
  mdiTemperatureCelsius,
  mdiTemperatureFahrenheit,
  mdiTimerOutline,
  mdiWeatherPartlyCloudy,
} from '@mdi/js';
import type { Translate } from '../localize/localize';
import type { HaFormSchema, HomeAssistant } from '../types/ha';
import { isCssSize } from '../utils/css';
import { formSection, iconChoice } from '../utils/form-sections';
import { transparencySelector, validateTransparency } from '../utils/surface';
import {
  HEADER_POSITIONS,
  MAX_SIZE_CHANGE,
  WEATHER_UNITS,
  type HeaderClockConfig,
  type HeaderElementConfig,
  type HeaderElementType,
  type HeaderMenuConfig,
  type HeaderPosition,
  type HeaderTimersConfig,
  type HeaderViewAssistIconsConfig,
  type HeaderWeatherConfig,
  type WeatherUnit,
} from './types';

/**
 * Everything the card and editor need to know about one kind of header element (as widget
 * definitions do for widgets). Rendering lives in `header.ts`.
 */
export interface HeaderElementDefinition<C extends HeaderElementConfig = HeaderElementConfig> {
  type: C['type'];
  /** MDI path for the editor list. */
  icon: string;
  /** Option values used when not set (always including `show` and `position`). */
  defaults: Partial<C>;
  /** The element with no options set. */
  stub: C;
  /**
   * The element's own options, before the shared position (and tap action) fields. `t` is scoped
   * to `editor.header`. `formSection()` groups fields into a panel (e.g. `style`); `hass` (when the
   * editor has it) is for labels that show live values.
   */
  schema(t: Translate, config: C, hass?: HomeAssistant): HaFormSchema[];
  /** `ui_action` default shown in the editor, or false for elements without a tap action. */
  tapAction: string | false;
  /** Drop options that no longer apply; the editor calls it before stripping defaults. */
  normalize?(config: C): C;
  /** Throw for invalid config; `where` is e.g. `header.clock`. */
  validate?(config: C, where: string): void;
  /** Summary line for the editor list (before the position). */
  describe?(t: Translate, config: C): string | undefined;
}

const define = <C extends HeaderElementConfig>(definition: HeaderElementDefinition<C>) =>
  definition as unknown as HeaderElementDefinition;

/** A -50..50 % size change slider. */
const sizeChangeSelector = {
  number: {
    min: -MAX_SIZE_CHANGE,
    max: MAX_SIZE_CHANGE,
    step: 10,
    mode: 'slider' as const,
    unit_of_measurement: '%',
  },
};

/**
 * A unit tile's label: an example temperature written that way, in HA's temperature unit
 * (`21`, `21°`, `21 °C`; 70 in Fahrenheit). The option names without `hass`.
 */
export function weatherUnitExample(
  unit: WeatherUnit,
  hass: HomeAssistant | undefined,
): string | undefined {
  if (!hass) return undefined;
  const symbol = hass.config?.unit_system?.temperature || '°C';
  const value = new Intl.NumberFormat(hass.locale?.language || hass.language).format(
    symbol === '°F' ? 70 : 21,
  );
  if (unit === 'none') return value;
  if (unit === 'degree') return `${value}°`;
  return `${value} ${symbol}`;
}

/**
 * The weather element's look: the unit as example tiles, then the icon and text size changes.
 * Shared with the weather widget's `element` mode; `t` resolves `units.*` in the caller's scope.
 */
export function weatherStyleFields(t: Translate, hass: HomeAssistant | undefined): HaFormSchema[] {
  return [
    weatherUnitField(t, hass),
    { name: 'icon_size', selector: sizeChangeSelector },
    { name: 'text_size', selector: sizeChangeSelector },
  ];
}

/** The `unit` tiles, each with an example in HA's temperature unit (also the weather widget's). */
export function weatherUnitField(t: Translate, hass: HomeAssistant | undefined): HaFormSchema {
  return iconChoice(
    'unit',
    WEATHER_UNITS.map((value) => ({
      value,
      label: weatherUnitExample(value, hass) ?? t(`units.${value}`),
      icon:
        value === 'none'
          ? mdiNumeric
          : value === 'degree'
            ? mdiCircleSmall
            : hass?.config?.unit_system?.temperature === '°F'
              ? mdiTemperatureFahrenheit
              : mdiTemperatureCelsius,
    })),
  );
}

/** Validates `unit`, `icon_size` and `text_size` (`where` prefixes the error). */
export function validateWeatherStyle(
  config: { unit?: unknown; icon_size?: unknown; text_size?: unknown },
  where: string,
): void {
  if (config.unit !== undefined && !WEATHER_UNITS.includes(config.unit as WeatherUnit)) {
    throw new Error(`${where}: unit must be one of ${WEATHER_UNITS.join(', ')}`);
  }
  for (const field of ['icon_size', 'text_size'] as const) {
    const value = config[field];
    if (
      value !== undefined &&
      (typeof value !== 'number' || !(Math.abs(value) <= MAX_SIZE_CHANGE))
    ) {
      throw new Error(
        `${where}: ${field} must be a number from -${MAX_SIZE_CHANGE} to ${MAX_SIZE_CHANGE}`,
      );
    }
  }
}

const weather = define<HeaderWeatherConfig>({
  type: 'weather',
  icon: mdiWeatherPartlyCloudy,
  defaults: {
    show: false,
    position: 'left',
    unit: 'full',
    icon_size: 0,
    text_size: 0,
  },
  stub: { type: 'weather' },
  // Always the View Assist weather view (see HeaderWeather._action): no tap action option, and
  // an old one is dropped.
  tapAction: false,
  normalize(config) {
    const next = { ...config };
    delete (next as { tap_action?: unknown }).tap_action;
    return next;
  },
  // The device's weather entity; `entity` is YAML only (not in the editor).
  schema: (t, _config, hass) => [formSection('style', weatherStyleFields(t, hass))],
  validate: validateWeatherStyle,
});

const clock = define<HeaderClockConfig>({
  type: 'clock',
  icon: mdiClockOutline,
  defaults: {
    show: true,
    position: 'left',
    show_seconds: false,
  },
  stub: { type: 'clock' },
  // Always the View Assist home view (see HeaderClock._action): no tap action option.
  tapAction: false,
  // 12/24 hour always follows the device / HA (like the clock widget), and taps always go home:
  // old time_format and tap_action options are dropped.
  normalize(config) {
    const next = { ...config };
    delete (next as { time_format?: unknown }).time_format;
    delete (next as { tap_action?: unknown }).tap_action;
    return next;
  },
  schema: () => [
    {
      name: '',
      type: 'grid',
      schema: [
        { name: 'show_seconds', selector: { boolean: {} } },
        { name: 'font_size', selector: { text: {} } },
      ],
    },
  ],
  validate(config, where) {
    if (config.font_size !== undefined && config.font_size !== '' && !isCssSize(config.font_size)) {
      throw new Error(`${where}: font_size must be a number (px) or a size such as 2rem`);
    }
  },
  describe: (t, config) => (config.show_seconds ? t('fields.show_seconds') : undefined),
});

const timers = define<HeaderTimersConfig>({
  type: 'timers',
  icon: mdiTimerOutline,
  defaults: { show: true, position: 'center', show_name: false },
  stub: { type: 'timers' },
  // Always the View Assist timers view (see HeaderTimers._action): no tap action option. It
  // always shows one timer (with a badge for more), so an old tap_action or count is dropped.
  tapAction: false,
  normalize(config) {
    const next = { ...config };
    delete (next as { tap_action?: unknown }).tap_action;
    delete (next as { count?: unknown }).count;
    return next;
  },
  schema: () => [{ name: 'show_name', selector: { boolean: {} } }],
});

const viewAssistIcons = define<HeaderViewAssistIconsConfig>({
  type: 'status_icons',
  icon: mdiDotsHorizontalCircleOutline,
  defaults: { show: true, position: 'right' },
  stub: { type: 'status_icons' },
  tapAction: false,
  // VA's menu button and its items are never shown (the menu element replaces them), so an old
  // show_menu option is dropped.
  normalize(config) {
    const next = { ...config };
    delete (next as { show_menu?: unknown }).show_menu;
    return next;
  },
  // No options in the editor (only position).
  schema: () => [],
});

/** The menu panel's default transparency, %: the content shows faintly through it. */
export const MENU_TRANSPARENCY = 10;

const menu = define<HeaderMenuConfig>({
  type: 'menu',
  icon: mdiMenu,
  defaults: { show: true, position: 'right', transparency: MENU_TRANSPARENCY },
  stub: { type: 'menu' },
  tapAction: false,
  // The panel sizes itself to its items: an old width option is dropped.
  normalize(config) {
    const next = { ...config };
    delete (next as { width?: unknown }).width;
    return next;
  },
  // name is YAML only.
  schema: () => [{ name: 'transparency', selector: transparencySelector }],
  validate(config, where) {
    if (config.name !== undefined && typeof config.name !== 'string') {
      throw new Error(`${where}: name must be text`);
    }
    validateTransparency(where, config.transparency);
  },
  describe: (_t, config) => config.name || undefined,
});

/** In the fixed `HEADER_ELEMENT_TYPES` order. */
const HEADER_ELEMENT_LIST: HeaderElementDefinition[] = [
  clock,
  weather,
  timers,
  viewAssistIcons,
  menu,
];

const BY_TYPE = new Map(HEADER_ELEMENT_LIST.map((d) => [d.type, d]));

export const headerElementList = (): readonly HeaderElementDefinition[] => HEADER_ELEMENT_LIST;

export const getHeaderElement = (type: string): HeaderElementDefinition | undefined =>
  BY_TYPE.get(type as HeaderElementType);

const POSITION_ICONS: Record<HeaderPosition, string> = {
  left: mdiAlignHorizontalLeft,
  center: mdiAlignHorizontalCenter,
  right: mdiAlignHorizontalRight,
};

/** The shared fields every element's editor ends with: position, then tap action if it has one. */
export function headerElementSchema(
  definition: HeaderElementDefinition,
  t: Translate,
  config: HeaderElementConfig,
  hass?: HomeAssistant,
): HaFormSchema[] {
  return [
    ...definition.schema(t, config, hass),
    // Icon tiles in the element editor (a plain select for ha-form).
    iconChoice(
      'position',
      HEADER_POSITIONS.map((value) => ({
        value,
        label: t(`positions.${value}`),
        icon: POSITION_ICONS[value],
      })),
    ),
    ...(definition.tapAction
      ? [
          {
            name: 'tap_action',
            selector: { ui_action: { default_action: definition.tapAction } },
          },
        ]
      : []),
  ];
}
