import { mdiClose } from '@mdi/js';
import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { property } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';
import { localize } from '../localize/localize';
import type { HomeAssistant } from '../types/ha';
import { fireTapAction } from '../utils/action';
import { safeDefine } from '../utils/define';
import { isSolidSurface, MAX_TRANSPARENCY } from '../utils/surface';
import { resolveCardMenuItems, type CardMenuItem } from '../viewassist/card-menu';
import type { VAStatus } from '../viewassist/types';

/** The menu element's panel options (both %). */
export interface MenuPanelOptions {
  transparency?: number;
  /** Share of the card's width; unset keeps the stylesheet default. */
  width?: number;
}

declare global {
  interface HASSDomEvents {
    /**
     * From the header's menu element: open the card menu (`trigger` gets focus back on close) with
     * the element's panel options.
     */
    'va-card-menu-open': { trigger?: HTMLElement; panel?: MenuPanelOptions };
  }
}

/**
 * The card menu panel: slides in from the right over the card, listing the View Assist device's
 * `card_menu_items` one per row. The header's `menu` element opens it (`va-card-menu-open`, which
 * the card passes to `show()`). Tapping a row runs its action (never in the editor preview) and
 * closes the panel; so do the backdrop, the close button and Escape.
 *
 * The host covers the card (absolutely, above the header) and only takes taps while open. The
 * card renders it inside ha-card, so the panel picks up the theme's own text colours
 * (`--va-theme-*`) over a background image.
 */
