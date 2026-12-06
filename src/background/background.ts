import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { property, state } from 'lit/decorators.js';
import { classMap } from 'lit/directives/class-map.js';
import { styleMap } from 'lit/directives/style-map.js';
import { safeDefine } from '../utils/define';
import type { BackgroundFit } from './types';

/**
 * Images that have loaded on this page. The browser has them cached, so a card created later
 * (e.g. on switching view) shows them at once instead of fading in from blank.
 */
const loadedUrls = new Set<string>();

/** For tests. */
export function clearLoadedBackgrounds(): void {
  loadedUrls.clear();
}

/**
 * Full-bleed card background. Two <img> layers cross-fade when the URL changes (View Assist
 * rotates backgrounds), and the new image is only revealed once it has loaded, so there is never a
 * blank frame. Uses <img> + object-fit rather than CSS url() so config values never end up in CSS.
 */
export class CardBackground extends LitElement {
  @property() public url?: string;

  /** A solid colour (validated hex) under any image. */
  @property() public color?: string;

  @property() public fit: BackgroundFit = 'cover';

  /** Darkening overlay, 0-90 (%). */
  @property({ type: Number }) public dim = 0;

  /** URLs of the two layers, and which one is visible. */
  @state() private _layers: [string | undefined, string | undefined] = [undefined, undefined];

  @state() private _active: 0 | 1 = 0;

  /** The first image was already loaded: show it without the fade. */
  @state() private _instant = false;

  protected override willUpdate(changedProps: PropertyValues): void {
    if (!changedProps.has('url')) return;
    if (!this.url) {
      this._layers = [undefined, undefined];
      return;
    }
    if (this.url === this._layers[this._active]) return;
    if (!this._layers[this._active] && loadedUrls.has(this.url)) {
      // Nothing shown yet and the image is cached: show it immediately.
      const layers: [string | undefined, string | undefined] = [undefined, undefined];
      layers[this._active] = this.url;
      this._layers = layers;
      this._instant = true;
      return;
    }
    // Load into the hidden layer; _loaded() swaps it in.
    const next = this._active === 0 ? 1 : 0;
    const layers: [string | undefined, string | undefined] = [...this._layers];
    layers[next] = this.url;
    this._layers = layers;
  }

  private _loaded(index: 0 | 1): void {
    const url = this._layers[index];
    if (url) loadedUrls.add(url);
    if (url === this.url) this._active = index;
    // Re-enable the cross-fade for the next rotation (no visual change: it's already opaque).
    this._instant = false;
  }

  protected override render() {
    const color = this.color
      ? html`<div class="color" style=${styleMap({ background: this.color })}></div>`
      : nothing;
    if (!this.url) return color;
    return html`
      ${color}
      ${([0, 1] as const).map((index) =>
        this._layers[index]
          ? html`<img
              class=${classMap({ visible: index === this._active, instant: this._instant })}
              src=${this._layers[index]!}
              alt=""
              style=${styleMap({ objectFit: this.fit })}
              @load=${() => this._loaded(index)}
            />`
          : nothing,
      )}
      ${this.dim > 0 ? html`<div class="dim" style=${styleMap({ opacity: String(this.dim / 100) })}></div>` : nothing}
    `;
  }

  static override styles = css`
    :host {
      position: absolute;
      inset: 0;
      overflow: hidden;
      pointer-events: none;
      border-radius: inherit;
    }
    img {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      opacity: 0;
      transition: opacity var(--va-background-transition, 1s) ease-in-out;
    }
    img.visible {
      opacity: 1;
    }
    img.instant {
      transition: none;
    }
    .color,
    .dim {
      position: absolute;
      inset: 0;
      background: var(--va-background-dim-color, #000);
    }
  `;
}

safeDefine('va-card-background', CardBackground);
