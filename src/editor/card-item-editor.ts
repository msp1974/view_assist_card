import { mdiCodeBraces, mdiListBoxOutline, mdiSwapHorizontal } from '@mdi/js';
import { css, html, LitElement, nothing } from 'lit';
import { property, query, state } from 'lit/decorators.js';
import { localize, tryLocalize } from '../localize/localize';
import type { HaFormSchema, HomeAssistant, LovelaceCardConfig } from '../types/ha';
import { stripEmpty } from '../utils/config';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';
import {
  cardTypeName,
  cardWidget,
  MAX_SCALE,
  MAX_TRANSPARENCY,
  MIN_SCALE,
  type CardWidgetConfig,
} from '../widgets/card';
import type { LayoutConfig, LayoutDefinition } from '../layouts';
import './events';
import { activeItemTab, renderItemTabs, renderPlacement, type ItemTab } from './placement';
import { editorStyles } from './styles';
import { renderSubEditorHeader, subEditorHeaderStyles } from './sub-editor-header';

/** The parts of HA's hui-card-element-editor we use (same contract as its stack card editor). */
interface HuiCardElementEditor extends HTMLElement {
  toggleMode(): void;
}

type CardConfigChangedEvent = CustomEvent<{
  config: LovelaceCardConfig;
  error?: string;
  guiModeAvailable?: boolean;
}>;

/**
 * Editor for an embedded card item. Like HA's stack card editor: `hui-card-picker` until a card
 * is chosen, then `hui-card-element-editor` (the card's own visual editor, or YAML), with buttons to
 * change the card type and switch visual/code editing. Emits `widget-config-changed` and `go-back`.
 *
 * Both HA elements fire `config-changed`, the same event the card editor uses to talk to HA, so
 * every one is stopped here and re-emitted as `widget-config-changed`.
 */
