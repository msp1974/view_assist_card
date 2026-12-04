import { mdiCardOutline } from '@mdi/js';
import { css, html, nothing, type PropertyValues } from 'lit';
import { state } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';
import type { LovelaceCard, LovelaceCardConfig } from '../types/ha';
import { createCard } from '../utils/cards';
import { MAX_TRANSPARENCY, cardBackground, validateTransparency } from '../utils/surface';
import { hasVaPlaceholders, resolveVaPlaceholdersDetailed } from '../viewassist/placeholders';
import { isViewAssistDevice } from '../viewassist/store';
import { VAWidget, defineWidget } from './base-widget';
import type { WidgetConfig } from './types';

export const CARD_ITEM_TYPE = 'card';

/** How long a card with `{va:...}` placeholders waits for a device's View Assist status. */
export const VA_STATUS_WAIT_MS = 10_000;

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

  /** The card config as built: `config.card` with `{va:...}` placeholders filled. */
  private _resolved?: LovelaceCardConfig;

  /** Whether every placeholder in `_resolved` had a value. */
  private _complete = true;

  /** Whether `config.card` has placeholders, so View Assist changes need a look. */
  private _usesVa = false;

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
        this._refresh(true);
      }
    } else if (changedProps.has('va') && this._usesVa) {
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
    }
  }

  /**
   * On a registered View Assist device, `window.viewassist.config` only arrives after VA's
   * websocket registers, often after the card renders. Building before then would drop every
   * placeholder value (e.g. the entity), so HA builds its "entity not set" error card instead.
   * Wait for the status (with a fallback, in case it never comes); browsers that aren't devices,
   * and the editor preview, build straight away.
   */
  private _mustWait(): boolean {
    return this._usesVa && !this.va && !this.preview && !this._waitedOut && isViewAssistDevice();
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
    const { config: next, complete } =
      card && this._usesVa
        ? resolveVaPlaceholdersDetailed(card, this.va)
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
      return;
    }
    const element = await createCard(card, {
      hass: this.hass,
      preview: this.preview,
      onRebuild: () => void this._build(),
    });
    if (element && id === this._buildId) {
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
    return this._element
      ? html`<div class="fill" style=${styleMap({ zoom })}>${this._element}</div>`
      : nothing;
  }

  static override styles = [
    VAWidget.styles,
    css`
      :host {
        width: 100%;
      }
      .fill,
      .fill > * {
        height: 100%;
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
