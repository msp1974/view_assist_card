import { mdiMenu } from '@mdi/js';
import { css, html, LitElement, nothing } from 'lit';
import { property } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';
import { localize } from '../localize/localize';
import type { HomeAssistant } from '../types/ha';
import { activateOnKey, fireTapAction, hasAction } from '../utils/action';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';
import { resolveStatusItems } from '../viewassist/status-items';
import { getStatusValue, type VAStatus } from '../viewassist/types';
import { computeCssColor, isStatusIconVisible } from './status-icons';
import {
  HEADER_POSITIONS,
  type HeaderElementConfig,
  type HeaderMenuConfig,
  type HeaderPosition,
  type HeaderStatusIconConfig,
  type HeaderViewAssistIconsConfig,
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
    this.config.elements.forEach((element, index) => {
      zones[element.position].push(this._renderElement(element, index));
    });
    return html`
      <div class="header size-${this.config.height ?? 'default'}">
        ${HEADER_POSITIONS.map((pos) => html`<div class="zone ${pos}">${zones[pos]}</div>`)}
      </div>
    `;
  }

  private _renderElement(element: Resolved<HeaderElementConfig>, index: number) {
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
            .deviceTimeFormat=${deviceTimeFormat}
            .preview=${this.preview}
          ></va-card-header-timers>
        `;
      case 'status_icon':
        return this._renderStatusIcon(element, index);
      case 'view_assist_icons':
        return this._renderViewAssistIcons(element);
      case 'menu':
        return this._renderMenu(element);
      default:
        return nothing;
    }
  }

  private _renderStatusIcon(icon: Resolved<HeaderStatusIconConfig>, index: number) {
    // In the editor preview on a non-View Assist browser, show every icon so it can be styled.
    const showAll = this.preview && !this.va;
    if (!showAll && !isStatusIconVisible(icon, this.va)) return nothing;
    const interactive = hasAction(icon.tap_action) && !this.preview;
    const tap = () => {
      if (!this.preview) fireTapAction(this, { tap_action: icon.tap_action });
    };
    return html`
      <ha-icon
        class="status-icon"
        data-index=${index}
        .icon=${icon.icon}
        title=${icon.name ?? nothing}
        aria-label=${icon.name ?? nothing}
        role=${interactive ? 'button' : nothing}
        tabindex=${interactive ? '0' : nothing}
        style=${styleMap({ color: computeCssColor(icon.color) ?? null })}
        @click=${tap}
        @keydown=${activateOnKey(tap)}
      ></ha-icon>
    `;
  }

  /** Opens the card menu: the card owns the panel, since it covers the whole card. */
  private _renderMenu(config: Resolved<HeaderMenuConfig>) {
    const label = config.name || localize(this.hass, 'card.menu.open');
    return html`
      <button
        class="menu-button"
        aria-label=${label}
        aria-haspopup="true"
        @click=${(ev: MouseEvent) =>
          fireEvent(this, 'va-card-menu-open', {
            trigger: ev.currentTarget as HTMLElement,
            panel: { transparency: config.transparency, width: config.width },
          })}
      >
        <ha-svg-icon .path=${mdiMenu}></ha-svg-icon>
        ${config.name ? html`<span class="menu-name">${config.name}</span>` : nothing}
      </button>
    `;
  }

  private _renderViewAssistIcons(config: Resolved<HeaderViewAssistIconsConfig>) {
    const items = resolveStatusItems(this.va, this.hass, { showMenu: config.show_menu !== false });
    return items.map((item) => {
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
    });
  }

  static override styles = css`
    :host {
      display: block;
    }
    /*
     * Sizes scale with the card width (cqi) between a minimum and maximum, so the header suits a
     * phone and a large wall display alike. Relative to small: medium (the default) about 1.4x,
     * large about 1.9x, extra large about 2.5x. The header's height follows from its icons plus
     * padding.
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
      /* Equal side columns keep the center zone truly centred. */
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      gap: 8px;
      min-height: var(--va-header-icon-size);
      padding: var(--va-header-padding, 8px 16px 0);
      font-size: var(--va-header-font-size, var(--header-font-size));
      color: var(--va-header-color, var(--primary-text-color));
    }
    /* Overlaid on the content the header ignores taps (see the card); its items still take them. */
    .zone > * {
      pointer-events: auto;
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
    .status-icon {
      --mdc-icon-size: var(--va-header-icon-size);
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
