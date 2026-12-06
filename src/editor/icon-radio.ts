import { css, html, LitElement } from 'lit';
import { property } from 'lit/decorators.js';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';

export interface IconRadioOption {
  value: string;
  label: string;
  /** MDI path. */
  icon: string;
}

declare global {
  interface HASSDomEvents {
    'icon-radio-changed': { value: string };
  }
}

/**
 * A labelled row of choices shown as icon tiles (icon over its name), one selected, like a
 * segmented radio group. Arrow keys move the choice (WAI-ARIA radio group). Fires
 * `icon-radio-changed`.
 */
export class IconRadio extends LitElement {
  @property() public label = '';

  @property({ attribute: false }) public options: IconRadioOption[] = [];

  @property() public value = '';

  protected override render() {
    return html`
      <div class="label" id="label">${this.label}</div>
      <div class="options" role="radiogroup" aria-labelledby="label" @keydown=${this._onKeyDown}>
        ${this.options.map((option) => {
          const checked = option.value === this.value;
          return html`
            <button
              role="radio"
              aria-checked=${checked ? 'true' : 'false'}
              tabindex=${checked ? '0' : '-1'}
              class=${checked ? 'checked' : ''}
              data-value=${option.value}
              @click=${() => this._select(option.value)}
            >
              <ha-svg-icon .path=${option.icon}></ha-svg-icon>
              <span>${option.label}</span>
            </button>
          `;
        })}
      </div>
    `;
  }

  private _select(value: string): void {
    if (value !== this.value) fireEvent(this, 'icon-radio-changed', { value });
  }

  private _onKeyDown(ev: KeyboardEvent): void {
    const step =
      ev.key === 'ArrowRight' || ev.key === 'ArrowDown'
        ? 1
        : ev.key === 'ArrowLeft' || ev.key === 'ArrowUp'
          ? -1
          : 0;
    if (!step || !this.options.length) return;
    ev.preventDefault();
    const index = this.options.findIndex((option) => option.value === this.value);
    const next = this.options[(index + step + this.options.length) % this.options.length].value;
    this._select(next);
    void this.updateComplete.then(() =>
      this.shadowRoot?.querySelector<HTMLButtonElement>(`[data-value="${next}"]`)?.focus(),
    );
  }

  static override styles = css`
    :host {
      display: block;
    }
    .label {
      margin-bottom: 8px;
      color: var(--secondary-text-color);
      font-size: var(--ha-font-size-s, 12px);
    }
    .options {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(72px, 1fr));
      gap: 8px;
    }
    button {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      padding: 10px 6px 8px;
      border: 1px solid var(--divider-color);
      border-radius: var(--ha-border-radius-md, 8px);
      background: none;
      color: var(--secondary-text-color);
      font: inherit;
      font-size: var(--ha-font-size-s, 12px);
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
      transition:
        border-color 0.15s,
        background 0.15s,
        color 0.15s;
    }
    button:hover {
      border-color: var(--primary-color);
    }
    button:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 2px;
    }
    button.checked {
      border-color: var(--primary-color);
      background: rgba(var(--rgb-primary-color, 3, 169, 244), 0.1);
      color: var(--primary-color);
      font-weight: var(--ha-font-weight-medium, 500);
    }
    ha-svg-icon {
      --mdc-icon-size: 24px;
    }
    /* Longer labels (e.g. an example date) wrap, centred under the icon. */
    span {
      text-align: center;
      line-height: 1.3;
    }
  `;
}

safeDefine('va-card-icon-radio', IconRadio);
