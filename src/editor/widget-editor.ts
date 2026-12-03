import { html, LitElement, nothing } from 'lit';
import { property, state } from 'lit/decorators.js';
import { localize, scopedLocalize, tryLocalize } from '../localize/localize';
import type { HaFormSchema, HomeAssistant } from '../types/ha';
import { stripDefaults } from '../utils/config';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';
import { getWidget, type WidgetConfig } from '../widgets';
import type { LayoutConfig, LayoutDefinition } from '../layouts';
import './events';
import { activeItemTab, renderItemTabs, renderPlacement, type ItemTab } from './placement';
import { editorStyles } from './styles';
import { renderSubEditorHeader, subEditorHeaderStyles } from './sub-editor-header';

/**
 * Options for one widget - the equivalent of HA's sub-element editor (back arrow + form).
 * The form is built from the widget definition's schema. Emits `widget-config-changed` and `go-back`.
 */
export class WidgetEditor extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public config!: WidgetConfig;

  /** Slots of the active layout; a position picker is shown only when there is a choice. */
  @property({ attribute: false }) public slots: readonly string[] = [];

  /** Active layout (with defaults), for its item placement fields (e.g. grid box and size). */
  @property({ attribute: false }) public layoutDef?: LayoutDefinition;

  @property({ attribute: false }) public layout?: LayoutConfig;

  @state() private _tab: ItemTab = 'options';

  protected override render() {
    const definition = this.config && getWidget(this.config.type);
    if (!this.hass || !definition) return nothing;

    const t = scopedLocalize(this.hass, `widgets.${definition.type}`);
    const tab = activeItemTab(this.layoutDef, this._tab);
    const data = { ...definition.defaults, ...this.config };
    const schema: HaFormSchema[] = [
      ...(this.slots.length > 1
        ? [{ name: 'slot', selector: { select: { mode: 'dropdown', options: [...this.slots] } } }]
        : []),
      ...definition.schema(t, data, scopedLocalize(this.hass, 'common')),
    ];

    return html`
      ${renderSubEditorHeader(this, this.hass, t('name'), { path: definition.icon })}
      ${renderItemTabs(this.hass, this.layoutDef, tab, (next) => (this._tab = next))}
      ${
        tab === 'position'
          ? renderPlacement(this.hass, this.layoutDef, this.layout, this.config, (config) =>
              fireEvent(this, 'widget-config-changed', { config }),
            )
          : nothing
      }
      <ha-form
        ?hidden=${tab !== 'options'}
        .hass=${this.hass}
        .data=${data}
        .schema=${schema}
        .computeLabel=${this._computeLabel}
        .computeHelper=${this._computeHelper}
        @value-changed=${this._valueChanged}
      ></ha-form>
    `;
  }

  private _computeLabel = (schema: HaFormSchema): string =>
    schema.name === 'slot'
      ? localize(this.hass, 'editor.slot')
      : localize(this.hass, `widgets.${this.config.type}.fields.${schema.name}`);

  private _computeHelper = (schema: HaFormSchema): string | undefined =>
    tryLocalize(this.hass, `widgets.${this.config.type}.helpers.${schema.name}`);

  private _valueChanged(ev: CustomEvent<{ value: WidgetConfig }>): void {
    ev.stopPropagation();
    const definition = getWidget(this.config.type);
    if (!definition) return;
    // Write only what differs from the defaults so YAML stays minimal; always keep `type`.
    const value = definition.normalize?.(ev.detail.value) ?? ev.detail.value;
    const config = {
      ...stripDefaults(value, definition.defaults),
      type: definition.type,
    };
    fireEvent(this, 'widget-config-changed', { config });
  }

  static override styles = [editorStyles, subEditorHeaderStyles];
}

safeDefine('va-card-widget-editor', WidgetEditor);
