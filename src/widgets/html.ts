import { mdiLanguageHtml5 } from '@mdi/js';
import { css, html, nothing, type PropertyValues } from 'lit';
import { createRef, ref } from 'lit/directives/ref.js';
import { styleMap } from 'lit/directives/style-map.js';
import { localize } from '../localize/localize';
import { horizontalAlignField, isHorizontalAlign, validateHorizontalAlign } from '../utils/align';
import type { HorizontalAlign } from '../utils/align';
import { formSection, numberedChoice } from '../utils/form-sections';
import { escapeHtml, sanitizeHtml } from '../utils/html';
import { renderScrollHints, TouchScrollController, touchScrollStyles } from '../utils/touch-scroll';
import {
  isSolidSurface,
  surfaceBackground,
  surfaceStyles,
  transparencySelector,
  validateTransparency,
} from '../utils/surface';
import {
  fillTextPlaceholders,
  hasVaPlaceholders,
  hasVarPlaceholders,
} from '../viewassist/placeholders';
import { VAWidget, defineWidget } from './base-widget';
import type { WidgetConfig } from './types';

/** `full`: the content over the whole box. `panel`: a titled column on a surface. */
export const HTML_LAYOUTS = ['full', 'panel'] as const;
export type HtmlLayout = (typeof HTML_LAYOUTS)[number];

export interface HtmlWidgetConfig extends WidgetConfig {
  type: 'html';
  layout?: HtmlLayout;
  /**
   * The content. `{va:...}` / `{var:...}` are filled as escaped text; scripts, event handler
   * attributes and script URLs are removed (`sanitizeHtml()`).
   */
  html?: string;
  /** Panel only: a heading above the content (none when empty). */
  title?: string;
  align?: HorizontalAlign;
  /** Full only: the theme's card background behind the content (the panel always has it). */
  show_background?: boolean;
  transparency?: number;
}

/** Example content a newly added widget starts with (its `stub`), saved in its `html`. */
export const DEFAULT_HTML =
  '<div><span><ha-icon icon="mdi:star"/></span> Make something marvelous here!</div>';

const DEFAULTS: Partial<HtmlWidgetConfig> = {
  layout: 'full',
  align: 'left',
  show_background: false,
  transparency: 0,
};

const layoutOf = (config: HtmlWidgetConfig): HtmlLayout =>
  config.layout === 'panel' ? 'panel' : 'full';

/**
 * The first style of the content's own shadow root, so a `<style>` in the user's HTML (later in
 * the same root) wins at equal specificity: media scaled down to fit, no margin above the first
 * element or below the last.
 */
const CONTENT_BASE_STYLE =
  ':host{display:block}img,video,svg,canvas{max-width:100%;height:auto}' +
  ':host>:first-child{margin-top:0}:host>:last-child{margin-bottom:0}';

/**
 * HTML from the config, with View Assist values and card variables filled in. The content is
 * rendered in its own shadow root inside the widget, so styles in it only reach the content (and
 * the widget's own styles don't reach into it, apart from inherited text colour, size and
 * alignment).
 */
class HtmlWidget extends VAWidget<HtmlWidgetConfig> {
  private _mount = createRef<HTMLDivElement>();
  private _scroller = createRef<HTMLDivElement>();

  /** Swipe / drag scrolling with momentum and edge fades instead of scrollbars (touchscreens). */
  private _touchScroll = new TouchScrollController(this, () => this._scroller.value);

  /** The filled HTML last turned into content, and that content until it is mounted. */
  private _filled?: string;
  private _pendingContent?: DocumentFragment;

  /** The HTML with its placeholders filled, or undefined while a template has no result yet. */
  private _fill(): string | undefined {
    const source = typeof this.config.html === 'string' ? this.config.html : '';
    const usesVars = hasVarPlaceholders(source);
    if (usesVars && this.variables?.pending) return undefined;
    return fillTextPlaceholders(
      source,
      {
        ...(hasVaPlaceholders(source) ? { va: this.va } : {}),
        ...(usesVars ? { vars: this.variables?.values ?? {} } : {}),
      },
      escapeHtml,
    );
  }

  protected override shouldUpdate(changedProps: PropertyValues): boolean {
    // The base ignores a change of `variables` alone; the content may use them.
    if (changedProps.has('variables') && this.config && hasVarPlaceholders(this.config.html)) {
      return true;
    }
    return super.shouldUpdate(changedProps);
  }

  protected override willUpdate(): void {
    // The host's fallback ratio follows the mode.
    this.dataset.layout = layoutOf(this.config);
    const filled = this._fill();
    // Built only when the filled HTML changes, so a VA or hass update that changes nothing in it
    // leaves the content (and anything the user is reading or scrolling) alone.
    if (filled !== undefined && filled !== this._filled) {
      this._filled = filled;
      this._pendingContent = sanitizeHtml(filled);
    }
  }

  protected override render() {
    const config = this.config;
    const layout = layoutOf(config);
    const panel = layout === 'panel';
    const background = panel || !!config.show_background;
    const title = panel ? config.title?.trim() : undefined;
    const align = isHorizontalAlign(config.align) ? config.align : 'left';
    const empty = !(typeof config.html === 'string' && config.html.trim());

    return html`
      <div
        class="html ${layout} ${background ? 'surface' : ''} ${
          background && isSolidSurface(config.transparency) ? 'solid' : ''
        }"
        style=${styleMap({
          '--surface-background': background ? surfaceBackground(config.transparency) : undefined,
          '--html-align': align,
        })}
      >
        ${title ? html`<div class="title" role="heading" aria-level="2">${title}</div>` : nothing}
        ${
          empty && this.preview
            ? html`<div class="hint">${localize(this.hass, 'widgets.html.empty')}</div>`
            : nothing
        }
        <div class="touch-scroll-area">
          <div class="scroller touch-scroll" ${ref(this._scroller)}>
            <div class="content" ${ref(this._mount)}></div>
          </div>
          ${renderScrollHints()}
        </div>
      </div>
    `;
  }

