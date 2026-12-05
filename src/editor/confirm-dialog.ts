import { css, html, LitElement } from 'lit';
import { query, state } from 'lit/decorators.js';
import { safeDefine } from '../utils/define';

export interface ConfirmOptions {
  title: string;
  message: string;
  /** The confirm button's label, e.g. "Delete". */
  confirm: string;
  cancel: string;
}

/**
 * A confirmation window for deleting things. A native `<dialog>` with showModal(), like the
 * "Add card" window: in the top layer above HA's edit dialog, with backdrop, Escape and focus
 * built in. `ask()` resolves true only for the confirm button; Escape, Cancel and the backdrop
 * resolve false. Cancel has focus first, so Enter doesn't delete by accident.
 */
export class ConfirmDialog extends LitElement {
  @state() private _options?: ConfirmOptions;

  @query('dialog') private _dialog?: HTMLDialogElement;

  @query('.cancel') private _cancelButton?: HTMLButtonElement;

  private _resolve?: (confirmed: boolean) => void;

  public async ask(options: ConfirmOptions): Promise<boolean> {
    this._finish(false);
    this._options = options;
    await this.updateComplete;
    const dialog = this._dialog;
    if (!dialog) return false;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    this._cancelButton?.focus();
    return new Promise((resolve) => (this._resolve = resolve));
  }

  private _finish(confirmed: boolean): void {
    // Answer first: closing fires the dialog's close event, which would otherwise answer "no".
    const resolve = this._resolve;
    this._resolve = undefined;
    resolve?.(confirmed);
    const dialog = this._dialog;
    if (dialog?.open && typeof dialog.close === 'function') dialog.close();
    else dialog?.removeAttribute('open');
  }

  protected override render() {
    const options = this._options;
    return html`
      <dialog
        role="alertdialog"
        aria-labelledby="title"
        aria-describedby="message"
        @close=${() => this._finish(false)}
        @click=${this._backdropClick}
      >
        <div class="title" id="title">${options?.title}</div>
        <div class="message" id="message">${options?.message}</div>
        <div class="buttons">
          <button class="cancel" @click=${() => this._finish(false)}>${options?.cancel}</button>
          <button class="confirm" @click=${() => this._finish(true)}>${options?.confirm}</button>
        </div>
      </dialog>
    `;
  }

  /** A click on the backdrop (the dialog element itself, outside its box) cancels. */
  private _backdropClick(ev: MouseEvent): void {
    if (ev.target !== this._dialog) return;
    const box = this._dialog.getBoundingClientRect();
    const inside =
      ev.clientX >= box.left &&
      ev.clientX <= box.right &&
      ev.clientY >= box.top &&
      ev.clientY <= box.bottom;
    if (!inside) this._finish(false);
  }

  static override styles = css`
    dialog {
      width: min(90vw, 400px);
      padding: 24px;
      border: none;
      border-radius: var(--ha-dialog-border-radius, 24px);
      background: var(--ha-dialog-surface-background, var(--card-background-color, #fff));
      color: var(--primary-text-color);
      box-shadow: 0 12px 40px rgba(0, 0, 0, 0.4);
    }
    dialog::backdrop {
      background: var(--ha-dialog-scrim-color, rgba(0, 0, 0, 0.55));
    }
    .title {
      font-size: var(--ha-font-size-xl, 20px);
      margin-bottom: 12px;
    }
    .message {
      color: var(--secondary-text-color);
      line-height: 1.5;
    }
    .buttons {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 24px;
    }
    button {
      padding: 8px 16px;
      border: none;
      border-radius: 999px;
      font: inherit;
      font-weight: var(--ha-font-weight-medium, 500);
      cursor: pointer;
    }
    button:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 2px;
    }
    .cancel {
      background: none;
      color: var(--primary-color);
    }
    .cancel:hover {
      background: rgba(var(--rgb-primary-color, 3, 169, 244), 0.1);
    }
    .confirm {
      background: var(--error-color, #db4437);
      color: var(--text-primary-color, #fff);
    }
    .confirm:hover {
      filter: brightness(1.1);
    }
  `;
}

safeDefine('va-card-confirm-dialog', ConfirmDialog);
