import {
  mdiAlignHorizontalCenter,
  mdiAlignHorizontalLeft,
  mdiAlignHorizontalRight,
  mdiClockOutline,
  mdiDotsHorizontalCircleOutline,
  mdiMenu,
  mdiTimerOutline,
  mdiWeatherPartlyCloudy,
} from '@mdi/js';
import type { Translate } from '../localize/localize';
import type { HaFormSchema } from '../types/ha';
import { isCssSize } from '../utils/css';
import { iconChoice } from '../utils/form-sections';
import { transparencySelector, validateTransparency } from '../utils/surface';
import {
  HEADER_POSITIONS,
  MAX_TIMERS,
  STATUS_ATTRIBUTES,
  type HeaderClockConfig,
  type HeaderElementConfig,
  type HeaderElementType,
  type HeaderMenuConfig,
  type HeaderPosition,
  type HeaderStatusIconConfig,
  type HeaderTimersConfig,
  type HeaderViewAssistIconsConfig,
  type HeaderWeatherConfig,
} from './types';

/**
 * Everything the card and editor need to know about one kind of header element (as widget
 * definitions do for widgets). Rendering lives in `header.ts`.
 */
export interface HeaderElementDefinition<C extends HeaderElementConfig = HeaderElementConfig> {
  type: C['type'];
  /** MDI path for the editor list; status icons show their own icon instead. */
  icon: string;
  /** Option values used when not set (always including `position`). */
  defaults: Partial<C>;
  /** Inserted by "Add element". */
  stub: C;
  /**
   * The element's own options, before the shared position (and tap action) fields. `t` is scoped
   * to `editor.header`.
   */
  schema(t: Translate, config: C): HaFormSchema[];
  /** `ui_action` default shown in the editor, or false for elements without a tap action. */
  tapAction: string | false;
  /** Drop options that no longer apply; the editor calls it before stripping defaults. */
  normalize?(config: C): C;
  /** Throw for invalid config; `where` is e.g. `header.elements[0] (clock)`. */
  validate?(config: C, where: string): void;
  /** Summary line for the editor list (before the position). */
  describe?(t: Translate, config: C): string | undefined;
}

const define = <C extends HeaderElementConfig>(definition: HeaderElementDefinition<C>) =>
  definition as unknown as HeaderElementDefinition;

const weather = define<HeaderWeatherConfig>({
  type: 'weather',
  icon: mdiWeatherPartlyCloudy,
  defaults: { position: 'left', tap_action: { action: 'more-info' } },
  stub: { type: 'weather' },
  tapAction: 'more-info',
  schema: () => [{ name: 'entity', selector: { entity: { filter: { domain: 'weather' } } } }],
  describe: (t, config) => config.entity || t('device_weather_entity'),
});

const clock = define<HeaderClockConfig>({
  type: 'clock',
  icon: mdiClockOutline,
  defaults: {
    position: 'center',
    show_seconds: false,
    tap_action: { action: 'none' },
  },
  stub: { type: 'clock' },
  tapAction: 'none',
  // 12/24 hour always follows the device / HA (like the clock widget): an old option is dropped.
  normalize(config) {
    const next = { ...config };
    delete (next as { time_format?: unknown }).time_format;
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
  defaults: { position: 'center', count: 2, show_name: false },
  stub: { type: 'timers' },
  // Unset = the View Assist timers view (see HeaderTimers._action).
  tapAction: 'navigate',
  schema: () => [
    {
      name: '',
      type: 'grid',
      schema: [
        { name: 'count', selector: { number: { min: 1, max: MAX_TIMERS, step: 1, mode: 'box' } } },
        { name: 'show_name', selector: { boolean: {} } },
      ],
    },
  ],
  validate(config, where) {
    const count = config.count;
    if (count !== undefined && (!Number.isInteger(count) || count < 1 || count > MAX_TIMERS)) {
      throw new Error(`${where}: count must be between 1 and ${MAX_TIMERS}`);
    }
  },
});

const statusIcon = define<HeaderStatusIconConfig>({
  type: 'status_icon',
  icon: '',
  defaults: { position: 'right', tap_action: { action: 'none' } },
  // A working example: shown while the microphone is muted.
  stub: { type: 'status_icon', icon: 'mdi:microphone-off', attribute: 'muted' },
  tapAction: 'none',
  schema: () => [
    {
      name: '',
      type: 'grid',
      schema: [
        { name: 'icon', required: true, selector: { icon: {} } },
        { name: 'name', selector: { text: {} } },
      ],
    },
    {
      name: 'attribute',
      required: true,
      selector: {
        select: { mode: 'dropdown', custom_value: true, options: [...STATUS_ATTRIBUTES] },
      },
    },
    {
      name: '',
      type: 'grid',
      schema: [
        { name: 'state', selector: { text: {} } },
        { name: 'state_not', selector: { text: {} } },
      ],
    },
    { name: 'color', selector: { ui_color: {} } },
  ],
  validate(config, where) {
    if (typeof config.icon !== 'string' || typeof config.attribute !== 'string') {
      throw new Error(`${where}: icon and attribute are required`);
    }
  },
  describe(_t, config) {
    const condition =
      config.state !== undefined
        ? `= ${String(config.state)}`
        : config.state_not !== undefined
          ? `≠ ${String(config.state_not)}`
          : '';
    return [config.name, `${config.attribute} ${condition}`.trim()].filter(Boolean).join(' · ');
  },
});

const viewAssistIcons = define<HeaderViewAssistIconsConfig>({
  type: 'view_assist_icons',
  icon: mdiDotsHorizontalCircleOutline,
  defaults: { position: 'right', show_menu: true },
  stub: { type: 'view_assist_icons' },
  tapAction: false,
  schema: () => [{ name: 'show_menu', selector: { boolean: {} } }],
});

/** How much of the card's width the menu panel covers by default (%). */
export const MENU_WIDTH_DEFAULT = 30;

const menu = define<HeaderMenuConfig>({
  type: 'menu',
  icon: mdiMenu,
  defaults: { position: 'right', transparency: 0, width: MENU_WIDTH_DEFAULT },
  stub: { type: 'menu' },
  tapAction: false,
  schema: () => [
    { name: 'name', selector: { text: {} } },
    {
      name: 'width',
      selector: {
        number: { min: 0, max: 100, step: 5, mode: 'slider', unit_of_measurement: '%' },
      },
    },
    { name: 'transparency', selector: transparencySelector },
  ],
  validate(config, where) {
    if (config.name !== undefined && typeof config.name !== 'string') {
      throw new Error(`${where}: name must be text`);
    }
    validateTransparency(where, config.transparency);
    const width: unknown = config.width;
    if (width !== undefined && (typeof width !== 'number' || !(width >= 0 && width <= 100))) {
      throw new Error(`${where}: width must be a number from 0 to 100`);
    }
  },
  describe: (_t, config) => config.name || undefined,
});

/** In "Add element" order. */
const HEADER_ELEMENT_LIST: HeaderElementDefinition[] = [
  weather,
  clock,
  timers,
  statusIcon,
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
): HaFormSchema[] {
  return [
    ...definition.schema(t, config),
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
