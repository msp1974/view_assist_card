import { mdiMenu } from '@mdi/js';
import { css, html, LitElement, nothing } from 'lit';
import { property } from 'lit/decorators.js';
import { localize } from '../localize/localize';
import type { HomeAssistant } from '../types/ha';
import { activateOnKey, fireTapAction } from '../utils/action';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';
import { isMenuButtonVisible, resolveStatusItems } from '../viewassist/status-items';
import { getStatusValue, type VAStatus } from '../viewassist/types';
import {
  HEADER_POSITIONS,
  type HeaderElementConfig,
  type HeaderMenuConfig,
  type HeaderPosition,
  type Resolved,
  type ResolvedHeaderConfig,
} from './types';
import './clock';
import './timers';
import './weather';

type Zones = Record<HeaderPosition, unknown[]>;

/**
 * Card header with left / center / right zones. Each configured element renders in its zone, in
 * list order.
 */
export class VACardHeader extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public config!: ResolvedHeaderConfig;

  @property({ attribute: false }) public va?: VAStatus;

  @property({ type: Boolean }) public preview = false;

  protected override render() {
    if (!this.config) return nothing;
    const zones: Zones = { left: [], center: [], right: [] };
    for (const element of this.config.elements) {
      zones[element.position].push(this._renderElement(element));
    }
    return html`
      <div class="header size-${this.config.height ?? 'default'}">
        ${HEADER_POSITIONS.map((pos) => html`<div class="zone ${pos}">${zones[pos]}</div>`)}
      </div>
    `;
  }

  private _renderElement(element: Resolved<HeaderElementConfig>) {
    const deviceTimeFormat = this.va?.config?.dashboard?.display_settings?.time_format;
    switch (element.type) {
      case 'weather': {
        const entity =
          element.entity ?? (getStatusValue(this.va, 'config.default.weather_entity') as string);
        return html`
          <va-card-header-weather
            .hass=${this.hass}
            .config=${element}
            .entity=${entity || undefined}
            .device=${this.va?.entity_id}
            .weatherPath=${this.va?.config?.dashboard?.weather}
            .preview=${this.preview}
          ></va-card-header-weather>
        `;
      }
      case 'clock':
        return html`
          <va-card-header-clock
            .hass=${this.hass}
            .config=${element}
            .deviceTimeFormat=${deviceTimeFormat}
            .device=${this.va?.entity_id}
            .homePath=${this.va?.config?.dashboard?.home}
            .preview=${this.preview}
          ></va-card-header-clock>
        `;
      case 'timers':
        return html`
          <va-card-header-timers
            .hass=${this.hass}
            .config=${element}
            .timers=${this.va?.timers}
            .timersPath=${this.va?.config?.dashboard?.timers}
            .device=${this.va?.entity_id}
            .deviceTimeFormat=${deviceTimeFormat}
            .preview=${this.preview}
          ></va-card-header-timers>
        `;
      case 'status_icons':
        return this._renderViewAssistIcons();
      case 'menu':
        return this._renderMenu(element);
      default:
        return nothing;
    }
  }

  /** Opens the card menu: the card owns the panel, since it covers the whole card. */
  private _renderMenu(config: Resolved<HeaderMenuConfig>) {
    // Only while the device's menu is on with its button shown, as on VA's own dashboard. The
    // editor preview off-device shows it, so it can be placed.
    if (!isMenuButtonVisible(this.va) && !(this.preview && !this.va)) return nothing;
    const label = config.name || localize(this.hass, 'card.menu.open');
    return html`
      <button
        class="menu-button"
        aria-label=${label}
        aria-haspopup="true"
        @click=${(ev: MouseEvent) =>
          fireEvent(this, 'va-card-menu-open', {
            trigger: ev.currentTarget as HTMLElement,
            panel: { transparency: config.transparency },
          })}
      >
        <ha-svg-icon .path=${mdiMenu}></ha-svg-icon>
        ${config.name ? html`<span class="menu-name">${config.name}</span>` : nothing}
      </button>
    `;
  }

  private _renderViewAssistIcons() {
    const items = resolveStatusItems(this.va, this.hass);
    // Nothing at all without icons, so an empty group adds no gap to its zone.
    if (!items.length) return nothing;
    return html`<div class="status-icons">
      ${items.map((item) => {
        const interactive = item.action.tap_action.action !== 'none' && !this.preview;
        const tap = () => {
          if (!this.preview) fireTapAction(this, item.action);
        };
        return html`
          <ha-icon
            class="status-icon va-icon ${item.unknown ? 'unknown' : ''}"
            data-item=${item.key}
            .icon=${item.icon}
            title=${item.label}
            aria-label=${item.label}
            role=${interactive ? 'button' : nothing}
            tabindex=${interactive ? '0' : nothing}
            @click=${tap}
            @keydown=${activateOnKey(tap)}
          ></ha-icon>
        `;
      })}
    </div>`;
  }

  static override styles = css`
    :host {
      display: block;
    }
    /*
     * Sizes scale with the card width (cqi) between a minimum and maximum, so the header suits a
     * phone and a large wall display alike. Relative to small: medium (the default) about 1.4x,
     * large about 1.9x, extra large about 2.5x. The header's height is fixed by its size (the icon
     * size plus padding), never by what it shows, so the layout below doesn't move when status
     * icons come and go.
     */
    .size-small {
      --va-header-icon-size: clamp(20px, 5cqi, 56px);
      --header-font-size: clamp(14px, 3.5cqi, 40px);
    }
    .size-default {
      --va-header-icon-size: clamp(28px, 7cqi, 80px);
      --header-font-size: clamp(18px, 4.9cqi, 56px);
    }
    .size-large {
      --va-header-icon-size: clamp(36px, 9.5cqi, 108px);
      --header-font-size: clamp(24px, 6.6cqi, 76px);
    }
    .size-x_large {
      --va-header-icon-size: clamp(48px, 12.5cqi, 140px);
      --header-font-size: clamp(32px, 8.7cqi, 100px);
    }
    .header {
      display: grid;
      /*
       * Equal side columns keep the center zone truly centred. They may shrink below their
       * content (minmax 0), so a crowded header overlaps instead of pushing the center off.
       */
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
      align-items: center;
      gap: 8px;
      /*
       * Fixed: taller items (a larger weather icon, an icon's text line) overflow it, centred,
       * instead of growing it. Content box, so the padding is added.
       */
      box-sizing: content-box;
      height: var(--va-header-height, var(--va-header-icon-size));
      grid-template-rows: 100%;
      padding: var(--va-header-padding, 8px 16px 0);
      font-size: var(--va-header-font-size, var(--header-font-size));
      color: var(--va-header-color, var(--primary-text-color));
    }
    /* Overlaid on the content the header ignores taps (see the card); its items still take them. */
    .zone > * {
      pointer-events: auto;
    }
    /* The timers pill sits over any other header item that runs into it, in any zone. */
    va-card-header-timers {
      position: relative;
      z-index: 1;
    }
    .zone {
      display: flex;
      align-items: center;
      gap: var(--va-header-gap, 0.6em);
      min-width: 0;
    }
    .left {
      justify-content: flex-start;
    }
    .center {
      justify-content: center;
    }
    .right {
      justify-content: flex-end;
    }
    /*
     * ha-icon is inline by default, so its icon sits on a text line of the header's (larger) font,
     * whose line height made the box taller than the header. As a flex box it is exactly the icon,
     * which is never taller than the header (a themed --va-header-height smaller than the icon
     * size shrinks it).
     */
    /*
     * The status icons are one group: closer together than the header's elements (the zone gap,
     * 0.6em of the text), at a fraction of the icon size so they keep their spacing at any header
     * size. MDI icons carry about 8% padding a side, so the visible gap is about a third of an
     * icon.
     */
    .status-icons {
      display: flex;
      align-items: center;
      gap: var(
        --va-header-status-icon-gap,
        calc(
          0.15 *
            min(var(--va-header-icon-size), var(--va-header-height, var(--va-header-icon-size)))
        )
      );
      min-width: 0;
      max-height: 100%;
    }
    .status-icon {
      --mdc-icon-size: min(
        var(--va-header-icon-size),
        var(--va-header-height, var(--va-header-icon-size))
      );
      display: flex;
      align-items: center;
      justify-content: center;
      flex: none;
      max-height: 100%;
      line-height: 0;
    }
    .status-icon[role='button'] {
      cursor: pointer;
    }
    /* Icon and name centred on each other, each box only as tall as its content (as weather). */
    .menu-button {
      display: flex;
      align-items: center;
      gap: 0.3em;
      padding: 0;
      border: none;
      background: none;
      color: inherit;
      font: inherit;
      white-space: nowrap;
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
    }
    .menu-button:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 2px;
    }
    .menu-button ha-svg-icon {
      --mdc-icon-size: var(--va-header-icon-size);
      display: block;
    }
    .menu-name {
      line-height: 1;
    }
    /* Unknown VA item name - same warning colour the VA dashboard uses. */
    .va-icon.unknown {
      color: var(--va-header-unknown-icon-color, var(--warning-color, #ff9800));
    }
  `;
}

safeDefine('va-card-header', VACardHeader);
