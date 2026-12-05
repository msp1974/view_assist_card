import { mdiClose } from '@mdi/js';
import { css, html, LitElement, nothing } from 'lit';
import { property, query, state } from 'lit/decorators.js';
import { localize } from '../localize/localize';
import type { HomeAssistant, LovelaceCardConfig } from '../types/ha';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';

declare global {
  interface HASSDomEvents {
    'card-picked': { config: LovelaceCardConfig };
  }
}

/**
 * "Add card" window: HA's own card picker (`hui-card-picker`, the grid of card previews with
 * search, as in HA's Add card dialog) in a modal. A native `<dialog>` opened with showModal(): it
 * sits in the browser's top layer, above HA's own edit dialog, with the backdrop, Escape and focus
 * handling built in, so it needs none of HA's dialog elements (whose API keeps changing). Picking a
 * card closes it and fires `card-picked`.
 */
export class CardPickerDialog extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  /** Lovelace context from HA; the picker uses it for suggestions. */
  @property({ attribute: false }) public lovelace?: unknown;

  /** The picker is only created while open (it renders a preview of every card). */
  @state() private _open = false;

  @state() private _ready = !!customElements.get('hui-card-picker');

  @query('dialog') private _dialog?: HTMLDialogElement;

  public async open(): Promise<void> {
    this._open = true;
    if (!this._ready) {
      void customElements.whenDefined('hui-card-picker').then(() => (this._ready = true));
    }
    await this.updateComplete;
    const dialog = this._dialog;
    if (!dialog || dialog.open) return;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  public close(): void {
    const dialog = this._dialog;
    if (dialog?.open && typeof dialog.close === 'function') dialog.close();
    else dialog?.removeAttribute('open');
    this._open = false;
  }

  protected override render() {
    const t = (key: string) => localize(this.hass, `widgets.card.${key}`);
    return html`
      <dialog
        aria-labelledby="title"
        @close=${() => (this._open = false)}
        @click=${this._backdropClick}
      >
        <div class="header">
          <span id="title" class="title">${t('add_title')}</span>
          <ha-icon-button
            class="close"
            .label=${localize(this.hass, 'editor.close')}
            .path=${mdiClose}
            @click=${this.close}
          ></ha-icon-button>
        </div>
        <div class="content">
          ${
            !this._open
              ? nothing
              : this._ready
                ? html`<hui-card-picker
                    .hass=${this.hass}
                    .lovelace=${this.lovelace}
                    @config-changed=${this._picked}
                  ></hui-card-picker>`
                : html`<ha-alert alert-type="info">${t('loading')}</ha-alert>`
          }
        </div>
      </dialog>
    `;
  }

  /** A click on the backdrop (the dialog element itself, outside its box) closes it. */
  private _backdropClick(ev: MouseEvent): void {
    if (ev.target !== this._dialog) return;
    const box = this._dialog.getBoundingClientRect();
    const inside =
      ev.clientX >= box.left &&
      ev.clientX <= box.right &&
      ev.clientY >= box.top &&
      ev.clientY <= box.bottom;
    if (!inside) this.close();
  }

  private _picked(ev: CustomEvent<{ config?: LovelaceCardConfig }>): void {
    // The picker's config-changed would otherwise reach HA as this card's config.
    ev.stopPropagation();
    const config = ev.detail?.config;
    if (!config?.type) return;
    this.close();
    fireEvent(this, 'card-picked', { config });
  }

  static override styles = css`
    dialog {
      width: min(92vw, 1100px);
      max-width: none;
      height: min(88vh, 900px);
      max-height: none;
      padding: 0;
      border: none;
      border-radius: var(--ha-dialog-border-radius, 24px);
      background: var(--ha-dialog-surface-background, var(--card-background-color, #fff));
      color: var(--primary-text-color);
      box-shadow: 0 12px 40px rgba(0, 0, 0, 0.4);
      overflow: hidden;
    }
    dialog[open] {
      display: flex;
      flex-direction: column;
    }
    dialog::backdrop {
      background: var(--ha-dialog-scrim-color, rgba(0, 0, 0, 0.55));
    }
    .header {
      flex: none;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 12px 12px 8px 24px;
      border-bottom: 1px solid var(--divider-color);
    }
    .title {
      font-size: var(--ha-font-size-xl, 20px);
      font-weight: var(--ha-font-weight-normal, 400);
    }
    .close {
      color: var(--secondary-text-color);
    }
    .content {
      flex: 1;
      min-height: 0;
      overflow: auto;
      padding: 16px 24px 24px;
    }
  `;
}

safeDefine('va-card-picker-dialog', CardPickerDialog);
