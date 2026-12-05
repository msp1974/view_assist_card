import { mdiChevronRight } from '@mdi/js';
import { css, html, LitElement, nothing, svg } from 'lit';
import { property } from 'lit/decorators.js';
import { layoutList } from '../layouts';
import { localize } from '../localize/localize';
import type { HomeAssistant } from '../types/ha';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';

declare global {
  interface HASSDomEvents {
    'layout-selected': { type: string };
    'layout-open': { type: string };
  }
}

/** Small pictures of each layout, drawn with the theme's colours (48x30). */
const PICTURES: Record<string, ReturnType<typeof svg>> = {
  grid: svg`
    <rect x="2" y="2" width="27" height="12" rx="1.5" />
    <rect x="31" y="2" width="15" height="12" rx="1.5" />
    <rect x="2" y="16" width="13" height="12" rx="1.5" />
    <rect x="17" y="16" width="29" height="12" rx="1.5" />
  `,
  view: svg`
    <rect x="2" y="2" width="44" height="5" rx="1.5" />
    <rect x="2" y="9" width="14" height="19" rx="1.5" />
    <rect x="18" y="9" width="12" height="9" rx="1.5" />
    <rect x="18" y="20" width="12" height="8" rx="1.5" />
    <rect x="32" y="9" width="14" height="19" rx="1.5" />
  `,
};

const FALLBACK = svg`<rect x="2" y="2" width="44" height="26" rx="1.5" />`;

/**
 * The layouts as tiles: a radio to choose one, a picture, its name and a line about it. Choosing
 * the radio fires `layout-selected`; the rest of the tile also opens its options (`layout-open`),
 * choosing it first if needed.
 */
export class LayoutPicker extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property() public selected = '';

  protected override render() {
    return html`
      <div class="tiles" role="radiogroup">
        ${layoutList().map((layout) => {
          const active = layout.type === this.selected;
          const name = localize(this.hass, `layouts.${layout.type}.name`);
          return html`
            <div class="tile ${active ? 'active' : ''}" data-type=${layout.type}>
              <button
                class="radio"
                role="radio"
                aria-checked=${active ? 'true' : 'false'}
                aria-label=${name}
                @click=${() => this._select(layout.type)}
              >
                <span class="dot"></span>
              </button>
              <button class="body" @click=${() => this._open(layout.type)}>
                <svg class="picture" viewBox="0 0 48 30" aria-hidden="true">
                  ${PICTURES[layout.type] ?? FALLBACK}
                </svg>
                <span class="text">
                  <span class="name">${name}</span>
                  <span class="description"
                    >${localize(this.hass, `layouts.${layout.type}.description`)}</span
                  >
                </span>
                ${active ? html`<ha-svg-icon .path=${mdiChevronRight}></ha-svg-icon>` : nothing}
              </button>
            </div>
          `;
        })}
      </div>
    `;
  }

  private _select(type: string): void {
    if (type !== this.selected) fireEvent(this, 'layout-selected', { type });
  }

  private _open(type: string): void {
    this._select(type);
    fireEvent(this, 'layout-open', { type });
  }

  static override styles = css`
    :host {
      display: block;
    }
    .tiles {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .tile {
      display: flex;
      align-items: stretch;
      border: 1px solid var(--divider-color);
      border-radius: var(--ha-border-radius-md, 8px);
      overflow: hidden;
      transition:
        border-color 0.15s,
        background 0.15s;
    }
    .tile.active {
      border-color: var(--primary-color);
      background: rgba(var(--rgb-primary-color, 3, 169, 244), 0.08);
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
      outline-offset: -2px;
    }
    .radio {
      flex: none;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 52px;
      border-right: 1px solid var(--divider-color);
    }
    .dot {
      width: 18px;
      height: 18px;
      box-sizing: border-box;
      border-radius: 50%;
      border: 2px solid var(--secondary-text-color);
    }
    .active .dot {
      border-color: var(--primary-color);
      background: radial-gradient(var(--primary-color) 45%, transparent 50%);
    }
    .body {
      flex: 1;
      min-width: 0;
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 10px 12px 10px 16px;
      text-align: start;
    }
    .body:hover {
      background: rgba(var(--rgb-primary-text-color, 0, 0, 0), 0.04);
    }
    .picture {
      flex: none;
      width: 48px;
      height: 30px;
      fill: var(--secondary-text-color);
      opacity: 0.55;
    }
    .active .picture {
      fill: var(--primary-color);
      opacity: 0.8;
    }
    .text {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .name {
      font-weight: var(--ha-font-weight-medium, 500);
      color: var(--primary-text-color);
    }
    .description {
      color: var(--secondary-text-color);
      font-size: var(--ha-font-size-s, 12px);
    }
    ha-svg-icon {
      flex: none;
      color: var(--secondary-text-color);
    }
  `;
}

safeDefine('va-card-layout-picker', LayoutPicker);
