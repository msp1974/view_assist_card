import { mdiSizeL, mdiSizeM, mdiSizeS, mdiSizeXl } from '@mdi/js';
import { css, html, LitElement, nothing } from 'lit';
import { property } from 'lit/decorators.js';
import { headerElements, setHeaderElement } from '../header/config';
import { getHeaderElement } from '../header/elements';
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
import './events';
import type { ListItem } from './item-list';
import { groupStyles } from './groups';
import './icon-radio';
import { editorStyles } from './styles';

const HEIGHT_ICONS: Record<HeaderHeight, string> = {
  small: mdiSizeS,
  default: mdiSizeM,
  large: mdiSizeL,
  x_large: mdiSizeXl,
};

/**
 * Header tab of the card editor: show toggle, then every header element (weather, clock, timers,
 * status icons, menu) in their fixed order, each with a show switch, opened to change it.
 * Emits `header-changed` and `edit-header-element`.
 */
export class HeaderEditor extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public header?: HeaderConfig;

  private get _shown(): boolean {
    return !!this.header && this.header.show !== false;
  }

  /** Every element, in order, as set under its key. */
  private get _elements(): HeaderElementConfig[] {
    return headerElements(this.header);
  }

  /** Whether an element shows: its `show`, else its default (weather off, the rest on). */
  private _isShown(element: HeaderElementConfig): boolean {
    return (element.show ?? getHeaderElement(element.type)?.defaults.show) !== false;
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
          fixed
          .hass=${this.hass}
          .items=${this._elements.map((element) => this._toItem(element))}
          @item-toggled=${(ev: CustomEvent<{ index: number; shown: boolean }>) =>
            this._toggleElement(ev.detail.index, ev.detail.shown)}
          @item-edit=${(ev: CustomEvent<{ index: number }>) =>
            fireEvent(this, 'edit-header-element', { index: ev.detail.index })}
        ></va-card-item-list>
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
      iconPath: definition.icon,
      shown: this._isShown(element),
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
      // Turning on: keep the options set before hiding, or start with the defaults (`{}`).
      this._emit({ ...this.header, show: undefined });
      return;
    }
    // Hiding keeps the options (show: false) unless no element is shown.
    const kept = this._elements.some((element) => this._isShown(element));
    this._emit(kept ? { ...this.header, show: false } : undefined);
  }

  /** `show` is written only where it differs from the element's default. */
  private _toggleElement(index: number, shown: boolean): void {
    const element = this._elements[index];
    if (!element) return;
    this._emit(setHeaderElement(this.header ?? {}, { ...element, show: shown }));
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
