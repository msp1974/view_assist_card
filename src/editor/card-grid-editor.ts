import {
  mdiArrowLeft,
  mdiCardOutline,
  mdiCodeBraces,
  mdiListBoxOutline,
  mdiPlus,
  mdiSwapHorizontal,
} from '@mdi/js';
import { css, html, LitElement, nothing } from 'lit';
import { property, query, state } from 'lit/decorators.js';
import { localize } from '../localize/localize';
import type { HomeAssistant, LovelaceCardConfig } from '../types/ha';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';
import { isWholePlaceholder } from '../viewassist/placeholders';
import { cardTypeName } from '../widgets/card';
import type { CardGridWidgetConfig } from '../widgets/card-grid';
import './card-picker-dialog';
import type { CardPickerDialog } from './card-picker-dialog';
import './confirm-dialog';
import type { ConfirmDialog } from './confirm-dialog';
import './events';
import './item-list';
import { moveItem, type ListItem } from './item-list';
import { editorStyles } from './styles';

/** The parts of HA's hui-card-element-editor we use (as in card-item-editor.ts). */
interface HuiCardElementEditor extends HTMLElement {
  toggleMode(): void;
}

type CardConfigChangedEvent = CustomEvent<{
  config: LovelaceCardConfig;
  guiModeAvailable?: boolean;
}>;

/**
 * The card grid widget's Cards panel: its cards as a list (open, move, remove) with an "Add card"
 * button that opens HA's card picker (`va-card-picker-dialog`, as for the card's own widget
 * list). An opened card shows HA's `hui-card-element-editor` in the panel, with a back arrow,
 * "Change card type" and the visual / code switch. Fires `widget-config-changed` with the whole
 * widget config.
 *
 * HA's card editor and picker fire `config-changed`, which would reach HA as this card's config:
 * both are stopped here (the picker in its window).
 */
