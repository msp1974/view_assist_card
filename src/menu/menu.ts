import { mdiClose } from '@mdi/js';
import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { property } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';
import { MENU_TRANSPARENCY } from '../header/elements';
import { localize } from '../localize/localize';
import type { HomeAssistant } from '../types/ha';
import { fireTapAction } from '../utils/action';
import { safeDefine } from '../utils/define';
import { isSolidSurface, MAX_TRANSPARENCY } from '../utils/surface';
import { entityIconColor, resolveCardMenuItems, type CardMenuItem } from '../viewassist/card-menu';
import type { VAStatus } from '../viewassist/types';

/** The menu element's panel options. */
export interface MenuPanelOptions {
  /** How see-through the panel is, 0-100 %. */
  transparency?: number;
}

/** The panel is this much wider than its widest content, so the items have room to breathe. */
export const MENU_WIDTH_FACTOR = 1.3;

/** Where the panel comes in from: the side its button is on, or the top for a centred one. */
export type MenuSide = 'left' | 'right' | 'top';

/** The panel side for the menu element's header position. */
export const menuSide = (position: string | undefined): MenuSide =>
  position === 'left' ? 'left' : position === 'center' ? 'top' : 'right';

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
 * The card menu panel: slides in over the card from the side of its header button (`side`: left
 * or right, as tall as the card, one item per row) or, for a centred button, from the top (as
 * wide as the card, items wrapping across it), listing the View Assist device's
 * menu items (`config.dashboard.menu`). The header's `menu` element opens it (`va-card-menu-open`, which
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
  @property({ type: Number }) public transparency = MENU_TRANSPARENCY;

  /**
   * Where the panel comes in from. Set by the card from the menu element's position before it
   * opens, so the closed panel already waits on that side and slides in from it.
   */
  @property({ reflect: true }) public side: MenuSide = 'right';

  /** The button that opened the menu, focused again when it closes. */
  private _trigger?: HTMLElement;

  /** Closes the menu after the device's `menu_timeout` without a choice. */
  private _timeout?: ReturnType<typeof setTimeout>;

  public show(trigger?: HTMLElement, panel: MenuPanelOptions = {}): void {
    this._trigger = trigger;
    this.transparency = panel.transparency ?? MENU_TRANSPARENCY;
    this.open = true;
  }

  public close(): void {
    this.open = false;
  }

  public override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.open = false;
    this._clearTimeout();
    window.removeEventListener('keydown', this._onKeyDown);
  }

  protected override updated(changedProps: PropertyValues): void {
    // Each render while open may change the items, so size the panel to them again (before paint).
    // From the top it is always the card's width.
    if (this.open && this.side !== 'top') this._fitWidth();
    if (changedProps.has('side') && this.side === 'top') {
      this.shadowRoot?.querySelector<HTMLElement>('.panel')?.style.removeProperty('width');
    }
    if (!changedProps.has('open')) return;
    if (this.open) {
      this._startTimeout();
      window.addEventListener('keydown', this._onKeyDown);
      // Without preventScroll the browser scrolls the still off-screen panel into view, which
      // adds to the slide (it overshoots, then snaps back).
      this.shadowRoot?.querySelector<HTMLButtonElement>('.close')?.focus({ preventScroll: true });
    } else {
      this._clearTimeout();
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
                            ? this._renderIcon(item.icon, entityIconColor(this.hass, item.entity))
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

  /** An item's icon; a toggle's in its entity's state colour (`.state`). */
  private _renderIcon(icon: string, color: string | undefined) {
    return color
      ? html`<ha-icon
          class="state"
          .icon=${icon}
          style=${styleMap({ '--va-card-menu-item-icon-color': color })}
        ></ha-icon>`
      : html`<ha-icon .icon=${icon}></ha-icon>`;
  }

  /**
   * The widest content (the panel at its max-content width) plus MENU_WIDTH_FACTOR, capped at the
   * card's width by the stylesheet. Measured, since CSS can't scale an intrinsic width.
   */
  private _fitWidth(): void {
    const panel = this.shadowRoot?.querySelector<HTMLElement>('.panel');
    if (!panel) return;
    panel.style.removeProperty('width');
    const content = panel.getBoundingClientRect().width;
    if (content > 0) panel.style.width = `${Math.ceil(content * MENU_WIDTH_FACTOR)}px`;
  }

  /** The panel background's opacity, from the transparency (100 is see-through). */
  private _opacity(): number {
    const transparency = Number.isFinite(this.transparency) ? this.transparency : 0;
    return MAX_TRANSPARENCY - Math.min(Math.max(transparency, 0), MAX_TRANSPARENCY);
  }

  /**
   * As View Assist's own menu: closes after the device's `menu_timeout` seconds (display settings)
   * unless an item is chosen first. 0, unset or off-device: stays open.
   */
  private _startTimeout(): void {
    this._clearTimeout();
    const seconds = Number(this.va?.config?.dashboard?.display_settings?.menu_timeout);
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    this._timeout = setTimeout(() => {
      this._timeout = undefined;
      this.close();
    }, seconds * 1000);
  }

  private _clearTimeout(): void {
    if (this._timeout !== undefined) clearTimeout(this._timeout);
    this._timeout = undefined;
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
      /* Until measured (_fitWidth): the widest item, header or message. */
      width: max-content;
      max-width: 100%;
      box-sizing: border-box;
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
      /* Off the card on its side while closed (set on the host per side and direction). */
      transform: var(--va-menu-closed, translateX(100%));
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
    /*
     * The closed position is a host variable, so these rules never compete with the open one
     * below. Right (end) by default; right to left, the end is on the left.
     */
    :host-context([dir='rtl']) {
      --va-menu-closed: translateX(-100%);
    }
    :host([side='left']) {
      --va-menu-closed: translateX(-100%);
    }
    :host([side='left']:dir(rtl)) {
      --va-menu-closed: translateX(100%);
    }
    :host([side='top']) {
      --va-menu-closed: translateY(-100%);
    }
    /* From the left (a button in the left zone): the mirror image. */
    :host([side='left']) .panel {
      inset-inline-end: auto;
      inset-inline-start: 0;
      box-shadow: 4px 0 24px rgba(0, 0, 0, 0.3);
    }
    /*
     * From the top (a centred button): the card's width, only as tall as its items (at most the
     * card), which wrap across it.
     */
    :host([side='top']) .panel {
      inset-inline: 0;
      inset-block-end: auto;
      width: 100%;
      max-height: 100%;
      box-shadow: 0 4px 24px rgba(0, 0, 0, 0.3);
    }
    :host([side='top']) .items {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 0.2em 0.6em;
      padding: 0.6em 0.6em;
    }
    :host([side='top']) .item {
      width: auto;
      border-radius: 999px;
    }
    :host([side='top']) .empty {
      max-width: none;
      text-align: center;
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
    /* A toggle item: its entity's on / off / unavailable colour from the theme. */
    .item ha-icon.state {
      color: var(--va-card-menu-item-icon-color);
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
      /* A long message wraps instead of setting the panel's width. */
      max-width: 16em;
      padding: 1em;
      color: var(--secondary-text-color);
    }
  `;
}

safeDefine('va-card-menu', CardMenu);
