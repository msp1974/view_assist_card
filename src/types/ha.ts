/**
 * Minimal Home Assistant frontend types.
 *
 * These mirror the shapes used by the HA frontend (home-assistant/frontend, src/types.ts and
 * src/panels/lovelace/types.ts). Only what this card needs is declared - extend as required rather
 * than pulling in the stale `custom-card-helpers` package.
 */
import type {
  Connection,
  HassConfig,
  HassEntities,
  HassEntity,
  HassServices,
  MessageBase,
} from 'home-assistant-js-websocket';

export type { HassEntity };

export interface FrontendLocaleData {
  language: string;
  number_format: string;
  time_format: string;
  date_format: string;
  time_zone?: 'local' | 'server';
}

export interface Themes {
  default_theme: string;
  darkMode: boolean;
  themes: Record<string, Record<string, string>>;
}

export interface HomeAssistant {
  connection: Connection;
  connected: boolean;
  states: HassEntities;
  services: HassServices;
  config: HassConfig;
  themes: Themes;
  selectedTheme: { theme: string; dark?: boolean } | null;
  language: string;
  locale: FrontendLocaleData;
  user?: { id: string; name: string; is_admin: boolean; is_owner: boolean };
  localize: (key: string, values?: Record<string, string | number>) => string;
  formatEntityState: (stateObj: HassEntity, state?: string) => string;
  formatEntityAttributeValue: (stateObj: HassEntity, attribute: string, value?: unknown) => string;
  formatEntityAttributeName: (stateObj: HassEntity, attribute: string) => string;
  callService: (
    domain: string,
    service: string,
    serviceData?: Record<string, unknown>,
    target?: Record<string, unknown>,
  ) => Promise<unknown>;
  callWS: <T>(msg: MessageBase) => Promise<T>;
  /** Sidebar panels by url path; dashboards have `component_name: 'lovelace'`. */
  panels?: Record<string, PanelInfo>;
  /** Url path of the panel being shown, e.g. `lovelace` or `view-assist`. */
  panelUrl?: string;
}

/** src/types.ts PanelInfo (subset). */
export interface PanelInfo {
  component_name: string;
  url_path: string;
  title?: string | null;
  icon?: string | null;
}

/* ---------- Actions (mirrors src/data/lovelace/config/action.ts) ---------- */

export interface BaseActionConfig {
  action: string;
  confirmation?: boolean | { text?: string };
}

export interface MoreInfoActionConfig extends BaseActionConfig {
  action: 'more-info';
  entity?: string;
}

export interface ToggleActionConfig extends BaseActionConfig {
  action: 'toggle';
}

export interface NavigateActionConfig extends BaseActionConfig {
  action: 'navigate';
  navigation_path: string;
}

export interface UrlActionConfig extends BaseActionConfig {
  action: 'url';
  url_path: string;
}

export interface PerformActionConfig extends BaseActionConfig {
  action: 'perform-action' | 'call-service';
  perform_action?: string;
  service?: string;
  data?: Record<string, unknown>;
  target?: Record<string, unknown>;
}

export interface NoActionConfig extends BaseActionConfig {
  action: 'none';
}

export type ActionConfig =
  | MoreInfoActionConfig
  | ToggleActionConfig
  | NavigateActionConfig
  | UrlActionConfig
  | PerformActionConfig
  | NoActionConfig;

/* ---------- Lovelace card contracts (mirrors src/panels/lovelace/types.ts) ---------- */

export interface LovelaceCardConfig {
  type: string;
  [key: string]: unknown;
}

/* ---------- Dashboard config (mirrors src/data/lovelace/config/*.ts, subset) ---------- */

export interface LovelaceSectionConfig {
  type?: string;
  cards?: LovelaceCardConfig[];
  /** Section width in view columns (the UI's section width, up to "full width"). */
  column_span?: number;
  /** Section height in view rows. */
  row_span?: number;
}

export interface LovelaceViewConfig {
  type?: string;
  title?: string;
  path?: string;
  icon?: string;
  cards?: LovelaceCardConfig[];
  sections?: LovelaceSectionConfig[];
  max_columns?: number;
  /** Generated views (e.g. the default "areas" dashboard) have no cards until generated. */
  strategy?: Record<string, unknown>;
}

/** `lovelace/config` result: a dashboard with views, or a strategy-generated one. */
export interface LovelaceDashboardConfig {
  views?: LovelaceViewConfig[];
  strategy?: Record<string, unknown>;
}

export interface LovelaceGridOptions {
  columns?: number | 'full';
  rows?: number | 'auto';
  min_columns?: number;
  max_columns?: number;
  min_rows?: number;
  max_rows?: number;
}

export interface LovelaceCard extends HTMLElement {
  hass?: HomeAssistant;
  preview?: boolean;
  layout?: string;
  setConfig(config: LovelaceCardConfig): void;
  getCardSize(): number | Promise<number>;
  getGridOptions?(): LovelaceGridOptions;
}

export interface LovelaceCardEditor extends HTMLElement {
  hass?: HomeAssistant;
  setConfig(config: LovelaceCardConfig): void;
}

export interface CustomCardEntry {
  type: string;
  name: string;
  description?: string;
  preview?: boolean;
  documentationURL?: string;
}

export interface CardHelpers {
  createCardElement(config: LovelaceCardConfig): Promise<LovelaceCard>;
}

/* ---------- ha-form schema (mirrors src/components/ha-form/types.ts) ---------- */

export interface HaFormBaseSchema {
  name: string;
  /** Not used by HA - lets our computeLabel use a precomputed label when names repeat. */
  label?: string;
  required?: boolean;
  disabled?: boolean;
  context?: Record<string, string>;
}

export interface HaFormSelectorSchema extends HaFormBaseSchema {
  selector: Record<string, unknown>;
  /**
   * Not used by HA - our widget editor shows the field as icon tiles (`iconChoice()` in
   * utils/form-sections.ts). The selector stays a valid select for ha-form.
   */
  icon_choice?: readonly IconChoiceOption[];
  /**
   * Not used by HA - for a `chooseField()`: the choice matching the saved value, shown until the
   * user picks another (the widget editor keeps that one).
   */
  choose_active?: string;
  /** The value shown (not saved) while the option isn't set, as in HA's ha-form. */
  default?: unknown;
}

/** One icon tile of an `icon_choice` field; `value` keeps its type (e.g. a boolean). */
export interface IconChoiceOption {
  value: string | number | boolean;
  label: string;
  /** MDI path. */
  icon: string;
}

export interface HaFormGridSchema extends HaFormBaseSchema {
  type: 'grid';
  column_min_width?: string;
  schema: readonly HaFormSchema[];
}

export interface HaFormExpandableSchema extends HaFormBaseSchema {
  type: 'expandable';
  title?: string;
  icon?: string;
  flatten?: boolean;
  schema: readonly HaFormSchema[];
}

export type HaFormSchema = HaFormSelectorSchema | HaFormGridSchema | HaFormExpandableSchema;

/* ---------- Event + global declarations ---------- */

declare global {
  interface Window {
    customCards?: CustomCardEntry[];
    loadCardHelpers?: () => Promise<CardHelpers>;
  }

  interface HASSDomEvents {
    'config-changed': { config: LovelaceCardConfig };
    'hass-action': { config: Record<string, unknown>; action: 'tap' | 'hold' | 'double_tap' };
  }
}