export class CardGridEditor extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public lovelace?: unknown;

  @property({ attribute: false }) public config!: CardGridWidgetConfig;

  /** The card open in HA's card editor. */
  @state() private _editing?: number;

  @state() private _guiMode = true;

  @state() private _guiModeAvailable = true;

  @state() private _ready = !!customElements.get('hui-card-element-editor');

  /** Where a picked card goes: a new card at the end, or replacing the open one's type. */
  private _picking: 'add' | 'change' = 'add';

  @query('hui-card-element-editor') private _cardEditor?: HuiCardElementEditor;

  @query('va-card-picker-dialog') private _picker?: CardPickerDialog;

  @query('va-card-confirm-dialog') private _confirm?: ConfirmDialog;

  public override connectedCallback(): void {
    super.connectedCallback();
    if (!this._ready) {
      void customElements.whenDefined('hui-card-element-editor').then(() => (this._ready = true));
    }
  }

  private get _cards(): LovelaceCardConfig[] {
    return Array.isArray(this.config?.cards) ? this.config.cards : [];
  }

  private _t(key: string, values?: Record<string, string | number>): string {
    return localize(this.hass, `widgets.card_grid.editor.${key}`, values);
  }

  protected override render() {
    if (!this.hass || !this.config) return nothing;
    const fromVa = this.config.cards;
    if (isWholePlaceholder(fromVa)) return this._renderFromVa(fromVa);
    const editing = this._editing;
    const card = editing === undefined ? undefined : this._cards[editing];
    return html`
      ${card && editing !== undefined ? this._renderCard(card, editing) : this._renderList()}
      <va-card-picker-dialog
        .hass=${this.hass}
        .lovelace=${this.lovelace}
        @card-picked=${this._cardPicked}
      ></va-card-picker-dialog>
      <va-card-confirm-dialog></va-card-confirm-dialog>
    `;
  }

  /**
   * The cards come from a View Assist value (`cards: "{va:path}"`, set in YAML): say so rather
   * than showing an empty list, which adding a card would silently replace. A button swaps it
   * for a list of cards, after asking.
   */
  private _renderFromVa(placeholder: string) {
    return html`
      <ha-alert alert-type="info" class="from-va">
        ${this._t('from_va', { value: placeholder })}
      </ha-alert>
      <ha-button class="use-list" @click=${this._useList}>${this._t('use_list')}</ha-button>
      <va-card-confirm-dialog></va-card-confirm-dialog>
    `;
  }

  private _useList = async (): Promise<void> => {
    const confirmed = await this._confirm?.ask({
      title: this._t('use_list_title'),
      message: this._t('use_list_message'),
      confirm: this._t('use_list'),
      cancel: localize(this.hass, 'editor.confirm.cancel'),
    });
    if (confirmed) this._setCards([]);
  };

  private _renderList() {
    const items: ListItem[] = this._cards.map((card, index) => ({
      name: cardTypeName(card) ?? this._t('card', { number: index + 1 }),
      description: this._t('card', { number: index + 1 }),
      iconPath: mdiCardOutline,
    }));
    return html`
      <va-card-item-list
        .hass=${this.hass}
        .items=${items}
        .emptyText=${this._t('no_cards')}
        @item-moved=${(ev: CustomEvent<{ from: number; to: number }>) => {
          ev.stopPropagation();
          this._setCards(moveItem(this._cards, ev.detail.from, ev.detail.to));
        }}
        @item-removed=${(ev: CustomEvent<{ index: number }>) => {
          ev.stopPropagation();
          void this._confirmRemove(ev.detail.index);
        }}
        @item-edit=${(ev: CustomEvent<{ index: number }>) => {
          ev.stopPropagation();
          this._open(ev.detail.index);
        }}
      ></va-card-item-list>
      <ha-button class="add-card" @click=${() => this._pick('add')}>
        <ha-svg-icon slot="start" .path=${mdiPlus}></ha-svg-icon>
        ${this._t('add')}
      </ha-button>
    `;
  }

  private _renderCard(card: LovelaceCardConfig, index: number) {
    const t = (key: string) => localize(this.hass, `widgets.card.${key}`);
    return html`
      <div class="card-header">
        <ha-icon-button
          class="back"
          .label=${localize(this.hass, 'editor.back')}
          .path=${mdiArrowLeft}
          @click=${() => (this._editing = undefined)}
        ></ha-icon-button>
        <span class="card-title">
          ${this._t('card', { number: index + 1 })}: ${cardTypeName(card)}
        </span>
      </div>
      ${
        this._ready
          ? html`
              <div class="toolbar">
                <ha-button class="change-type" @click=${() => this._pick('change')}>
                  <ha-svg-icon slot="start" .path=${mdiSwapHorizontal}></ha-svg-icon>
                  ${t('change_type')}
                </ha-button>
                <ha-button
                  class="mode"
                  .disabled=${!this._guiModeAvailable}
                  @click=${() => this._cardEditor?.toggleMode()}
                >
                  <ha-svg-icon
                    slot="start"
                    .path=${this._guiMode ? mdiCodeBraces : mdiListBoxOutline}
                  ></ha-svg-icon>
                  ${t(this._guiMode ? 'show_code' : 'show_visual')}
                </ha-button>
              </div>
              <hui-card-element-editor
                .hass=${this.hass}
                .lovelace=${this.lovelace}
                .value=${card}
                @config-changed=${this._cardChanged}
                @GUImode-changed=${this._guiModeChanged}
              ></hui-card-element-editor>
            `
          : html`<ha-alert alert-type="info">${t('loading')}</ha-alert>`
      }
    `;
  }

  private _open(index: number): void {
    this._guiMode = true;
    this._guiModeAvailable = true;
    this._editing = index;
  }

  private _pick(mode: 'add' | 'change'): void {
    this._picking = mode;
    void this._picker?.open();
  }

  /** A card from the "Add card" window: added at the end and opened, or the open card's new type. */
  private _cardPicked(ev: CustomEvent<{ config: LovelaceCardConfig }>): void {
    ev.stopPropagation();
    const card = ev.detail.config;
    if (this._picking === 'change' && this._editing !== undefined) {
      this._guiMode = true;
      this._setCards(this._cards.map((c, i) => (i === this._editing ? card : c)));
      return;
    }
    const cards = [...this._cards, card];
    this._setCards(cards);
    this._open(cards.length - 1);
  }

  private _cardChanged(ev: CardConfigChangedEvent): void {
    ev.stopPropagation();
    const index = this._editing;
    if (index === undefined) return;
    if (ev.detail.guiModeAvailable !== undefined) {
      this._guiModeAvailable = ev.detail.guiModeAvailable;
    }
    this._setCards(this._cards.map((c, i) => (i === index ? ev.detail.config : c)));
  }

  private _guiModeChanged(ev: CustomEvent<{ guiMode: boolean; guiModeAvailable: boolean }>): void {
    ev.stopPropagation();
    this._guiMode = ev.detail.guiMode;
    this._guiModeAvailable = ev.detail.guiModeAvailable;
  }

  /** Asks before removing a card (its options go with it). */
  private async _confirmRemove(index: number): Promise<void> {
    if (!this._cards[index]) return;
    const confirmed = await this._confirm?.ask({
      title: this._t('remove_title', { number: index + 1 }),
      message: this._t('remove'),
      confirm: localize(this.hass, 'editor.confirm.remove'),
      cancel: localize(this.hass, 'editor.confirm.cancel'),
    });
    if (confirmed) this._setCards(this._cards.filter((_, i) => i !== index));
  }

  private _setCards(cards: LovelaceCardConfig[]): void {
    fireEvent(this, 'widget-config-changed', { config: { ...this.config, cards } });
  }

  static override styles = [
    editorStyles,
    css`
      va-card-item-list {
        display: block;
      }
      .add-card,
      .use-list {
        margin-top: 8px;
      }
      .from-va {
        display: block;
      }
      .card-header {
        display: flex;
        align-items: center;
        gap: 4px;
        margin-bottom: 8px;
      }
      .card-title {
        font-weight: var(--ha-font-weight-medium, 500);
      }
      .toolbar {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 12px;
      }
    `,
  ];
}

safeDefine('va-card-card-grid-editor', CardGridEditor);