export class CardMenu extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public va?: VAStatus;

  @property({ type: Boolean }) public preview = false;

  @property({ type: Boolean, reflect: true }) public open = false;

  /** How see-through the panel is, 0-100 %. */
  @property({ type: Number }) public transparency = 0;

  /** How much of the card's width the panel covers, 0-100 %; unset keeps the default. */
  @property({ type: Number }) public width?: number;

  /** The button that opened the menu, focused again when it closes. */
  private _trigger?: HTMLElement;

  public show(trigger?: HTMLElement, panel: MenuPanelOptions = {}): void {
    this._trigger = trigger;
    this.transparency = panel.transparency ?? 0;
    this.width = panel.width;
    this.open = true;
  }

  public close(): void {
    this.open = false;
  }

  public override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.open = false;
    window.removeEventListener('keydown', this._onKeyDown);
  }

  protected override updated(changedProps: PropertyValues): void {
    if (!changedProps.has('open')) return;
    if (this.open) {
      window.addEventListener('keydown', this._onKeyDown);
      // Without preventScroll the browser scrolls the still off-screen panel into view, which
      // adds to the slide (it overshoots, then snaps back).
      this.shadowRoot?.querySelector<HTMLButtonElement>('.close')?.focus({ preventScroll: true });
    } else {
      window.removeEventListener('keydown', this._onKeyDown);
      if (changedProps.get('open') === true) this._trigger?.focus({ preventScroll: true });
      this._trigger = undefined;
    }
  }

  protected override render() {
    const open = this.open;
    const items = open ? resolveCardMenuItems(this.va) : [];
    return html`
      <div class="scrim" @click=${this.close}></div>
      <nav
        class="panel ${isSolidSurface(this.transparency) ? 'solid' : ''}"
        style=${styleMap({
          '--va-card-menu-opacity': `${this._opacity()}%`,
          width: this._width(),
        })}
        aria-label=${localize(this.hass, 'card.menu.title')}
        ?inert=${!open}
      >
        <div class="panel-header">
          <span class="title">${localize(this.hass, 'card.menu.title')}</span>
          <button
            class="close"
            aria-label=${localize(this.hass, 'card.menu.close')}
            @click=${this.close}
          >
            <ha-svg-icon .path=${mdiClose}></ha-svg-icon>
          </button>
        </div>
        ${
          items.length
            ? html`<ul class="items">
                ${items.map(
                  (item, index) => html`
                    <li>
                      <button
                        class="item ${item.active ? 'active' : ''}"
                        data-index=${index}
                        aria-current=${item.active ? 'page' : nothing}
                        @click=${() => this._activate(item)}
                      >
                        ${
                          item.icon
                            ? html`<ha-icon .icon=${item.icon}></ha-icon>`
                            : html`<span class="no-icon"></span>`
                        }
                        <span class="label">${item.name}</span>
                      </button>
                    </li>
                  `,
                )}
              </ul>`
            : open
              ? html`<div class="empty">
                  ${localize(this.hass, this.va ? 'card.menu.empty' : 'card.menu.no_device')}
                </div>`
              : nothing
        }
      </nav>
    `;
  }

  /** The set share of the card's width, or null for the stylesheet's (themable) default. */
  private _width(): string | null {
    const width = this.width;
    if (typeof width !== 'number' || !Number.isFinite(width)) return null;
    return `${Math.min(Math.max(width, 0), 100)}%`;
  }

  /** The panel background's opacity, from the transparency (100 is see-through). */
  private _opacity(): number {
    const transparency = Number.isFinite(this.transparency) ? this.transparency : 0;
    return MAX_TRANSPARENCY - Math.min(Math.max(transparency, 0), MAX_TRANSPARENCY);
  }

  private _activate(item: CardMenuItem): void {
    if (!this.preview) fireTapAction(this, item.action);
    this.close();
  }

  private _onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape' && this.open) {
      ev.stopPropagation();
      this.close();
    }
  };

  static override styles = css`
    :host {
      position: absolute;
      inset: 0;
      z-index: 2;
      /* Clipped, not a scroll container, so nothing can scroll the closed panel into view. */
      overflow: hidden;
      overflow: clip;
      border-radius: inherit;
      pointer-events: none;
    }
    button {
      border: none;
      background: none;
      color: inherit;
      font: inherit;
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
    }
    button:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 2px;
    }
    .scrim {
      position: absolute;
      inset: 0;
      background: var(--va-card-menu-scrim, rgba(0, 0, 0, 0.4));
      opacity: 0;
      visibility: hidden;
      transition:
        opacity 0.25s,
        visibility 0s 0.25s;
    }
    :host([open]) .scrim {
      opacity: 1;
      visibility: visible;
      pointer-events: auto;
      transition: opacity 0.25s;
    }
    /*
     * The theme's card background, as see-through as the menu's transparency. Up to 50% it is
     * .solid and uses the theme's text colours (captured on the card host), not the light text the
     * card switches to over a background image; more see-through, it keeps the card's text.
     */
    .panel {
      position: absolute;
      inset-block: 0;
      inset-inline-end: 0;
      width: var(--va-card-menu-width, 30%);
      display: flex;
      flex-direction: column;
      background: color-mix(
        in srgb,
        var(
            --va-card-menu-background,
            var(--ha-card-background, var(--card-background-color, #fff))
          )
          var(--va-card-menu-opacity, 100%),
        transparent
      );
      color: var(--primary-text-color);
      box-shadow: -4px 0 24px rgba(0, 0, 0, 0.3);
      font-size: var(--va-card-menu-font-size, clamp(16px, 2.8cqi, 28px));
      transform: translateX(100%);
      visibility: hidden;
      transition:
        transform 0.25s ease,
        visibility 0s 0.25s;
    }
    .panel.solid {
      --primary-text-color: var(--va-theme-primary-text-color);
      --secondary-text-color: var(--va-theme-secondary-text-color);
      text-shadow: none;
    }
    :host-context([dir='rtl']) .panel {
      transform: translateX(-100%);
    }
    :host([open]) .panel {
      transform: none;
      visibility: visible;
      pointer-events: auto;
      transition: transform 0.25s ease;
    }
    .panel-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 0.6em 0.5em 0.6em 1em;
      border-bottom: 1px solid var(--divider-color);
    }
    .title {
      font-size: 1.15em;
      font-weight: var(--ha-font-weight-medium, 500);
    }
    .close {
      display: flex;
      padding: 0.3em;
      border-radius: 50%;
      color: var(--secondary-text-color);
    }
    .close ha-svg-icon {
      --mdc-icon-size: 1.4em;
    }
    .items {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      margin: 0;
      padding: 0.4em 0;
      list-style: none;
    }
    .item {
      display: flex;
      align-items: center;
      gap: 0.9em;
      width: 100%;
      min-height: 2.8em;
      padding: 0.3em 1em;
      text-align: start;
    }
    .item:hover {
      background: rgba(var(--rgb-primary-text-color, 0, 0, 0), 0.06);
    }
    /* An item without an icon keeps its label in line with the others. */
    .item ha-icon,
    .no-icon {
      flex: none;
      width: 1.4em;
      --mdc-icon-size: 1.4em;
      color: var(--va-card-menu-icon-color, var(--state-icon-color, var(--secondary-text-color)));
    }
    /* The page the device is on. */
    .item.active {
      color: var(--primary-color);
      font-weight: var(--ha-font-weight-medium, 500);
    }
    .item.active ha-icon {
      color: var(--primary-color);
    }
    .label {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .empty {
      padding: 1em;
      color: var(--secondary-text-color);
    }
  `;
}

safeDefine('va-card-menu', CardMenu);
