import { css, html, LitElement, nothing } from 'lit';
import { property, state } from 'lit/decorators.js';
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
import './events';
import { moveItem, type ListItem } from './item-list';
import { editorStyles } from './styles';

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

  /** Bound to the "Add element" picker; replaced with a fresh object to reset it after each add. */
  @state() private _addData: { type?: string } = {};

  private get _shown(): boolean {
    return !!this.header && this.header.show !== false;
  }

  private get _elements(): HeaderElementConfig[] {
    return Array.isArray(this.header?.elements) ? this.header.elements : [];
  }

  protected override render() {
    if (!this.hass) return nothing;
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${{ show: this._shown }}
        .schema=${[{ name: 'show', selector: { boolean: {} } }]}
        .computeLabel=${() => this._t('fields.show_header')}
        @value-changed=${this._showChanged}
      ></ha-form>
      ${this._shown ? html`${this._renderOptions()} ${this._renderElements()}` : nothing}
    `;
  }

  /**
   * Size and overlay side by side. Our own grid (one ha-form per cell) rather than ha-form's
   * `grid` type, so the columns get a proper gap and the toggle is centred against the dropdown
   * instead of sitting at its top edge. It falls back to one column in a narrow editor.
   */
  private _renderOptions() {
    const heightField: HaFormSchema = {
      name: 'height',
      selector: {
        select: {
          mode: 'dropdown',
          options: HEADER_HEIGHTS.map((value) => ({ value, label: this._t(`heights.${value}`) })),
        },
      },
    };
    const cell = (field: HaFormSchema, value: unknown) => html`
      <ha-form
        .hass=${this.hass}
        .data=${{ [field.name]: value }}
        .schema=${[field]}
        .computeLabel=${(schema: HaFormSchema) => this._t(`fields.${schema.name}`)}
        .computeHelper=${(schema: HaFormSchema) =>
          tryLocalize(this.hass, `editor.header.helpers.${schema.name}`)}
        @value-changed=${this._optionChanged}
      ></ha-form>
    `;
    return html`
      <div class="options">
        ${cell(heightField, this.header?.height ?? 'default')}
        ${cell({ name: 'overlay', selector: { boolean: {} } }, this.header?.overlay ?? false)}
      </div>
    `;
  }

  private _renderElements() {
    return html`
      <div class="subsection-title">${this._t('elements')}</div>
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
      <ha-form
        class="add"
        .hass=${this.hass}
        .data=${this._addData}
        .schema=${this._addSchema()}
        .computeLabel=${() => this._t('add_element')}
        @value-changed=${this._addElement}
      ></ha-form>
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

  private _addSchema(): readonly HaFormSchema[] {
    return [
      {
        name: 'type',
        selector: {
          select: {
            mode: 'dropdown',
            options: headerElementList().map((definition) => ({
              value: definition.type,
              label: this._t(`element_types.${definition.type}`),
            })),
          },
        },
      },
    ];
  }

  private _t(key: string): string {
    return localize(this.hass, `editor.header.${key}`);
  }

  private _optionChanged(
    ev: CustomEvent<{ value: { height?: HeaderHeight; overlay?: boolean } }>,
  ): void {
    ev.stopPropagation();
    const header: HeaderConfig = { ...this.header, ...ev.detail.value };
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

  private _addElement(ev: CustomEvent<{ value: { type?: string } }>): void {
    ev.stopPropagation();
    const definition = ev.detail.value.type ? getHeaderElement(ev.detail.value.type) : undefined;
    this._addData = {};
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
    css`
      .options {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
        gap: 8px 24px;
        align-items: center;
        margin-top: 16px;
      }
      .subsection-title {
        margin: 24px 0 8px;
        font-weight: var(--ha-font-weight-medium, 500);
      }
      va-card-item-list {
        display: block;
      }
      .add {
        display: block;
        margin-top: 8px;
      }
    `,
  ];
}

safeDefine('va-card-header-editor', HeaderEditor);