  protected override updated(): void {
    const mount = this._mount.value;
    const content = this._pendingContent;
    if (!mount || !content) return;
    // Still before paint, so the first frame shows the content.
    this._pendingContent = undefined;
    const root = mount.shadowRoot ?? mount.attachShadow({ mode: 'open' });
    const base = document.createElement('style');
    base.textContent = CONTENT_BASE_STYLE;
    root.replaceChildren(base, content);
    // New content changes what is left to scroll.
    this._touchScroll.updateFades();
  }

  static override styles = [
    VAWidget.styles,
    surfaceStyles,
    touchScrollStyles,
    css`
      /*
       * Sized to its box (a size container) both ways. Without a given height (masonry, editor
       * preview) the host takes a ratio, capped at the height available.
       */
      :host {
        container-type: size;
        width: 100%;
        aspect-ratio: var(--va-html-aspect-ratio, 16 / 9);
        max-height: 100%;
      }
      :host([data-layout='panel']) {
        aspect-ratio: var(--va-html-aspect-ratio, 3 / 4);
      }
      .html {
        box-sizing: border-box;
        height: var(--va-item-height, 100%);
        max-height: var(--va-item-max-height, 100%);
        flex: none;
        overflow: var(--va-item-overflow, hidden);
        display: flex;
        flex-direction: column;
        color: var(--primary-text-color);
        text-align: var(--html-align, left);
        line-height: 1.4;
      }
      /*
       * Content longer than the box scrolls inside it (by swiping, with arrows at the right
       * showing there is more; see touchScrollStyles), so the card header stays put.
       */
      .touch-scroll-area {
        flex: 1 1 auto;
      }
      .hint {
        color: var(--secondary-text-color);
        font-size: max(14px, min(3cqw, 6cqh));
      }

      /* ---- Full layout: the content over the whole box ---- */
      .full .content {
        font-size: var(--va-html-font-size, max(14px, min(3cqw, 6cqh)));
      }
      .full.surface {
        padding: var(--va-html-padding, max(12px, min(3cqw, 4cqh)));
      }

      /* ---- Panel layout: a third-width column, titled, on a surface ---- */
      /* Height budget, roughly: padding 6 + title 8 (with its gap) + content (cqh). */
      .panel {
        gap: max(8px, min(3cqw, 2cqh));
        padding: var(--va-html-padding, max(12px, min(5cqw, 3cqh)));
      }
      .title {
        flex: none;
        font-size: var(--va-html-title-font-size, max(16px, min(8cqw, 5cqh)));
        font-weight: var(--ha-font-weight-medium, 500);
        line-height: 1.2;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .panel .content {
        font-size: var(--va-html-font-size, max(13px, min(5.5cqw, 3.5cqh)));
      }
    `,
  ];
}

export const htmlWidget = defineWidget<HtmlWidgetConfig>(
  {
    type: 'html',
    element: 'va-card-widget-html',
    icon: mdiLanguageHtml5,
    defaults: DEFAULTS,
    stub: { type: 'html', html: DEFAULT_HTML },
    describe: (t, config) => {
      const title = config.layout === 'panel' ? config.title?.trim() : undefined;
      return [title || t('name'), t(`options.layout.${layoutOf(config)}`)].join(' · ');
    },
    // The panel always has its background; the title is the panel's only.
    normalize(config) {
      const next = { ...config };
      // Removed: sizes belong in the HTML (its own <style> or inline styles).
      delete (next as { font_size?: unknown }).font_size;
      if (next.layout === 'panel') delete next.show_background;
      else {
        delete next.title;
        if (!next.show_background) delete next.transparency;
      }
      return next;
    },
    validate(config) {
      if (config.layout !== undefined && !HTML_LAYOUTS.includes(config.layout)) {
        throw new Error(`html: layout must be one of ${HTML_LAYOUTS.join(', ')}`);
      }
      if (config.html !== undefined && typeof config.html !== 'string') {
        throw new Error('html: html must be text');
      }
      if (config.title !== undefined && typeof config.title !== 'string') {
        throw new Error('html: title must be text');
      }
      if (config.show_background !== undefined && typeof config.show_background !== 'boolean') {
        throw new Error('html: show_background must be true or false');
      }
      validateHorizontalAlign(config.align, 'html');
      validateTransparency('html', config.transparency);
    },
    schema: (t, config, common) => {
      const panel = config.layout === 'panel';
      return [
        formSection('layout', [horizontalAlignField(common)]),
        formSection('style', [
          // The `layout` option, shown as "Mode".
          numberedChoice(
            'layout',
            HTML_LAYOUTS.map((value) => ({ value, label: t(`options.layout.${value}`) })),
          ),
          ...(panel ? [] : [{ name: 'show_background', selector: { boolean: {} } }]),
          ...(panel || config.show_background
            ? [{ name: 'transparency', selector: transparencySelector }]
            : []),
        ]),
        formSection('settings', [
          ...(panel ? [{ name: 'title', selector: { text: {} } }] : []),
          // HA's code editor, as the core Markdown card's content field. `preview: false` drops
          // its Jinja test rendering (current HA), which isn't how this widget fills the HTML.
          { name: 'html', selector: { template: { preview: false } } },
        ]),
      ];
    },
  },
  HtmlWidget,
);
