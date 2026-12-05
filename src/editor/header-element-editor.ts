import { html, LitElement, nothing } from 'lit';
import { property } from 'lit/decorators.js';
import { getHeaderElement, headerElementSchema } from '../header/elements';
import type { HeaderElementConfig } from '../header/types';
import { localize, scopedLocalize, tryLocalize } from '../localize/localize';
import type { HaFormSchema, HomeAssistant } from '../types/ha';
import { stripDefaults } from '../utils/config';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';
import './events';
import { groupStyles } from './groups';
import { editorStyles } from './styles';
import { renderSubEditorHeader, subEditorHeaderStyles } from './sub-editor-header';

/**
 * Options for one header element: its own fields from the element definition, then position and
 * (where it has one) tap action. Emits `header-element-changed` and `go-back`.
 */
export class HeaderElementEditor extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public config!: HeaderElementConfig;

  protected override render() {
    const definition = this.config && getHeaderElement(this.config.type);
    if (!this.hass || !definition) return nothing;
    const t = scopedLocalize(this.hass, 'editor.header');
    const data = { ...definition.defaults, ...this.config } as HeaderElementConfig;
    const icon =
      this.config.type === 'status_icon' ? { name: this.config.icon } : { path: definition.icon };
    // Two panels: the element's own options, then where it sits and what a tap does.
    const all = headerElementSchema(definition, t, data);
    const own = definition.schema(t, data);
    const placement = all.slice(own.length);
    const form = (schema: readonly HaFormSchema[]) => html`
      <ha-form
        .hass=${this.hass}
        .data=${data}
        .schema=${schema}
        .computeLabel=${this._computeLabel}
        .computeHelper=${this._computeHelper}
        @value-changed=${this._valueChanged}
      ></ha-form>
    `;
    return html`
      ${renderSubEditorHeader(this, this.hass, t(`element_types.${this.config.type}`), icon)}
      ${
        own.length
          ? html`<div class="group" id="group-options">
              <div class="group-title">${localize(this.hass, 'editor.item_options')}</div>
              ${form(own)}
            </div>`
          : nothing
      }
      <div class="group" id="group-placement">
        <div class="group-title">
          ${t(definition.tapAction ? 'sections.position_action' : 'sections.position')}
        </div>
        ${form(placement)}
      </div>
    `;
  }

  private _computeLabel = (schema: HaFormSchema): string =>
    localize(this.hass, `editor.header.fields.${schema.name}`);

  private _computeHelper = (schema: HaFormSchema): string | undefined =>
    tryLocalize(this.hass, `editor.header.helpers.${schema.name}`);

  private _valueChanged(ev: CustomEvent<{ value: HeaderElementConfig }>): void {
    ev.stopPropagation();
    const definition = getHeaderElement(this.config.type);
    if (!definition) return;
    // Write only what differs from the defaults so YAML stays minimal; always keep `type`.
    const value = definition.normalize ? definition.normalize(ev.detail.value) : ev.detail.value;
    const config = {
      ...stripDefaults(value, definition.defaults),
      type: definition.type,
    } as HeaderElementConfig;
    fireEvent(this, 'header-element-changed', { config });
  }

  static override styles = [editorStyles, groupStyles, subEditorHeaderStyles];
}

safeDefine('va-card-header-element-editor', HeaderElementEditor);
