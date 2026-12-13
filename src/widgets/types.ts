import type { Translate } from '../localize/localize';
import type { HaFormSchema, HomeAssistant } from '../types/ha';

/** One entry of the card's `widgets:` list. */
export interface WidgetConfig {
  type: string;
  /** Layout slot to render in. Falls back to the layout's first slot. */
  slot?: string;
  /**
   * Where the item sits in layouts that position items (e.g. grid: box and size). The shape is
   * defined by the layout's `placement`; other layouts ignore it.
   */
  placement?: Record<string, unknown>;
  [key: string]: unknown;
}

/**
 * Everything the card and editor need to know about a widget. One definition per file in
 * `src/widgets/`, registered in `src/widgets/index.ts`.
 *
 * Methods (not arrow properties) are used deliberately so definitions with narrower config types
 * can live in the shared registry.
 */
export interface WidgetDefinition<C extends WidgetConfig = WidgetConfig> {
  type: C['type'];
  /** Custom element tag that renders the widget. */
  element: string;
  /** MDI icon path (from @mdi/js), shown in the editor. */
  icon: string;
  /** Option values used when not set in config. */
  defaults: Partial<C>;
  /** Config inserted when the widget is added in the editor. */
  stub: C;
  /**
   * ha-form schema for the widget's options. May depend on current config (conditional fields).
   * `t` is scoped to `widgets.<type>`, `common` to the shared `common.*` strings; `hass` (when
   * the editor has it) is for labels that show live values, such as an example date.
   */
  schema(t: Translate, config: C, common: Translate, hass?: HomeAssistant): readonly HaFormSchema[];
  /**
   * Drop options that no longer apply to the current choices (e.g. hidden by a conditional
   * schema). The editor calls it on every change, before stripping defaults.
   */
  normalize?(config: C): C;
  /** Throw an Error for invalid config. Called from the card's setConfig. */
  validate?(config: C): void;
  /**
   * Tag of an extra editor element shown as a panel after the schema's (e.g. a list of cards).
   * It gets `hass`, `lovelace` and `config` (defaults applied) and fires `widget-config-changed`
   * with the whole new config.
   */
  editorElement?: string;
  /** One-line summary for the editor's widget list. */
  describe?(t: Translate, config: C): string;
}