export class CardItemEditor extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  /** Lovelace context from HA; the card picker uses it for suggestions. */
  @property({ attribute: false }) public lovelace?: unknown;

  @property({ attribute: false }) public config!: CardWidgetConfig;

  /** Slots of the active layout; a position picker is shown only when there is a choice. */
  @property({ attribute: false }) public slots: readonly string[] = [];

  /** Active layout (with defaults), for its item placement fields (e.g. grid box and size). */
  @property({ attribute: false }) public layoutDef?: LayoutDefinition;

  @property({ attribute: false }) public layout?: LayoutConfig;

  @state() private _tab: ItemTab = 'options';

  @state() private _guiMode = true;

  @state() private _guiModeAvailable = true;

  @state() private _ready = false;

  @query('hui-card-element-editor') private _cardEditor?: HuiCardElementEditor;

  public override connectedCallback(): void {
    super.connectedCallback();
    const tags = ['hui-card-picker', 'hui-card-element-editor'];
    this._ready = tags.every((tag) => customElements.get(tag));
    if (!this._ready) {
      void Promise.all(tags.map((tag) => customElements.whenDefined(tag))).then(
        () => (this._ready = true),
      );
    }
  }

  private _t(key: string): string {
    return localize(this.hass, `widgets.card.${key}`);
  }

  protected override render() {
    if (!this.hass || !this.config) return nothing;
    const card = this.config.card;
    const title = card ? `${this._t('name')}: ${cardTypeName(card)}` : this._t('choose');
    const tab = activeItemTab(this.layoutDef, this._tab);

    return html`
      ${renderSubEditorHeader(this, this.hass, title, { path: cardWidget.icon })}
      ${renderItemTabs(this.hass, this.layoutDef, tab, (next) => (this._tab = next))}
      ${
        tab === 'position'
          ? renderPlacement(this.hass, this.layoutDef, this.layout, this.config, (config) =>
              this._emit(config),
            )
          : nothing
      }
      <!-- Kept mounted while on the position tab so HA's card editor keeps its state. -->
      <div class="options" ?hidden=${tab !== 'options'}>${this._renderOptionsTab(card)}</div>
    `;
  }

  private _renderOptionsTab(card: LovelaceCardConfig | undefined) {
    return html`
      ${this._renderOptions()}
      ${
        !this._ready
          ? html`<ha-alert alert-type="info">${this._t('loading')}</ha-alert>`
          : card
            ? this._renderCardEditor(card)
            : html`<hui-card-picker
                .hass=${this.hass}
                .lovelace=${this.lovelace}
                @config-changed=${this._cardPicked}
              ></hui-card-picker>`
      }
    `;
  }

  /** Item options around the card itself: position (when there is a choice), transparency, border. */
  private _renderOptions() {
    const schema: HaFormSchema[] = [
      ...(this.slots.length > 1
        ? [{ name: 'slot', selector: { select: { mode: 'dropdown', options: [...this.slots] } } }]
        : []),
      {
        name: 'transparency',
        selector: {
          number: {
            min: 0,
            max: MAX_TRANSPARENCY,
            step: 5,
            mode: 'slider',
            unit_of_measurement: '%',
          },
        },
      },
      {
        name: 'scale',
        selector: {
          number: {
            min: MIN_SCALE,
            max: MAX_SCALE,
            step: 5,
            mode: 'slider',
            unit_of_measurement: '%',
          },
        },
      },
      { name: 'show_border', selector: { boolean: {} } },
    ];
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${{
          slot: this.config.slot ?? this.slots[0],
          transparency: this.config.transparency ?? 0,
          scale: this.config.scale ?? 100,
          show_border: this.config.show_border ?? true,
        }}
        .schema=${schema}
        .computeLabel=${(s: HaFormSchema) =>
          s.name === 'slot' ? localize(this.hass, 'editor.slot') : this._t(`fields.${s.name}`)}
        .computeHelper=${(s: HaFormSchema) => tryLocalize(this.hass, `widgets.card.helpers.${s.name}`)}
        @value-changed=${this._optionsChanged}
      ></ha-form>
    `;
  }

  private _optionsChanged(
    ev: CustomEvent<{
      value: { slot?: string; transparency?: number; scale?: number; show_border?: boolean };
    }>,
  ) {
    ev.stopPropagation();
    const { slot, transparency, scale, show_border } = ev.detail.value;
    const config: CardWidgetConfig = { ...this.config, slot, transparency, scale, show_border };
    // Keep YAML minimal: default slot, solid background, 100% and a border are implied.
    if (scale === undefined || scale === 100) delete config.scale;
    if (!this.slots.length || slot === this.slots[0]) delete config.slot;
    if (!transparency) delete config.transparency;
    if (show_border !== false) delete config.show_border;
    this._emit(stripEmpty(config));
  }

  private _renderCardEditor(card: LovelaceCardConfig) {
    return html`
      <div class="toolbar">
        <ha-button @click=${this._changeType}>
          <ha-svg-icon slot="start" .path=${mdiSwapHorizontal}></ha-svg-icon>
          ${this._t('change_type')}
        </ha-button>
        <ha-button .disabled=${!this._guiModeAvailable} @click=${this._toggleMode}>
          <ha-svg-icon
            slot="start"
            .path=${this._guiMode ? mdiCodeBraces : mdiListBoxOutline}
          ></ha-svg-icon>
          ${this._t(this._guiMode ? 'show_code' : 'show_visual')}
        </ha-button>
      </div>
      <hui-card-element-editor
        .hass=${this.hass}
        .lovelace=${this.lovelace}
        .value=${card}
        @config-changed=${this._cardChanged}
        @GUImode-changed=${this._guiModeChanged}
      ></hui-card-element-editor>
    `;
  }

  private _cardPicked(ev: CardConfigChangedEvent): void {
    ev.stopPropagation();
    this._guiMode = true;
    this._emit({ ...this.config, card: ev.detail.config });
  }

  private _cardChanged(ev: CardConfigChangedEvent): void {
    ev.stopPropagation();
    if (ev.detail.guiModeAvailable !== undefined) {
      this._guiModeAvailable = ev.detail.guiModeAvailable;
    }
    this._emit({ ...this.config, card: ev.detail.config });
  }

  private _guiModeChanged(ev: CustomEvent<{ guiMode: boolean; guiModeAvailable: boolean }>): void {
    ev.stopPropagation();
    this._guiMode = ev.detail.guiMode;
    this._guiModeAvailable = ev.detail.guiModeAvailable;
  }

  private _toggleMode = (): void => {
    this._cardEditor?.toggleMode();
  };

  /** Back to the card picker; the item stays in place. */
  private _changeType = (): void => {
    const config = { ...this.config };
    delete config.card;
    this._emit(config);
  };

  private _emit(config: CardWidgetConfig): void {
    fireEvent(this, 'widget-config-changed', { config });
  }

  static override styles = [
    editorStyles,
    subEditorHeaderStyles,
    css`
      .toolbar {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 12px;
      }
      ha-form {
        display: block;
        margin-bottom: 12px;
      }
    `,
  ];
}

safeDefine('va-card-card-item-editor', CardItemEditor);
