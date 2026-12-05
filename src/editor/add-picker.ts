import { mdiClose, mdiPlus } from '@mdi/js';
import { css, html, LitElement, nothing } from 'lit';
import { property, state } from 'lit/decorators.js';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';

export interface AddOption {
  value: string;
  label: string;
  /** MDI path. */
  icon?: string;
}

declare global {
  interface HASSDomEvents {
    'add-picked': { value: string };
  }
}

/**
 * A pill "+ Add ..." button that opens a list of what can be added, each with its icon. Our own
 * element rather than an HA menu, whose API has changed between releases. Fires `add-picked`.
 */
export class AddPicker extends LitElement {
  @property() public label = '';

  @property({ attribute: false }) public options: AddOption[] = [];

  @state() private _open = false;

  protected override render() {
    return html`
      <button
        class="pill"
        aria-expanded=${this._open ? 'true' : 'false'}
        @click=${() => (this._open = !this._open)}
      >
        <ha-svg-icon .path=${this._open ? mdiClose : mdiPlus}></ha-svg-icon>
        <span>${this.label}</span>
      </button>
      ${
        this._open
          ? html`<div class="options" role="list">
              ${this.options.map(
                (option) => html`
                  <button
                    class="option"
                    role="listitem"
                    data-value=${option.value}
                    @click=${() => this._pick(option.value)}
                  >
                    ${option.icon ? html`<ha-svg-icon .path=${option.icon}></ha-svg-icon>` : nothing}
                    <span>${option.label}</span>
                  </button>
                `,
              )}
            </div>`
          : nothing
      }
    `;
  }

  private _pick(value: string): void {
    this._open = false;
    fireEvent(this, 'add-picked', { value });
  }

  static override styles = css`
    :host {
      display: block;
    }
    button {
      font: inherit;
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
    }
    button:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 2px;
    }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 10px 20px 10px 16px;
      border: none;
      border-radius: 999px;
      background: rgba(var(--rgb-primary-color, 3, 169, 244), 0.15);
      color: var(--primary-color);
      font-weight: var(--ha-font-weight-medium, 500);
    }
    .pill:hover {
      background: rgba(var(--rgb-primary-color, 3, 169, 244), 0.22);
    }
    .pill ha-svg-icon {
      --mdc-icon-size: 20px;
    }
    .options {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
      gap: 8px;
      margin-top: 12px;
    }
    .option {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 12px;
      border: 1px solid var(--divider-color);
      border-radius: var(--ha-border-radius-md, 8px);
      background: none;
      color: var(--primary-text-color);
      text-align: start;
    }
    .option:hover {
      border-color: var(--primary-color);
      background: rgba(var(--rgb-primary-color, 3, 169, 244), 0.06);
    }
    .option ha-svg-icon {
      flex: none;
      color: var(--secondary-text-color);
    }
  `;
}

safeDefine('va-card-add-picker', AddPicker);
