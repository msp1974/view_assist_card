import { css, html, LitElement } from 'lit';
import { property } from 'lit/decorators.js';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';

export interface Tab {
  id: string;
  label: string;
  /** MDI path (from @mdi/js). */
  icon?: string;
  /** A small icon button on the tab (e.g. delete); fires `tab-action`. */
  action?: { icon: string; label: string };
}

declare global {
  interface HASSDomEvents {
    'tab-changed': { id: string };
    'tab-action': { id: string };
  }
}

/**
 * Editor tab bar styled like HA's own tabs. Self-contained rather than wrapping HA's tab element,
 * whose implementation has changed several times (mwc-tab-bar, sl-tab-group, ha-tab-group).
 * Follows the WAI-ARIA tabs pattern: arrow keys / Home / End move between tabs. A tab's action
 * button sits beside it (a button can't hold another), styled as part of the tab, and Delete on
 * a focused tab triggers its action too.
 */
export class EditorTabs extends LitElement {
  @property({ attribute: false }) public tabs: Tab[] = [];

  @property() public selected = '';

  protected override render() {
    return html`
      <div class="tabs" role="tablist" @keydown=${this._onKeyDown}>
        ${this.tabs.map((tab) => {
          const active = tab.id === this.selected;
          return html`
            <div class="tab ${active ? 'active' : ''}" role="presentation">
              <button
                role="tab"
                id="tab-${tab.id}"
                aria-selected=${active ? 'true' : 'false'}
                tabindex=${active ? '0' : '-1'}
                class=${active ? 'active' : ''}
                @click=${() => this._select(tab.id)}
              >
                ${tab.icon ? html`<ha-svg-icon .path=${tab.icon}></ha-svg-icon>` : ''}
                <span>${tab.label}</span>
              </button>
              ${
                tab.action
                  ? html`<button
                      class="action"
                      id="action-${tab.id}"
                      title=${tab.action.label}
                      aria-label=${tab.action.label}
                      tabindex=${active ? '0' : '-1'}
                      @click=${() => fireEvent(this, 'tab-action', { id: tab.id })}
                    >
                      <ha-svg-icon .path=${tab.action.icon}></ha-svg-icon>
                    </button>`
                  : ''
              }
            </div>
          `;
        })}
      </div>
    `;
  }

  private _select(id: string): void {
    if (id !== this.selected) fireEvent(this, 'tab-changed', { id });
  }

  private _onKeyDown(ev: KeyboardEvent): void {
    const index = this.tabs.findIndex((tab) => tab.id === this.selected);
    if (ev.key === 'Delete' && this.tabs[index]?.action) {
      ev.preventDefault();
      fireEvent(this, 'tab-action', { id: this.selected });
      return;
    }
    const last = this.tabs.length - 1;
    const next =
      ev.key === 'ArrowRight'
        ? index === last
          ? 0
          : index + 1
        : ev.key === 'ArrowLeft'
          ? index <= 0
            ? last
            : index - 1
          : ev.key === 'Home'
            ? 0
            : ev.key === 'End'
              ? last
              : undefined;
    if (next === undefined) return;
    ev.preventDefault();
    const id = this.tabs[next].id;
    this._select(id);
    void this.updateComplete.then(() =>
      this.shadowRoot?.querySelector<HTMLButtonElement>(`#tab-${id}`)?.focus(),
    );
  }

  static override styles = css`
    :host {
      display: block;
      margin-bottom: 16px;
    }
    /*
     * Tabs are never narrower than their label (and action); too many scroll sideways, by swipe
     * or wheel, without a scroll bar. The divider is an inset shadow, under the tabs' own
     * underline, so nothing overflows vertically.
     */
    .tabs {
      display: flex;
      overflow-x: auto;
      overflow-y: hidden;
      scrollbar-width: none;
      box-shadow: inset 0 -1px var(--divider-color);
    }
    .tabs::-webkit-scrollbar {
      display: none;
    }
    .tab {
      flex: 1 0 auto;
      display: flex;
      align-items: stretch;
      border-bottom: 2px solid transparent;
    }
    .tab.active {
      border-bottom-color: var(--primary-color);
    }
    .tab:hover {
      background: rgba(var(--rgb-primary-color, 3, 169, 244), 0.04);
    }
    button {
      background: none;
      border: none;
      color: var(--secondary-text-color);
      font: inherit;
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
    }
    button:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: -2px;
    }
    button[role='tab'] {
      flex: 1 0 auto;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 12px 16px;
      font-weight: var(--ha-font-weight-medium, 500);
    }
    button[role='tab'] span {
      white-space: nowrap;
    }
    /* Tucked against the label: the tab's own padding gives way to it. */
    .tab:has(.action) button[role='tab'] {
      padding-right: 0;
    }
    button.active {
      color: var(--primary-color);
    }
    .action {
      flex: none;
      display: flex;
      align-items: center;
      padding: 0 12px 0 6px;
    }
    .action:hover {
      color: var(--error-color, #db4437);
    }
    .action ha-svg-icon {
      --mdc-icon-size: 18px;
    }
    ha-svg-icon {
      --mdc-icon-size: 20px;
    }
  `;
}

safeDefine('va-card-editor-tabs', EditorTabs);
