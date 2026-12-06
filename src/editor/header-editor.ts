import { mdiCircleOutline, mdiSizeL, mdiSizeM, mdiSizeS, mdiSizeXl } from '@mdi/js';
import { css, html, LitElement, nothing } from 'lit';
import { property } from 'lit/decorators.js';
import { getHeaderElement, headerElementList } from '../header/elements';
import {
  HEADER_HEIGHTS,
  type HeaderConfig,
  type HeaderElementConfig,
  type HeaderHeight,
} from '../header/types';
import { localize, scopedLocalize, tryLocalize } from '../localize/localize';
import type { HaFormSchema, HomeAssistant } from '../types/ha';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';
import './add-picker';
import './events';
import { moveItem, type ListItem } from './item-list';
import { groupStyles } from './groups';
import './icon-radio';
import { editorStyles } from './styles';

const HEIGHT_ICONS: Record<HeaderHeight, string> = {
  small: mdiSizeS,
  default: mdiSizeM,
  large: mdiSizeL,
  x_large: mdiSizeXl,
};

/** What turning the header on adds: the weather and timers it always used to show. */
const DEFAULT_ELEMENTS = ['weather', 'timers'] as const;

/**
 * Header tab of the card editor: show toggle, then the header's elements (weather, clock, timers,
 * status icons, ...) as a list to reorder, remove, open and add to, like the widget list.
 * Emits `header-changed` and `edit-header-element`.
 */
