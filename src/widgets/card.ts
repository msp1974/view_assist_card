import { mdiAlertCircleOutline, mdiCardOutline } from '@mdi/js';
import { css, html, nothing, type PropertyValues } from 'lit';
import { state } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';
import type { LovelaceCard, LovelaceCardConfig } from '../types/ha';
import { localize } from '../localize/localize';
import { createCard } from '../utils/cards';
import { MAX_TRANSPARENCY, cardBackground, validateTransparency } from '../utils/surface';
import {
  hasVaPlaceholders,
  hasVarPlaceholders,
  resolvePlaceholdersDetailed,
} from '../viewassist/placeholders';
import { isViewAssistDevice } from '../viewassist/store';
import { VAWidget, defineWidget } from './base-widget';
import type { WidgetConfig } from './types';

export const CARD_ITEM_TYPE = 'card';

/** How long a card with `{va:...}` placeholders waits for a device's View Assist status. */
export const VA_STATUS_WAIT_MS = 10_000;

/**
 * How long a custom card's element may take to be defined before it counts as not installed.
 * Lovelace resources load in parallel with the dashboard, so it may arrive a little after the
 * card first renders (HA waits 2 s too before its "Custom element doesn't exist" error).
 */
export const CUSTOM_CARD_WAIT_MS = 2000;

/** An existing Home Assistant (or custom) card embedded as a widget. */
export interface CardWidgetConfig extends WidgetConfig {
  type: 'card';
  /** Any Lovelace card config. Unset while the user is still picking a card in the editor. */
  card?: LovelaceCardConfig;
  /** Background transparency 0-100 (0 = solid). Only the card background, not its content. */
  transparency?: number;
  /** False removes the card's border (only the border: background and shadow are untouched). */
  show_border?: boolean;
  /** Size of the card's content in percent (100 = as HA draws it). */
  scale?: number;
}

export const MIN_SCALE = 25;
export const MAX_SCALE = 200;

export { MAX_TRANSPARENCY, cardBackground };

export const isCardItem = (config: WidgetConfig): config is CardWidgetConfig =>
  config.type === CARD_ITEM_TYPE;

/** `custom:mushroom-light-card` -> `mushroom-light-card`. */
export const cardTypeName = (card: LovelaceCardConfig | undefined): string | undefined =>
  card?.type?.replace(/^custom:/, '');

/** The element tag of a `custom:` card type (`custom:mushroom-light-card` -> the same). */
const customCardTag = (card: LovelaceCardConfig): string | undefined =>
  typeof card.type === 'string' && card.type.startsWith('custom:')
    ? card.type.slice('custom:'.length)
    : undefined;

/**
 * Hosts a card built by HA's own `createCardElement` (core, custom and error cards all work).
 * Unlike other widgets it forwards every `hass` update: the embedded card filters for itself.
 */
class CardWidget extends VAWidget<CardWidgetConfig> {
  @state() private _element?: LovelaceCard;

  /** Guards against an older async build finishing after a newer one. */
  private _buildId = 0;

  /** The build the current element came from; behind `_buildId` while a build is in flight. */
  private _builtId = 0;

  /** A custom card whose element isn't defined (not installed): shown as an error bar. */
  @state() private _missing?: string;

  /** The card config as built: `config.card` with `{va:...}` placeholders filled. */
  private _resolved?: LovelaceCardConfig;

  /** Whether every placeholder in `_resolved` had a value. */
  private _complete = true;

  /** Whether `config.card` has placeholders, so View Assist changes need a look. */
  private _usesVa = false;

  /** Whether `config.card` uses card variables (`{var:...}`), so their changes need a look. */
  private _usesVars = false;

  /** Pending fallback while waiting for a registered device's View Assist status. */
  private _waitTimer?: number;

  /** Set once the wait has timed out: build with whatever values there are. */
  private _waitedOut = false;

