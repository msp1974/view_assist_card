import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { classMap } from 'lit/directives/class-map.js';
import { property, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import { styleMap } from 'lit/directives/style-map.js';
import { html as staticHtml, unsafeStatic } from 'lit/static-html.js';
import {
  CARD_DESCRIPTION,
  CARD_NAME,
  CARD_TYPE,
  CARD_VERSION,
  DOCUMENTATION_URL,
  EDITOR_TYPE,
} from './const';
import './background/background';
import {
  backgroundColor,
  backgroundUrl,
  isDarkColor,
  resolveBackground,
} from './background/config';
import type { ResolvedBackgroundConfig } from './background/types';
import { ViewAssistCardEditor } from './editor/view-assist-card-editor';
import { resolveHeader } from './header/config';
import './header/header';
import type { ResolvedHeaderConfig } from './header/types';
import { getLayout, normalizeLayout, type LayoutConfig, type LayoutDefinition } from './layouts';
import { localize } from './localize/localize';
import {
  configNames,
  DEFAULT_CONFIG_NAME,
  getDisplayConfig,
  getPreviewConfigName,
  selectConfigName,
  subscribePreviewConfigName,
  validateConfigs,
  validateVersion,
} from './configs';
import { migrateConfig } from './migrate';
import {
  isNightMode,
  nightFilter,
  resolveNightMode,
  type ResolvedNightModeConfig,
} from './night-mode';
import { menuSide, type CardMenu } from './menu/menu';
import type { DisplayConfig, NamedDisplayConfig, ViewAssistCardConfig } from './types/config';
import type {
  HomeAssistant,
  LovelaceCard,
  LovelaceCardEditor,
  LovelaceGridOptions,
} from './types/ha';
import { safeDefine } from './utils/define';
import { ViewportFitController } from './utils/viewport-fit';
import { ViewAssistController } from './viewassist/controller';
import { ScreenTapController } from './viewassist/screen-taps';
import { validateVariables, type CardVariablesConfig } from './variables/config';
import { VariablesController } from './variables/controller';
import { resolveWidgetVars, usesVarOptions, withoutVarOptions } from './variables/widgets';
import { getWidget, type WidgetConfig } from './widgets';

const DEFAULT_GRID_OPTIONS: LovelaceGridOptions = {
  columns: 12,
  rows: 4,
  min_columns: 3,
  min_rows: 2,
};

/** Card state after validation, with layout/widget defaults applied once (stable identities). */
interface ResolvedConfig {
  background: ResolvedBackgroundConfig;
  header?: ResolvedHeaderConfig;
  layout: LayoutConfig;
  widgets: WidgetConfig[];
  nightMode: ResolvedNightModeConfig;
}

/** Validate one configuration (throwing for setConfig) and apply defaults. */
function resolveDisplay(config: DisplayConfig): ResolvedConfig {
  if (config.widgets !== undefined && !Array.isArray(config.widgets)) {
    throw new Error('widgets must be a list');
  }
  const layout = normalizeLayout(config.layout);
  const layoutDef = getLayout(layout.type);
  layoutDef?.validate?.({ ...layoutDef.defaults, ...layout });
  const widgets = (config.widgets ?? []).map((widget, index) => {
    if (!widget || typeof widget !== 'object' || typeof widget.type !== 'string') {
      throw new Error(`Widget ${index + 1} must have a type`);
    }
    const definition = getWidget(widget.type);
    // Options using card variables are checked when drawn, once their values are known.
    definition?.validate?.(usesVarOptions(widget) ? withoutVarOptions(widget) : widget);
    layoutDef?.placement?.validate(widget.placement, `Widget ${index + 1} (${widget.type})`);
    return definition ? { ...definition.defaults, ...widget } : widget;
  });
  return {
    background: resolveBackground(config.background),
    header: resolveHeader(config.header),
    layout: layoutDef ? { ...layoutDef.defaults, ...layout } : layout,
    widgets,
    nightMode: resolveNightMode(config.night_mode),
  };
}

export class ViewAssistCard extends LitElement implements LovelaceCard {
  /* ---------- Lovelace static API ---------- */

  public static getConfigElement(): LovelaceCardEditor {
    return document.createElement(EDITOR_TYPE) as LovelaceCardEditor;
  }

  public static getStubConfig(): Omit<ViewAssistCardConfig, 'type'> {
    return {
      // The clock widget fills the card, so the header shows the weather instead of the time.
      header: { clock: { show: false }, weather: { show: true }, timers: { position: 'right' } },
      layout: { type: 'grid', columns: 1, rows: 1 },
      widgets: [{ type: 'clock' }],
    };
  }

  /* ---------- Properties ---------- */

  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ type: Boolean }) public preview = false;

  /** Set by HA (`hui-card`): `panel` when this is the single card of a panel view. */
  @property({ attribute: false }) public layout?: string;

  /** Every configuration, by name (`default` first), resolved once in setConfig. */
  @state() private _configs?: Map<string, ResolvedConfig>;

  /** Each alternate's devices, in order (the first listing a device wins). */
  private _alternates: Pick<NamedDisplayConfig, 'name' | 'devices'>[] = [];

  /** Live View Assist device status (window.viewassist.config); undefined off-device. */
  private _va = new ViewAssistController(this);

  /** The card's variables (card-wide), for embedded cards (templates kept live). */
  private _variables = new VariablesController(this);

  private _variablesConfig?: CardVariablesConfig;

  /**
   * Each widget using variables in its own options, as last resolved: kept (same object) while
   * its result doesn't change, so it doesn't re-render for other variables.
   */
  private _widgetVars = new WeakMap<
    WidgetConfig,
    { values: unknown; config: WidgetConfig; error?: string }
  >();

  /** Screen taps / long presses, passed to View Assist (not while previewing in the editor). */
  private _screenTaps = new ScreenTapController(this, () => !this.preview);

  /** In a panel view (how View Assist shows the card), fill the screen below the card's top. */
  private _fit = new ViewportFitController(this, () => this.layout === 'panel');

  /* ---------- Lovelace instance API ---------- */

  public setConfig(rawConfig: ViewAssistCardConfig): void {
    if (!rawConfig || typeof rawConfig !== 'object') {
      throw new Error('Invalid configuration');
    }
    const config = migrateConfig(rawConfig);
    validateVersion(config.version);
    validateConfigs(config.alternates);
    validateVariables(config.variables);
    const configs = new Map<string, ResolvedConfig>();
    for (const name of configNames(config)) {
      const display = getDisplayConfig(config, name);
      try {
        configs.set(name, resolveDisplay(display));
      } catch (err) {
        if (name === DEFAULT_CONFIG_NAME) throw err;
        throw new Error(`alternates "${name}": ${(err as Error).message}`, { cause: err });
      }
    }
    this._configs = configs;
    this._variablesConfig = config.variables;
    this._alternates = (config.alternates ?? []).map(({ name, devices }) => ({ name, devices }));
  }

  /** Legacy masonry height, in units of ~50px. */
  public getCardSize(): number {
    return 4;
  }

  /** Sections view grid sizing (12 column grid, 56px rows). */
  public getGridOptions(): LovelaceGridOptions {
    const config = this._configs?.get(DEFAULT_CONFIG_NAME);
    const layout = config && getLayout(config.layout.type);
    return layout?.gridOptions ?? DEFAULT_GRID_OPTIONS;
  }

  /* ---------- Lifecycle ---------- */

  private _unsubscribePreview?: () => void;

  public override connectedCallback(): void {
    super.connectedCallback();
    // In the editor preview, show the configuration being edited.
    this._unsubscribePreview = subscribePreviewConfigName(() => {
      if (this.preview) this.requestUpdate();
    });
  }

  public override disconnectedCallback(): void {
    super.disconnectedCallback();
    this._unsubscribePreview?.();
    this._unsubscribePreview = undefined;
  }

  /**
   * The configuration to draw: the editor's while previewing, else the first alternate listing
   * this View Assist device's name, else the default.
   */
  private get _config(): ResolvedConfig | undefined {
    const configs = this._configs;
    if (!configs) return undefined;
    const preview = this.preview ? getPreviewConfigName() : undefined;
    const name =
      preview && configs.has(preview)
        ? preview
        : selectConfigName(this._alternates, this._va.status?.config?.core?.name);
    return configs.get(name);
  }

  protected override willUpdate(changedProps: PropertyValues): void {
    this._variables.update(this._variablesConfig, this.hass, this._va.status);
    // Same as HA's stack cards: lets CSS restore nested card styling in panel views.
    if (changedProps.has('layout')) {
      this.toggleAttribute('ispanel', this.layout === 'panel');
      this._fit.schedule();
    }
    this.toggleAttribute('screen-taps', this._screenTaps.active);
  }

  /* ---------- Render ---------- */

  // No shouldUpdate filter here: re-rendering only re-binds `hass` on children, and each widget
  // decides for itself whether that hass change matters (see VAWidget.shouldUpdate).
  protected override render() {
    if (!this._config || !this.hass) return nothing;

    const { background, header, layout, widgets, nightMode } = this._config;
    const menuElement = header?.elements.find((element) => element.type === 'menu');
    const layoutDef = getLayout(layout.type);
    // At night the card is black: no background image.
    const night = isNightMode(this._va.status);
    const imageUrl = night ? undefined : backgroundUrl(background, this._va.status);
    const color = night ? undefined : backgroundColor(background);

    return html`
      <ha-card
        class=${classMap({
          'has-background': !!imageUrl,
          'dark-color': !!color && isDarkColor(color),
          night,
        })}
        style=${styleMap({ '--va-night-filter': night ? nightFilter(nightMode.brightness) : null })}
        @va-card-menu-open=${this._openMenu}
      >
        <va-card-background
          .url=${imageUrl}
          .color=${color}
          .fit=${background.fit}
          .dim=${background.dim}
        ></va-card-background>
        ${
          header
            ? html`<va-card-header
                class=${header.overlay ? 'overlay' : ''}
                .hass=${this.hass}
                .config=${header}
                .va=${this._va.status}
                .preview=${this.preview}
              ></va-card-header>`
            : nothing
        }
        <div class="body">
          ${
            layoutDef
              ? this._renderLayout(layout, widgets, layoutDef)
              : this._renderWarning('card.unknown_layout', layout.type)
          }
        </div>
        ${
          menuElement
            ? html`<va-card-menu
                .hass=${this.hass}
                .va=${this._va.status}
                .preview=${this.preview}
                .side=${menuSide(menuElement.position)}
              ></va-card-menu>`
            : nothing
        }
      </ha-card>
    `;
  }

  /** The header's menu element asks for the menu, which covers the whole card. */
  private _openMenu(ev: CustomEvent<HASSDomEvents['va-card-menu-open']>): void {
    ev.stopPropagation();
    this.shadowRoot
      ?.querySelector<CardMenu>('va-card-menu')
      ?.show(ev.detail.trigger, ev.detail.panel);
  }

  private _renderLayout(
    layout: LayoutConfig,
    widgets: WidgetConfig[],
    layoutDef: LayoutDefinition,
  ) {
    const tag = unsafeStatic(layoutDef.element);
    return staticHtml`
      <${tag}
        .config=${layout}
        .hass=${this.hass}
        .va=${this._va.status}
        .preview=${this.preview}
      >
        ${repeat(
          widgets,
          (_widget, index) => index,
          (widget) => this._renderWidget(widget, layoutDef, layout),
        )}
      </${tag}>
    `;
  }

  private _renderWidget(widget: WidgetConfig, layoutDef: LayoutDefinition, layout: LayoutConfig) {
    const slot =
      widget.slot && layoutDef.slots.includes(widget.slot) ? widget.slot : layoutDef.slots[0];
    // Layouts that position items (grid) style each item; others leave it alone.
    const position = layoutDef.placement?.style(widget.placement, layout) ?? {};
    const definition = getWidget(widget.type);
    if (!definition) {
      return this._renderWarning('card.unknown_widget', widget.type, slot, position);
    }
    const { config, error } = this._widgetConfig(widget, definition);
    if (error) return this._renderWarning('card.invalid_widget', error, slot, position);
    // Tags come from our own registry, never from user config, so unsafeStatic is safe here.
    const tag = unsafeStatic(definition.element);
    return staticHtml`
      <${tag}
        slot=${slot}
        style=${styleMap(position)}
        .hass=${this.hass}
        .va=${this._va.status}
        .variables=${this._variables.current}
        .preview=${this.preview}
        .config=${config}
      ></${tag}>
    `;
  }

  /**
   * The widget's config with card variables filled into its own options, validated (a bad value
   * is an error message rather than a broken widget). Widgets without any are passed as-is.
   */
  private _widgetConfig(
    widget: WidgetConfig,
    definition: NonNullable<ReturnType<typeof getWidget>>,
  ): { config: WidgetConfig; error?: string } {
    if (!usesVarOptions(widget)) return { config: widget };
    const values = this._variables.current?.values ?? {};
    const cached = this._widgetVars.get(widget);
    if (cached?.values === values) return cached;
    let config = resolveWidgetVars(widget, definition.defaults, values);
    let error: string | undefined;
    try {
      definition.validate?.(config);
    } catch (err) {
      error = (err as Error).message;
    }
    if (cached && JSON.stringify(cached.config) === JSON.stringify(config)) config = cached.config;
    const next = { values, config, error };
    this._widgetVars.set(widget, next);
    return next;
  }

  private _renderWarning(
    key: string,
    type: string,
    slot?: string,
    position: Record<string, string> = {},
  ) {
    return html`
      <ha-alert alert-type="warning" slot=${slot ?? nothing} style=${styleMap(position)}>
        ${localize(this.hass, key, { type })}
      </ha-alert>
    `;
  }

  /* ---------- Styles ---------- */

  static override styles = css`
    :host {
      display: block;
      height: 100%;
      /*
       * The theme's text colours, captured above ha-card.has-background (which lightens them over
       * photos), for content on its own mostly solid background (e.g. the weather widget's).
       */
      --va-theme-primary-text-color: var(--primary-text-color);
      --va-theme-secondary-text-color: var(--secondary-text-color);
    }
    /*
     * Screen gestures (ScreenTapController): no double-tap zoom, and no text selection or callout
     * from a long press.
     */
    :host([screen-taps]) {
      touch-action: manipulation;
      -webkit-user-select: none;
      user-select: none;
      -webkit-touch-callout: none;
    }
    /* Measured by ViewportFitController; themes can override with --va-card-panel-height. */
    :host([ispanel]) {
      height: var(--va-card-panel-height, var(--va-card-viewport-height, 100%));
    }
    ha-card {
      height: 100%;
      box-sizing: border-box;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      /* Lets widgets size text with cqi units relative to the card width. (Not "size": that would
         collapse the card to zero height in masonry views where height comes from content.) */
      container-type: inline-size;
    }
    ha-card {
      position: relative;
    }
    /* Light text over photos, as on View Assist dashboards; themeable. */
    ha-card.has-background {
      --primary-text-color: var(--va-background-text-color, #fff);
      --secondary-text-color: var(--va-background-secondary-text-color, rgba(255, 255, 255, 0.8));
      text-shadow: var(--va-background-text-shadow, 0 1px 3px rgba(0, 0, 0, 0.4));
    }
    /* Light text on a dark background colour (no shadow: a flat colour doesn't need one). */
    ha-card.dark-color {
      --primary-text-color: var(--va-background-text-color, #fff);
      --secondary-text-color: var(--va-background-secondary-text-color, rgba(255, 255, 255, 0.8));
    }
    /*
     * Night mode (see night-mode.ts): a black card with a dark palette (dark surfaces and cards,
     * light text, dark notepaper), then the whole card dimmed and warmed by one filter, so
     * nothing is bright enough to light up the room. Every colour stays themable.
     */
    ha-card {
      transition: filter 1s;
    }
    ha-card.night {
      background: var(--va-night-background, #000);
      filter: var(--va-night-filter);
      text-shadow: none;
      --ha-card-background: var(--va-night-background, #000);
      --card-background-color: var(--va-night-background, #000);
      --primary-background-color: var(--va-night-background, #000);
      --secondary-background-color: var(--va-night-surface-color, #161616);
      --primary-text-color: var(--va-night-text-color, #e6e6e6);
      --secondary-text-color: var(--va-night-secondary-text-color, #a0a0a0);
      --va-theme-primary-text-color: var(--va-night-text-color, #e6e6e6);
      --va-theme-secondary-text-color: var(--va-night-secondary-text-color, #a0a0a0);
      --rgb-primary-text-color: 230, 230, 230;
      --divider-color: rgba(255, 255, 255, 0.12);
      --va-todo-paper-color: var(--va-night-surface-color, #161616);
      --va-todo-paper-ink-color: var(--va-night-text-color, #e6e6e6);
      --va-todo-paper-line-color: rgba(120, 160, 220, 0.3);
      --va-todo-paper-margin-color: rgba(220, 90, 90, 0.45);
      --va-todo-paper-shadow: none;
    }
    /* Widget panels and embedded cards: a step up from black, so they still read as panels. */
    ha-card.night .body,
    ha-card.night va-card-header {
      --va-card-base-background: var(--va-night-surface-color, #161616);
      --ha-card-background: var(--va-night-surface-color, #161616);
    }
    va-card-header {
      flex: none;
      position: relative;
    }
    /*
     * Overlay: the header is drawn over the content, which then fills the card from the top. The
     * header's empty space lets taps through to the content below; its items still take them.
     */
    va-card-header.overlay {
      position: absolute;
      inset: 0 0 auto;
      z-index: 1;
      pointer-events: none;
    }
    .body {
      flex: 1;
      min-height: 0;
      position: relative;
      /* Theme card background, captured for embedded cards' transparency (see widgets/card.ts). */
      --va-card-base-background: var(--ha-card-background, var(--card-background-color, #fff));
    }
    /* The same for the header's pills (the timers element). */
    va-card-header {
      --va-card-base-background: var(--ha-card-background, var(--card-background-color, #fff));
    }
    /*
     * A panel view squares off its card by setting --ha-card-border-radius/width/box-shadow on it,
     * which every nested card inherits. HA stashes the theme values in --restore-card-* for
     * nested cards (HA's stack cards do the same). Restore them for embedded cards, while our own
     * outer card stays full-bleed.
     */
    :host([ispanel]) .body {
      --ha-card-border-radius: var(--restore-card-border-radius);
      --ha-card-border-width: var(--restore-card-border-width);
      --ha-card-box-shadow: var(--restore-card-box-shadow);
    }
  `;
}

/* ---------- Registration ---------- */

safeDefine(CARD_TYPE, ViewAssistCard);
safeDefine(EDITOR_TYPE, ViewAssistCardEditor);

declare global {
  interface HTMLElementTagNameMap {
    'view-assist-card': ViewAssistCard;
    'view-assist-card-editor': ViewAssistCardEditor;
  }
}

window.customCards = window.customCards ?? [];
if (!window.customCards.some((card) => card.type === CARD_TYPE)) {
  window.customCards.push({
    type: CARD_TYPE,
    name: CARD_NAME,
    description: CARD_DESCRIPTION,
    preview: true,
    documentationURL: DOCUMENTATION_URL,
  });
}

console.info(
  `%c ${CARD_NAME.toUpperCase()} %c ${CARD_VERSION} `,
  'color: white; background: #03a9f4; font-weight: 700;',
  'color: #03a9f4; background: white; font-weight: 700;',
);