export class HeaderEditor extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public header?: HeaderConfig;

  private get _shown(): boolean {
    return !!this.header && this.header.show !== false;
  }

  private get _elements(): HeaderElementConfig[] {
    return Array.isArray(this.header?.elements) ? this.header.elements : [];
  }

  protected override render() {
    if (!this.hass) return nothing;
    // Panels like the rest of the editor, one control per line.
    return html`
      <div class="group" id="group-header">
        <div class="group-title">${this._t('sections.header')}</div>
        <div class="group-help">${this._t('sections.header_help')}</div>
        <ha-form
          .hass=${this.hass}
          .data=${{ show: this._shown }}
          .schema=${[{ name: 'show', selector: { boolean: {} } }]}
          .computeLabel=${() => this._t('fields.show_header')}
          @value-changed=${this._showChanged}
        ></ha-form>
      </div>
      ${this._shown ? html`${this._renderOptions()} ${this._renderElements()}` : nothing}
    `;
  }

  /** Size (icon tiles), then overlay, each on its own line. */
  private _renderOptions() {
    const schema: HaFormSchema[] = [{ name: 'overlay', selector: { boolean: {} } }];
    const height = this.header?.height ?? 'default';
    return html`
      <div class="group" id="group-appearance">
        <div class="group-title">${this._t('sections.appearance')}</div>
        <va-card-icon-radio
          data-name="height"
          .label=${this._t('fields.height')}
          .options=${HEADER_HEIGHTS.map((value) => ({
            value,
            label: this._t(`heights.${value}`),
            icon: HEIGHT_ICONS[value],
          }))}
          .value=${height}
          @icon-radio-changed=${(ev: CustomEvent<{ value: string }>) => {
            ev.stopPropagation();
            this._setOptions({ height: ev.detail.value as HeaderHeight });
          }}
        ></va-card-icon-radio>
        <ha-form
          class="options"
          .hass=${this.hass}
          .data=${{ overlay: this.header?.overlay ?? false }}
          .schema=${schema}
          .computeLabel=${(field: HaFormSchema) => this._t(`fields.${field.name}`)}
          .computeHelper=${(field: HaFormSchema) =>
            tryLocalize(this.hass, `editor.header.helpers.${field.name}`)}
          @value-changed=${this._optionChanged}
        ></ha-form>
      </div>
    `;
  }

  private _renderElements() {
    return html`
      <div class="group" id="group-elements">
        <div class="group-title">${this._t('elements')}</div>
        <div class="group-help">${this._t('sections.elements_help')}</div>
        <va-card-item-list
          .hass=${this.hass}
          .items=${this._elements.map((element) => this._toItem(element))}
          .emptyText=${this._t('no_elements')}
          @item-moved=${(ev: CustomEvent<{ from: number; to: number }>) =>
            this._elementsChanged(moveItem(this._elements, ev.detail.from, ev.detail.to))}
          @item-removed=${(ev: CustomEvent<{ index: number }>) =>
            this._elementsChanged(this._elements.filter((_, i) => i !== ev.detail.index))}
          @item-edit=${(ev: CustomEvent<{ index: number }>) =>
            fireEvent(this, 'edit-header-element', { index: ev.detail.index })}
        ></va-card-item-list>
        <va-card-add-picker
          class="add"
          .label=${this._t('add_element')}
          .options=${headerElementList().map((definition) => ({
            value: definition.type,
            label: this._t(`element_types.${definition.type}`),
            // A status icon's own icon is chosen per element.
            icon: definition.icon || mdiCircleOutline,
          }))}
          @add-picked=${(ev: CustomEvent<{ value: string }>) => this._addElement(ev.detail.value)}
        ></va-card-add-picker>
      </div>
    `;
  }

  private _toItem(element: HeaderElementConfig): ListItem {
    const definition = getHeaderElement(element.type);
    if (!definition) {
      return {
        name: String(element.type),
        description: localize(this.hass, 'card.unknown_widget', { type: String(element.type) }),
        editable: false,
      };
    }
    const t = scopedLocalize(this.hass, 'editor.header');
    const config = { ...definition.defaults, ...element } as HeaderElementConfig;
    const description = [
      definition.describe?.(t, config),
      t(`positions.${config.position ?? 'left'}`),
    ]
      .filter(Boolean)
      .join(' · ');
    return {
      name: t(`element_types.${element.type}`),
      description,
      ...(element.type === 'status_icon' ? { icon: element.icon } : { iconPath: definition.icon }),
    };
  }

  private _t(key: string): string {
    return localize(this.hass, `editor.header.${key}`);
  }

  private _optionChanged(ev: CustomEvent<{ value: { overlay?: boolean } }>): void {
    ev.stopPropagation();
    this._setOptions(ev.detail.value);
  }

  private _setOptions(options: { height?: HeaderHeight; overlay?: boolean }): void {
    const header: HeaderConfig = { ...this.header, ...options };
    // Defaults (default size, not overlaid) are left out so the YAML stays minimal.
    if (!header.height || header.height === 'default') delete header.height;
    if (!header.overlay) delete header.overlay;
    this._emit(header);
  }

  private _showChanged(ev: CustomEvent<{ value: { show?: boolean } }>): void {
    ev.stopPropagation();
    if (ev.detail.value.show) {
      // Turning on: keep the elements set before hiding, or start with weather and timers.
      const elements = this._elements.length
        ? this._elements
        : DEFAULT_ELEMENTS.map((type) => ({ ...getHeaderElement(type)!.stub }));
      this._emit({ ...this.header, show: undefined, elements });
      return;
    }
    // Hiding keeps the elements (show: false) unless there is nothing worth keeping.
    this._emit(this._elements.length ? { ...this.header, show: false } : undefined);
  }

  private _addElement(type: string): void {
    const definition = getHeaderElement(type);
    if (!definition) return;
    const elements = [...this._elements, { ...definition.stub }];
    this._elementsChanged(elements);
    fireEvent(this, 'edit-header-element', { index: elements.length - 1 });
  }

  private _elementsChanged(elements: HeaderElementConfig[]): void {
    this._emit({ ...this.header, elements });
  }

  private _emit(header: HeaderConfig | undefined): void {
    if (header && header.show === undefined) delete header.show;
    fireEvent(this, 'header-changed', { header });
  }

  static override styles = [
    editorStyles,
    groupStyles,
    css`
      va-card-item-list {
        display: block;
      }
    `,
  ];
}

safeDefine('va-card-header-editor', HeaderEditor);
