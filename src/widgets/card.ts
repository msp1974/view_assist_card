import { mdiCardOutline } from '@mdi/js';
import { css, html, nothing, type PropertyValues } from 'lit';
import { state } from 'lit/decorators.js';
import type { LovelaceCard, LovelaceCardConfig } from '../types/ha';
import { createCard } from '../utils/cards';
import { VAWidget, defineWidget } from './base-widget';
import type { WidgetConfig } from './types';

export const CARD_ITEM_TYPE = 'card';

/** An existing Home Assistant (or custom) card embedded as a widget. */
export interface CardWidgetConfig extends WidgetConfig {
  type: 'card';
  /** Any Lovelace card config. Unset while the user is still picking a card in the editor. */
  card?: LovelaceCardConfig;
  /** Background transparency 0-100 (0 = solid). Only the card background, not its content. */
  transparency?: number;
}

export const MAX_TRANSPARENCY = 100;

/**
 * `--ha-card-background` for a transparency level, mixed from the theme's card background, which
 * the main card stores as `--va-card-base-background`. (A property can't reference its own
 * inherited value, so the base is captured one level up.)
 */
export function cardBackground(transparency: number | undefined): string | undefined {
  if (!transparency) return undefined;
  const opacity = MAX_TRANSPARENCY - Math.min(Math.max(transparency, 0), MAX_TRANSPARENCY);
  return `color-mix(in srgb, var(--va-card-base-background) ${opacity}%, transparent)`;
}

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

  protected override shouldUpdate(): boolean {
    return !!this.config;
  }

  protected override willUpdate(changedProps: PropertyValues): void {
    if (changedProps.has('config')) {
      const old = changedProps.get('config') as CardWidgetConfig | undefined;
      if (!old || JSON.stringify(old.card) !== JSON.stringify(this.config.card)) {
        void this._build();
      }
    }
    if (changedProps.has('config')) {
      const background = cardBackground(this.config.transparency);
      if (background) this.style.setProperty('--ha-card-background', background);
      else this.style.removeProperty('--ha-card-background');
    }
    if (this._element) {
      if (changedProps.has('hass') && this.hass) this._element.hass = this.hass;
      if (changedProps.has('preview')) this._element.preview = this.preview;
    }
  }

  private async _build(): Promise<void> {
    const id = ++this._buildId;
    const card = this.config.card;
    if (!card) {
      this._element = undefined;
      return;
    }
    const element = await createCard(card, {
      hass: this.hass,
      preview: this.preview,
      onRebuild: () => void this._build(),
    });
    if (element && id === this._buildId) this._element = element;
  }

  protected override render() {
    // The wrapper passes a definite height through, so the card fills a grid box like it does a
    // sections view cell; elsewhere the height is auto and the card keeps its own height.
    return this._element ? html`<div class="fill">${this._element}</div>` : nothing;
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
      const transparency: unknown = config.transparency;
      if (
        transparency !== undefined &&
        (typeof transparency !== 'number' || transparency < 0 || transparency > MAX_TRANSPARENCY)
      ) {
        throw new Error(`card: transparency must be a number from 0 to ${MAX_TRANSPARENCY}`);
      }
    },
    describe: (t, config) => cardTypeName(config.card) ?? t('not_selected'),
  },
  CardWidget,
);
