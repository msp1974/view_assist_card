import type { Translate } from '../localize/localize';
import type { HaFormSchema, HomeAssistant, LovelaceGridOptions } from '../types/ha';

/** Layout section of the card config: `layout: { type: grid, ...options }`. */
export interface LayoutConfig {
  type: string;
  [key: string]: unknown;
}

/**
 * Everything the card and editor need to know about a layout. One definition per file in
 * `src/layouts/`, registered in `src/layouts/index.ts`.
 *
 * Methods (not arrow properties) are used deliberately so definitions with narrower config types
 * can live in the shared registry.
 */
/**
 * Per-item positioning for layouts that place items themselves (e.g. grid). The card applies
 * `style()` to each item element (slotted items are direct children of the layout's container,
 * since `<slot>` is `display: contents`), so the layout still never knows which widgets it holds.
 */
export interface LayoutPlacement<C extends LayoutConfig = LayoutConfig> {
  /** Throw with a clear message for an invalid `placement` (called from `setConfig`). */
  validate(placement: unknown, item: string): void;
  /** Inline styles for an item; undefined/empty placement = automatic. */
  style(placement: Record<string, unknown> | undefined, layout: C): Record<string, string>;
  /** Item editor fields (form data from `toForm`; labels from `layouts.<type>.placement.*`). */
  schema(t: Translate, layout: C, form: Record<string, unknown>): readonly HaFormSchema[];
  /**
   * Optional choices shown as icon tiles after the fields (e.g. vertical alignment), each a form
   * value named `name` (passed to `fromForm` with the rest).
   */
  iconChoices?(
    t: Translate,
    layout: C,
  ): readonly { name: string; options: { value: string; label: string; icon: string }[] }[];
  /**
   * Optional: tag of an element that places the item interactively, shown instead of the
   * `schema` fields. It gets `hass`, `layout` (defaults applied), `widgets` (every item) and
   * `index` (this one), and fires `placement-changed` with the new placement (undefined =
   * automatic).
   */
  editorElement?: string;
  /** Stored placement -> form data. */
  toForm(placement: Record<string, unknown> | undefined, layout: C): Record<string, unknown>;
  /** Form data -> stored placement; undefined removes it (automatic placement). */
  fromForm(form: Record<string, unknown>, layout: C): Record<string, unknown> | undefined;
}

export interface LayoutDefinition<C extends LayoutConfig = LayoutConfig> {
  type: C['type'];
  /** Custom element tag that renders the layout. */
  element: string;
  /** MDI icon path (from @mdi/js). */
  icon: string;
  /** Named `<slot>`s widgets can be placed in. The first is the default. */
  slots: readonly string[];
  /** Option values used when not set in config. */
  defaults: Partial<C>;
  /** Sections-view sizing for the card while this layout is active. */
  gridOptions?: LovelaceGridOptions;
  /**
   * ha-form schema for the layout's options (the `type` field is added by the editor). `hass` is
   * there for options listed from HA itself (e.g. dashboards).
   */
  schema(t: Translate, config: C, hass?: HomeAssistant): readonly HaFormSchema[];
  /**
   * Optional: load data the schema lists (e.g. a dashboard's views). The editor calls it when the
   * layout config changes and re-renders once it resolves; `schema` reads the loaded data.
   */
  loadEditorData?(hass: HomeAssistant, config: C): Promise<unknown>;
  /** Optional: lets items choose where they sit (see LayoutPlacement). */
  placement?: LayoutPlacement<C>;
  /** Optional: throw with a clear message for invalid options (called from `setConfig`). */
  validate?(config: C): void;
  /** Optional: drop options that no longer apply (the editor calls it before saving). */
  normalize?(config: C): C;
  /**
   * Optional: tag of an extra editor element shown under the layout's form, for options ha-form
   * can't edit well. It gets `hass`, `config` (defaults applied) and the `widgets` in the
   * layout, and fires `layout-changed` with the new options.
   */
  editorElement?: string;
}