  public override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated && this._mustWait()) this._startWait();
  }

  public override disconnectedCallback(): void {
    super.disconnectedCallback();
    this._stopWait();
  }

  protected override shouldUpdate(): boolean {
    return !!this.config;
  }

  protected override willUpdate(changedProps: PropertyValues): void {
    if (changedProps.has('config')) {
      const old = changedProps.get('config') as CardWidgetConfig | undefined;
      if (!old || JSON.stringify(old.card) !== JSON.stringify(this.config.card)) {
        this._usesVa = hasVaPlaceholders(this.config.card);
        this._usesVars = hasVarPlaceholders(this.config.card);
        this._refresh(true);
      }
    } else if (
      (changedProps.has('va') && this._usesVa) ||
      (changedProps.has('variables') && this._usesVars)
    ) {
      this._refresh(false);
    }
    if (changedProps.has('config')) {
      const background = cardBackground(this.config.transparency);
      if (background) this.style.setProperty('--ha-card-background', background);
      else this.style.removeProperty('--ha-card-background');
      // Inherited by the card (and any cards nested in it), like a panel view squaring its card.
      if (this.config.show_border === false) this.style.setProperty('--ha-card-border-width', '0');
      else this.style.removeProperty('--ha-card-border-width');
    }
    if (this._element) {
      if (changedProps.has('hass') && this.hass) this._element.hass = this.hass;
      if (changedProps.has('preview')) this._element.preview = this.preview;
      // A new placement (anchored or filling) comes with a new config.
      if (changedProps.has('config')) this._setLayout(this._element);
    }
  }

  /**
   * HA's sections view sets `layout = "grid"` on its cards, which makes them fill their grid
   * cell: e.g. the map, iframe and area cards drop their aspect-ratio padding (the map card
   * otherwise adds it under a 100% height, so the map is far taller than its box and centred
   * below the visible part), calendars and logbooks fill and scroll, tiles fix their info
   * height. The same applies here while the card fills its box (`--va-item-height` not auto);
   * anchored (or in a Card Grid) it keeps its own height, so it is left unset.
   */
  private _setLayout(element: LovelaceCard): void {
    const fills = getComputedStyle(this).getPropertyValue('--va-item-height').trim() !== 'auto';
    const layout = fills ? 'grid' : undefined;
    if (element.layout !== layout) element.layout = layout;
  }

  /**
   * On a registered View Assist device, `window.viewassist.config` only arrives after VA's
   * websocket registers, often after the card renders. Building before then would drop every
   * placeholder value (e.g. the entity), so HA builds its "entity not set" error card instead.
   * Wait for the status (with a fallback, in case it never comes); browsers that aren't devices,
   * and the editor preview, build straight away.
   */
  private _mustWait(): boolean {
    if (this._waitedOut) return false;
    // A template variable's first result is on its way from HA (in the preview too).
    if (this._usesVars && this.variables?.pending) return true;
    return this._usesVa && !this.va && !this.preview && isViewAssistDevice();
  }

  private _startWait(): void {
    if (this._waitTimer !== undefined) return;
    this._waitTimer = window.setTimeout(() => {
      this._waitTimer = undefined;
      this._waitedOut = true;
      this._refresh(false);
    }, VA_STATUS_WAIT_MS);
  }

  private _stopWait(): void {
    window.clearTimeout(this._waitTimer);
    this._waitTimer = undefined;
  }

  /**
   * Fill in the placeholders and build or update the card. `force` (the card config changed)
   * always builds. Otherwise (View Assist changed) a changed result updates the card in place (as
   * HA's editor preview does), so it doesn't visibly rebuild. It is built again instead for a
   * different card type, a card that rejects the new config, or when the card was built with
   * values missing: HA then made its error card, which never turns into the real card.
   */
  private _refresh(force: boolean): void {
    if (this._mustWait()) {
      this._startWait();
      return;
    }
    this._stopWait();
    const card = this.config.card;
    // Variables that aren't defined are missing values, like a missing View Assist value.
    const { config: next, complete } =
      card && (this._usesVa || this._usesVars)
        ? resolvePlaceholdersDetailed(card, { va: this.va, vars: this.variables?.values ?? {} })
        : { config: card, complete: true };
    const built = this._element !== undefined || this._buildId > 0;
    if (!force && built && JSON.stringify(next) === JSON.stringify(this._resolved)) return;

    const previous = this._resolved;
    const previousComplete = this._complete;
    this._resolved = next;
    this._complete = complete;
    const element = this._element;
    const settled = this._builtId === this._buildId;
    if (
      !force &&
      element &&
      next &&
      settled &&
      previousComplete &&
      previous?.type === next.type &&
      element.localName !== 'hui-error-card'
    ) {
      try {
        element.setConfig(next);
        return;
      } catch {
        // Fall through to a rebuild, which shows HA's error card for an invalid config.
      }
    }
    void this._build();
  }

  private async _build(): Promise<void> {
    const id = ++this._buildId;
    const card = this._resolved;
    if (!card) {
      this._element = undefined;
      this._missing = undefined;
      return;
    }
    // A custom card that isn't installed would get HA's "configuration error" card. Give its
    // resource a moment to load, then say it needs installing; build it if it is defined later.
    const tag = customCardTag(card);
    if (tag && !customElements.get(tag)) {
      const defined = customElements.whenDefined(tag).then(() => true);
      let timer: number | undefined;
      const timedOut = new Promise<false>((resolve) => {
        timer = window.setTimeout(() => resolve(false), CUSTOM_CARD_WAIT_MS);
      });
      const loaded = await Promise.race([defined, timedOut]);
      window.clearTimeout(timer);
      if (id !== this._buildId) return;
      if (!loaded) {
        this._element = undefined;
        this._missing = cardTypeName(card);
        void defined.then(() => {
          if (id === this._buildId) void this._build();
        });
        return;
      }
    }
    this._missing = undefined;
    const element = await createCard(card, {
      hass: this.hass,
      preview: this.preview,
      onRebuild: () => void this._build(),
    });
    if (element && id === this._buildId) {
      this._setLayout(element);
      this._element = element;
      this._builtId = id;
    }
  }

  protected override render() {
    // The wrapper passes a definite height through, so the card fills a grid box like it does a
    // sections view cell; elsewhere the height is auto and the card keeps its own height.
    // `scale` uses CSS zoom rather than a transform: zoom changes the layout size too, so a scaled
    // card still fills its box (and its own text, icons and spacing grow or shrink with it).
    const scale = this.config.scale;
    const zoom = scale && scale !== 100 ? `${scale}%` : null;
    if (this._missing) {
      return html`
        <div class="missing">
          <div class="missing-bar" role="alert">
            <ha-svg-icon .path=${mdiAlertCircleOutline}></ha-svg-icon>
            <span
              >${localize(this.hass, 'widgets.card.not_installed', { card: this._missing })}</span
            >
          </div>
        </div>
      `;
    }
    return this._element
      ? html`<div class="fill" style=${styleMap({ zoom })}>${this._element}</div>`
      : nothing;
  }

  static override styles = [
    VAWidget.styles,
    css`
      /*
       * In a grid box the card fills it, or (anchored) keeps its own height at the top, middle or
       * bottom. Clipped to the box unless the grid lets items overflow; clip (not hidden) with a
       * margin, so the card's shadow still shows.
       */
      :host {
        width: 100%;
        overflow: var(--va-item-card-overflow, visible);
        overflow-clip-margin: 8px;
      }
      .fill {
        flex: none;
        height: var(--va-item-height, 100%);
      }
      .fill > * {
        height: 100%;
      }
      /*
       * Not installed: a solid, screen-scaled bar at the bottom of the card's area, readable across
       * a room (sizes in cqi of the card width, which ha-card provides).
       */
      .missing {
        height: 100%;
        min-height: 100%;
        display: flex;
        flex-direction: column;
        justify-content: flex-end;
        box-sizing: border-box;
        padding: clamp(8px, 1.5cqi, 24px);
      }
      .missing-bar {
        display: flex;
        align-items: center;
        gap: clamp(10px, 1.5cqi, 24px);
        padding: clamp(12px, 2cqi, 32px) clamp(16px, 2.5cqi, 40px);
        border-radius: var(--ha-card-border-radius, 12px);
        background: var(--va-card-missing-background, var(--error-color, #db4437));
        color: var(--va-card-missing-color, #fff);
        font-size: clamp(1rem, 2.2cqi, 1.9rem);
        font-weight: var(--ha-font-weight-normal, 400);
        line-height: 1.3;
        text-shadow: none;
        box-shadow: 0 1px 6px rgba(0, 0, 0, 0.2);
      }
      .missing-bar ha-svg-icon {
        flex: none;
        --mdc-icon-size: 1.4em;
        width: 1.4em;
        height: 1.4em;
      }
    `,
  ];
}

export const cardWidget = defineWidget<CardWidgetConfig>(
  {
    type: CARD_ITEM_TYPE,
    element: 'va-card-widget-card',
    icon: mdiCardOutline,
    defaults: {},
    stub: { type: CARD_ITEM_TYPE },
    // Edited with HA's card picker/editor (editor/card-item-editor.ts), not ha-form.
    schema: () => [],
    validate(config) {
      const card: unknown = config.card;
      if (
        card !== undefined &&
        (!card || typeof card !== 'object' || typeof (card as { type?: unknown }).type !== 'string')
      ) {
        throw new Error('card: `card` must be a card configuration with a type');
      }
      validateTransparency('card', config.transparency);
      if (config.show_border !== undefined && typeof config.show_border !== 'boolean') {
        throw new Error('card: `show_border` must be true or false');
      }
      const scale: unknown = config.scale;
      if (
        scale !== undefined &&
        (typeof scale !== 'number' || !(scale >= MIN_SCALE && scale <= MAX_SCALE))
      ) {
        throw new Error(`card: \`scale\` must be a percentage from ${MIN_SCALE} to ${MAX_SCALE}`);
      }
    },
    describe: (t, config) => cardTypeName(config.card) ?? t('not_selected'),
  },
  CardWidget,
);
