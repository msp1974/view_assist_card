import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { property } from 'lit/decorators.js';
import { html as staticHtml, unsafeStatic } from 'lit/static-html.js';
import { localize, scopedLocalize, tryLocalize } from '../localize/localize';
import type { HaFormSchema, HomeAssistant } from '../types/ha';
import { stripDefaults } from '../utils/config';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';
import { getWidget, type WidgetConfig } from '../widgets';
import type { LayoutConfig, LayoutDefinition } from '../layouts';
import './events';
import {
  chooseActiveOf,
  flattenFormSections,
  iconChoiceOf,
  splitFormSections,
} from '../utils/form-sections';
import { groupStyles } from './groups';
import './icon-radio';
import { placementStyles, renderLayoutPanel } from './placement';
import { editorStyles } from './styles';
import { renderSubEditorHeader, subEditorHeaderStyles } from './sub-editor-header';

/**
 * Options for one widget - the equivalent of HA's sub-element editor (back arrow + options).
 * Built from the widget definition's schema: each `formSection()` is a panel (title and help from
 * `widgets.<type>.sections.<name>`), fields outside a section go in an "Options" panel, and in a
 * layout that places items, a last panel sets its position. Emits `widget-config-changed` and
 * `go-back`.
 */
export class WidgetEditor extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public config!: WidgetConfig;

  /** Slots of the active layout; a position picker is shown only when there is a choice. */
  @property({ attribute: false }) public slots: readonly string[] = [];

  /** Active layout (with defaults), for its item placement fields (e.g. grid box and size). */
  @property({ attribute: false }) public layoutDef?: LayoutDefinition;

  @property({ attribute: false }) public layout?: LayoutConfig;

  /** Every item in the layout, and this one's index (for placing it among them). */
  @property({ attribute: false }) public widgets: WidgetConfig[] = [];

  @property({ attribute: false }) public index = 0;

  /** Lovelace context from HA, for a definition's `editorElement` (e.g. HA's card picker). */
  @property({ attribute: false }) public lovelace?: unknown;

  /**
   * The way picked in each `chooseField()` (HA's `choose` selector), which isn't saved: until
   * one is picked, the definition's `choose_active` (matching the saved value) is shown, so
   * reopening an item shows the right way.
   *
   * Deliberately not reactive: a pick always goes out as a config change, and the new config
   * coming back re-renders with it. A render of its own would come first, with the config this
   * editor still has, handing every field its previous value: HA's code editor then replaces its
   * text with it (cursor to the start) and reports that as a change, undoing the edit.
   */
  private _chosen: Record<string, string> = {};

  /** The current schema's `chooseField()`s and the way each shows. */
  private _chooseFields = new Map<string, string>();

  protected override willUpdate(changedProps: PropertyValues<this>): void {
    // Another item opened in this editor: its choices come from its own options.
    const previous = changedProps.get('config') as WidgetConfig | undefined;
    if (
      changedProps.has('index') ||
      (changedProps.has('config') && previous && previous.type !== this.config?.type)
    ) {
      this._chosen = {};
    }
  }

  protected override render() {
    const definition = this.config && getWidget(this.config.type);
    if (!this.hass || !definition) return nothing;

    const t = scopedLocalize(this.hass, `widgets.${definition.type}`);
    const data = { ...definition.defaults, ...this.config };
    const schema = definition.schema(t, data, scopedLocalize(this.hass, 'common'), this.hass);
    this._chooseFields = new Map();
    for (const field of flattenFormSections(schema)) {
      const active = chooseActiveOf(field);
      if (active) this._chooseFields.set(field.name, this._chosen[field.name] ?? active);
    }
    // HA's choose selector takes `{ active_choice, [choice]: value }`; the option is plain.
    const formData: Record<string, unknown> = { ...data };
    for (const [name, active] of this._chooseFields) {
      const value = formData[name];
      formData[name] = {
        active_choice: active,
        ...(value === undefined ? {} : { [active]: value }),
      };
    }
    const groups = splitFormSections(schema);
    // A position picker only when the layout has more than one slot: in the first panel.
    if (this.slots.length > 1) {
      const slot: HaFormSchema = {
        name: 'slot',
        selector: { select: { mode: 'dropdown', options: [...this.slots] } },
      };
      if (groups.length) groups[0].schema.unshift(slot);
      else groups.push({ schema: [slot] });
    }

    const form = (schema: HaFormSchema[]) => html`
      <ha-form
        .hass=${this.hass}
        .data=${formData}
        .schema=${schema}
        .computeLabel=${this._computeLabel}
        .computeHelper=${this._computeHelper}
        .localizeValue=${this._localizeValue}
        @value-changed=${this._valueChanged}
      ></ha-form>
    `;

    // The widget's own `layout` section (e.g. horizontal alignment) joins the placement panel
    // when the layout places items; otherwise it is a panel of its own, first.
    const ownLayout =
      this.layoutDef?.placement && this.layout
        ? groups.findIndex((group) => group.name === 'layout')
        : -1;
    const layoutFields =
      ownLayout >= 0
        ? this._renderFields(groups.splice(ownLayout, 1)[0].schema, data, form)
        : undefined;

    return html`
      ${renderSubEditorHeader(this, this.hass, t('name'), { path: definition.icon })}
      ${renderLayoutPanel(
        this.hass,
        this.layoutDef,
        this.layout,
        this.config,
        (config) => fireEvent(this, 'widget-config-changed', { config }),
        { widgets: this.widgets, index: this.index },
        layoutFields,
      )}
      ${groups.map((group) => {
        const help = group.name
          ? tryLocalize(this.hass, `${this._scope}.sections.${group.name}.help`)
          : undefined;
        return html`
          <div class="group" data-section=${group.name ?? 'options'}>
            <div class="group-title">
              ${
                group.name
                  ? (tryLocalize(this.hass, `${this._scope}.sections.${group.name}.title`) ??
                    localize(this.hass, `editor.sections.${group.name}`))
                  : localize(this.hass, 'editor.item_options')
              }
            </div>
            ${help ? html`<div class="group-help">${help}</div>` : nothing}
            ${this._renderFields(group.schema, data, form)}
          </div>
        `;
      })}
      ${definition.editorElement ? this._renderEditorElement(definition.editorElement, data) : nothing}
    `;
  }

  /**
   * A definition's own editor element, in a last panel (title and help from
   * `widgets.<type>.sections.editor`). It fires `widget-config-changed` with the whole config,
   * which is stored as the form's changes are.
   */
  private _renderEditorElement(tag: string, data: WidgetConfig) {
    const help = tryLocalize(this.hass, `${this._scope}.sections.editor.help`);
    return html`
      <div class="group" data-section="editor">
        <div class="group-title">
          ${
            tryLocalize(this.hass, `${this._scope}.sections.editor.title`) ??
            localize(this.hass, 'editor.item_options')
          }
        </div>
        ${help ? html`<div class="group-help">${help}</div>` : nothing}
        ${staticHtml`<${unsafeStatic(tag)}
          class="widget-editor-element"
          .hass=${this.hass}
          .lovelace=${this.lovelace}
          .config=${data}
          @widget-config-changed=${(ev: CustomEvent<{ config: WidgetConfig }>) => {
            ev.stopPropagation();
            this._setValue(ev.detail.config);
          }}
        ></${unsafeStatic(tag)}>`}
      </div>
    `;
  }

  private get _scope(): string {
    return `widgets.${this.config.type}`;
  }

  private _computeLabel = (schema: HaFormSchema): string =>
    schema.name === 'slot'
      ? localize(this.hass, 'editor.slot')
      : localize(this.hass, `widgets.${this.config.type}.fields.${schema.name}`);

  private _computeHelper = (schema: HaFormSchema): string | undefined =>
    tryLocalize(this.hass, `widgets.${this.config.type}.helpers.${schema.name}`);

  /** Selector value labels HA asks the form for, e.g. a choose selector's buttons. */
  private _localizeValue = (key: string): string =>
    tryLocalize(this.hass, `widgets.${this.config.type}.${key}`) ?? key;

  /**
   * A panel's fields in order: `iconChoice()` fields as icon tiles, runs of other fields in an
   * ha-form between them.
   */
  private _renderFields(
    schema: HaFormSchema[],
    data: WidgetConfig,
    form: (schema: HaFormSchema[]) => unknown,
  ) {
    const parts: unknown[] = [];
    let run: HaFormSchema[] = [];
    const flush = () => {
      if (run.length) parts.push(html`<div class="fields">${form(run)}</div>`);
      run = [];
    };
    for (const field of schema) {
      const options = iconChoiceOf(field);
      if (!options) {
        run.push(field);
        continue;
      }
      flush();
      const value =
        (data as Record<string, unknown>)[field.name] ??
        ('default' in field ? field.default : undefined);
      parts.push(html`
        <va-card-icon-radio
          class="fields"
          data-name=${field.name}
          .label=${this._computeLabel(field)}
          .options=${options.map((option) => ({ ...option, value: String(option.value) }))}
          .value=${String(value ?? '')}
          @icon-radio-changed=${(ev: CustomEvent<{ value: string }>) => {
            ev.stopPropagation();
            const picked = options.find((option) => String(option.value) === ev.detail.value);
            if (picked) this._setValue({ ...data, [field.name]: picked.value });
          }}
        ></va-card-icon-radio>
      `);
    }
    flush();
    return parts;
  }

  private _valueChanged(ev: CustomEvent<{ value: WidgetConfig }>): void {
    ev.stopPropagation();
    const next = { ...ev.detail.value } as Record<string, unknown>;
    // A choose selector's `{ active_choice, [choice]: value }` back to the chosen way's value
    // (a way not used yet has none: switching clears the option); the way itself is kept here.
    let chosen: Record<string, string> | undefined;
    for (const [name, shown] of this._chooseFields) {
      const value = next[name];
      if (!value || typeof value !== 'object' || !('active_choice' in value)) continue;
      const choice = String((value as { active_choice: unknown }).active_choice);
      if (choice !== shown) chosen = { ...(chosen ?? this._chosen), [name]: choice };
      const picked = (value as Record<string, unknown>)[choice];
      if (picked === undefined) delete next[name];
      else next[name] = picked;
    }
    if (chosen) this._chosen = chosen;
    this._setValue(next as WidgetConfig);
  }

  private _setValue(next: WidgetConfig): void {
    const definition = getWidget(this.config.type);
    if (!definition) return;
    // Write only what differs from the defaults so YAML stays minimal; always keep `type`.
    const value = definition.normalize?.(next) ?? next;
    const config = {
      ...stripDefaults(value, definition.defaults),
      type: definition.type,
    };
    fireEvent(this, 'widget-config-changed', { config });
  }

  static override styles = [
    editorStyles,
    groupStyles,
    placementStyles,
    subEditorHeaderStyles,
    css`
      .fields {
        display: block;
      }
      .fields + .fields {
        margin-top: 16px;
      }
    `,
  ];
}

safeDefine('va-card-widget-editor', WidgetEditor);
