import { css, html, LitElement, nothing } from 'lit';
import { property, query } from 'lit/decorators.js';
import { localize, scopedLocalize } from '../localize/localize';
import type { HomeAssistant, LovelaceCardConfig } from '../types/ha';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';
import { getWidget, widgetList, type WidgetConfig } from '../widgets';
import { CARD_ITEM_TYPE } from '../widgets/card';
import './add-picker';
import './card-picker-dialog';
import type { CardPickerDialog } from './card-picker-dialog';
import './confirm-dialog';
import type { ConfirmDialog } from './confirm-dialog';
import './events';
import { moveItem, type ListItem } from './item-list';
import { editorStyles } from './styles';

/**
 * The card's list of widgets and embedded HA cards: reorder, remove, open an item's options, and
 * add new ones (the add button lists every widget type plus "Home Assistant card").
 * Emits `widgets-changed` with a new array, and `edit-widget` with the index to open.
 */
export class WidgetListEditor extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public widgets: WidgetConfig[] = [];

  /** Lovelace context from HA, for the card picker's suggestions. */
  @property({ attribute: false }) public lovelace?: unknown;

  @query('va-card-picker-dialog') private _cardDialog?: CardPickerDialog;

  @query('va-card-confirm-dialog') private _confirm?: ConfirmDialog;

  protected override render() {
    if (!this.hass) return nothing;

    return html`
      <va-card-item-list
        .hass=${this.hass}
        .items=${this.widgets.map((widget) => this._toItem(widget))}
        .emptyText=${localize(this.hass, 'editor.no_widgets')}
        @item-moved=${(ev: CustomEvent<{ from: number; to: number }>) =>
          this._changed(moveItem(this.widgets, ev.detail.from, ev.detail.to))}
        @item-removed=${(ev: CustomEvent<{ index: number }>) =>
          void this._confirmRemove(ev.detail.index)}
        @item-edit=${(ev: CustomEvent<{ index: number }>) =>
          fireEvent(this, 'edit-widget', { index: ev.detail.index })}
      ></va-card-item-list>
      <va-card-add-picker
        .label=${localize(this.hass, 'editor.add_widget')}
        .options=${widgetList().map((widget) => ({
          value: widget.type,
          label: localize(this.hass, `widgets.${widget.type}.name`),
          icon: widget.icon,
        }))}
        @add-picked=${(ev: CustomEvent<{ value: string }>) => this._addWidget(ev.detail.value)}
      ></va-card-add-picker>
      <va-card-confirm-dialog></va-card-confirm-dialog>
      <va-card-picker-dialog
        .hass=${this.hass}
        .lovelace=${this.lovelace}
        @card-picked=${(ev: CustomEvent<{ config: LovelaceCardConfig }>) =>
          this._addCard(ev.detail.config)}
      ></va-card-picker-dialog>
    `;
  }

  private _toItem(widget: WidgetConfig): ListItem {
    const definition = getWidget(widget.type);
    if (!definition) {
      return {
        name: widget.type,
        description: localize(this.hass, 'card.unknown_widget', { type: widget.type }),
        editable: false,
      };
    }
    const t = scopedLocalize(this.hass, `widgets.${widget.type}`);
    return {
      name: t('name'),
      description: definition.describe?.(t, { ...definition.defaults, ...widget }),
      iconPath: definition.icon,
    };
  }

  private _addWidget(type: string): void {
    // A Home Assistant card is chosen first, in HA's card picker in the "Add card" window.
    if (type === CARD_ITEM_TYPE) {
      void this._cardDialog?.open();
      return;
    }
    const definition = getWidget(type);
    if (!definition) return;
    const widgets = [...this.widgets, { ...definition.stub }];
    this._changed(widgets);
    fireEvent(this, 'edit-widget', { index: widgets.length - 1 });
  }

  /** The card picked in the "Add card" window: added, and its editor opened. */
  private _addCard(card: LovelaceCardConfig): void {
    const widgets = [...this.widgets, { type: CARD_ITEM_TYPE, card }];
    this._changed(widgets);
    fireEvent(this, 'edit-widget', { index: widgets.length - 1 });
  }

  /** Asks before removing a widget or card (its options go with it). */
  private async _confirmRemove(index: number): Promise<void> {
    const widget = this.widgets[index];
    if (!widget) return;
    const t = (key: string, values?: Record<string, string>) =>
      localize(this.hass, `editor.confirm.${key}`, values);
    const confirmed = await this._confirm?.ask({
      title: t('remove_item_title', { name: this._toItem(widget).name }),
      message: t('remove_item'),
      confirm: t('remove'),
      cancel: t('cancel'),
    });
    if (confirmed) this._changed(this.widgets.filter((_, i) => i !== index));
  }

  private _changed(widgets: WidgetConfig[]): void {
    fireEvent(this, 'widgets-changed', { widgets });
  }

  static override styles = [
    editorStyles,
    css`
      va-card-item-list {
        display: block;
      }
    `,
  ];
}

safeDefine('va-card-widget-list', WidgetListEditor);
