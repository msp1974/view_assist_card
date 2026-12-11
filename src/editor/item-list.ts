import { mdiArrowDown, mdiArrowUp, mdiChevronRight, mdiDeleteOutline } from '@mdi/js';
import { css, html, LitElement, nothing } from 'lit';
import { property } from 'lit/decorators.js';
import { localize } from '../localize/localize';
import type { HomeAssistant } from '../types/ha';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';
import { editorStyles } from './styles';

export interface ListItem {
  name: string;
  description?: string;
  /** MDI path (ha-svg-icon) ... */
  iconPath?: string;
  /** ... or an `mdi:` icon name (ha-icon). */
  icon?: string;
  editable?: boolean;
  /** Set for items that can be turned off: a switch on the row (`item-toggled`). */
  shown?: boolean;
}

declare global {
  interface HASSDomEvents {
    'item-moved': { from: number; to: number };
    'item-removed': { index: number };
    'item-edit': { index: number };
    'item-toggled': { index: number; shown: boolean };
  }
}

/**
 * Reusable editor list rows: the row (icon, name, summary, chevron) opens the item; move up/down
 * and remove sit beside it, or, for a `fixed` list (every item always there, in a set order),
 * nothing. Items with `shown` get an on/off switch.
 */
export class ItemList extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public items: ListItem[] = [];

  @property() public emptyText = '';

  /** No move or remove buttons. */
  @property({ type: Boolean }) public fixed = false;

  protected override render() {
    if (!this.items.length) {
      return this.emptyText ? html`<p class="secondary empty">${this.emptyText}</p>` : nothing;
    }
    const label = (key: string) => localize(this.hass, `editor.${key}`);
    const last = this.items.length - 1;
    return html`
      <div class="items">
        ${this.items.map(
          (item, index) => html`
            <div class="item ${item.shown === false ? 'off' : ''}">
              <button
                class="open"
                aria-label=${`${label('edit')}: ${item.name}`}
                ?disabled=${item.editable === false}
                @click=${() => fireEvent(this, 'item-edit', { index })}
              >
                ${
                  item.iconPath
                    ? html`<ha-svg-icon class="icon" .path=${item.iconPath}></ha-svg-icon>`
                    : item.icon
                      ? html`<ha-icon class="icon" .icon=${item.icon}></ha-icon>`
                      : nothing
                }
                <span class="info">
                  <span class="name">${item.name}</span>
                  ${
                    item.description
                      ? html`<span class="secondary">${item.description}</span>`
                      : nothing
                  }
                </span>
              </button>
              ${
                item.shown === undefined
                  ? nothing
                  : html`<ha-switch
                      .checked=${item.shown}
                      aria-label=${`${label('show')}: ${item.name}`}
                      @change=${(ev: Event) =>
                        fireEvent(this, 'item-toggled', {
                          index,
                          shown: (ev.target as HTMLInputElement).checked,
                        })}
                    ></ha-switch>`
              }
              ${
                this.fixed
                  ? nothing
                  : html`
                      <ha-icon-button
                        .label=${label('move_up')}
                        .path=${mdiArrowUp}
                        .disabled=${index === 0}
                        @click=${() => fireEvent(this, 'item-moved', { from: index, to: index - 1 })}
                      ></ha-icon-button>
                      <ha-icon-button
                        .label=${label('move_down')}
                        .path=${mdiArrowDown}
                        .disabled=${index === last}
                        @click=${() => fireEvent(this, 'item-moved', { from: index, to: index + 1 })}
                      ></ha-icon-button>
                      <ha-icon-button
                        .label=${label('remove')}
                        .path=${mdiDeleteOutline}
                        @click=${() => fireEvent(this, 'item-removed', { index })}
                      ></ha-icon-button>
                    `
              }
              ${
                item.editable === false
                  ? html`<span class="chevron-space"></span>`
                  : html`<ha-svg-icon
                      class="chevron"
                      .path=${mdiChevronRight}
                      @click=${() => fireEvent(this, 'item-edit', { index })}
                    ></ha-svg-icon>`
              }
            </div>
          `,
        )}
      </div>
    `;
  }

  static override styles = [
    editorStyles,
    css`
      .empty {
        margin: 8px 0 12px;
      }
      .items {
        display: flex;
        flex-direction: column;
        margin: 0 -16px 12px;
      }
      /* Full-width rows with a line between them, as in HA's settings lists. */
      .item {
        display: flex;
        align-items: center;
        gap: 0;
        padding: 0 8px 0 0;
        border-bottom: 1px solid var(--divider-color);
      }
      .item:first-child {
        border-top: 1px solid var(--divider-color);
      }
      .open {
        flex: 1;
        min-width: 0;
        display: flex;
        align-items: center;
        gap: 16px;
        padding: 10px 8px 10px 16px;
        border: none;
        background: none;
        color: inherit;
        font: inherit;
        text-align: start;
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
      }
      .open:disabled {
        cursor: default;
      }
      .open:not(:disabled):hover {
        background: rgba(var(--rgb-primary-text-color, 0, 0, 0), 0.04);
      }
      .open:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: -2px;
      }
      .icon {
        color: var(--secondary-text-color);
        flex: none;
      }
      .info {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
      }
      .info span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .name {
        color: var(--primary-text-color);
      }
      ha-icon-button {
        --mdc-icon-button-size: 36px;
        --mdc-icon-size: 20px;
        color: var(--secondary-text-color);
      }
      .chevron {
        flex: none;
        margin-left: 4px;
        color: var(--secondary-text-color);
        cursor: pointer;
      }
      ha-switch {
        flex: none;
        margin: 0 8px;
      }
      /* Turned off: still listed (and editable), muted. */
      .item.off .info,
      .item.off .icon {
        opacity: 0.5;
      }
      .chevron-space {
        flex: none;
        width: 28px;
      }
    `,
  ];
}

safeDefine('va-card-item-list', ItemList);

/** Immutable move helper for `item-moved`. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const result = [...items];
  const [moved] = result.splice(from, 1);
  result.splice(to, 0, moved);
  return result;
}
