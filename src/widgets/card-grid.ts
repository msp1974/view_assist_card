import {
  mdiFormatVerticalAlignBottom,
  mdiFormatVerticalAlignCenter,
  mdiFormatVerticalAlignTop,
  mdiViewGridOutline,
  mdiViewGridPlusOutline,
} from '@mdi/js';
import { css, html, nothing, type PropertyValues } from 'lit';
import { state } from 'lit/decorators.js';
import { classMap } from 'lit/directives/class-map.js';
import { styleMap } from 'lit/directives/style-map.js';
import { localize } from '../localize/localize';
import type { LovelaceCardConfig } from '../types/ha';
import {
  horizontalAlignField,
  isHorizontalAlign,
  validateHorizontalAlign,
  type HorizontalAlign,
} from '../utils/align';
import { formSection, iconChoice } from '../utils/form-sections';
import {
  isSolidSurface,
  MAX_TRANSPARENCY,
  surfaceBackground,
  surfaceStyles,
  transparencySelector,
  validateTransparency,
} from '../utils/surface';
import {
  isVaPlaceholder,
  isWholePlaceholder,
  resolveWholePlaceholder,
} from '../viewassist/placeholders';
import { isViewAssistDevice } from '../viewassist/store';
import { VAWidget, defineWidget } from './base-widget';
import { CARD_ITEM_TYPE, type CardWidgetConfig } from './card';
import type { VAStatus } from '../viewassist/types';
import type { WidgetConfig } from './types';

export const CARD_GRID_TYPE = 'card_grid';

/** Where the cards sit in the widget's box when it fills the box (the grid's "stretch"). */
export const CARD_VERTICAL_ALIGNS = ['top', 'middle', 'bottom'] as const;
export type CardVerticalAlign = (typeof CARD_VERTICAL_ALIGNS)[number];

const CARD_VERTICAL_ICONS: Record<CardVerticalAlign, string> = {
  top: mdiFormatVerticalAlignTop,
  middle: mdiFormatVerticalAlignCenter,
  bottom: mdiFormatVerticalAlignBottom,
};

/** The most cards side by side, however wide the widget. */
export const MAX_COLUMNS = 6;
/** Narrower than this (px), a card is too cramped: fewer columns are used. */
export const MIN_CARD_WIDTH = 180;
/**
 * Cards in a 1 or 2 column layout are capped (a button card shouldn't fill the screen): as grid
 * tracks, a card spans `span` of `tracks`. One column: up to 50% of the width (2 of 4 tracks);
 * two: up to 40% each (4 of 10). Only where 3 cards would fit, else they share the width, and
 * never with `max_size`.
 */
const CAPPED_TRACKS: Record<number, { tracks: number; span: number }> = {
  1: { tracks: 4, span: 2 },
  2: { tracks: 10, span: 4 },
};
const CAP_MIN_FIT = 3;
/** The narrowest (% of the widget's width) `_fit()` makes the cards to avoid clipping. */
export const MIN_FIT_WIDTH = 20;
/** `_fit()`'s search steps for the widest width that fits (80% / 2^7: within 1% of it). */
const FIT_STEPS = 7;
/** `.scroller`'s padding (top + bottom), room for the cards' shadows. */
const SCROLLER_PADDING = 8;
/** The default `--va-card-grid-gap` (px), for counting the columns that fit. */
const GAP = 8;

/** The widget's box, as far as the layout cares. */
export interface CardGridShape {
  /** The most columns of at least MIN_CARD_WIDTH that fit across. */
  maxColumns: number;
  /** Taller than wide (e.g. one column of a grid). */
  portrait: boolean;
}

export interface CardGridLayout {
  /** Cards in the longest row. */
  columns: number;
  /** Cards in each row, top to bottom (no two differ by more than one). */
  rows: number[];
  /** Grid tracks across (CSS grid columns). */
  tracks: number;
  /** Tracks each card spans: 2 (half-columns, so a short row can sit centred), or capped. */
  span: number;
}

/** The shape of a box of this size. */
export function cardGridShape(width: number, height: number): CardGridShape {
  return {
    maxColumns: Math.max(
      1,
      Math.min(MAX_COLUMNS, Math.floor((width + GAP) / (MIN_CARD_WIDTH + GAP))),
    ),
    portrait: height > width,
  };
}

/**
 * The most symmetrical arrangement of `count` cards: close to square, with more columns than
 * rows (more rows than columns in a portrait box), preferring a column count that fills every row
 * (3 cards: one row of 3; 8: 4 + 4; 10: 5 + 5), never more columns than fit. Rows are balanced
 * (they differ by at most one card) and the longer ones are placed symmetrically where they can
 * be (7 cards: 2, 3, 2; 11: 4, 3, 4), else at the top. `capped: false` (`max_size`) keeps that
 * arrangement but lets 1 or 2 columns share the whole width.
 */
export function cardGridLayout(
  count: number,
  shape: CardGridShape = { maxColumns: MAX_COLUMNS, portrait: false },
  capped = true,
): CardGridLayout {
  const grid = (columns: number) =>
    (capped && shape.maxColumns >= CAP_MIN_FIT && CAPPED_TRACKS[columns]) || {
      tracks: columns * 2,
      span: 2,
    };
  if (count < 1) return { columns: 1, rows: [], ...grid(1) };
  const base = Math.ceil(Math.sqrt(count));
  let columns = count % base && count % (base + 1) === 0 ? base + 1 : base;
  // Portrait turns the landscape arrangement on its side: its rows become the columns.
  if (shape.portrait) columns = Math.ceil(count / columns);
  columns = Math.max(1, Math.min(columns, shape.maxColumns, MAX_COLUMNS));
  const rowCount = Math.ceil(count / columns);
  const short = Math.floor(count / rowCount);
  const extra = count % rowCount;
  const long = new Set<number>();
  if ((rowCount - extra) % 2 === 0) {
    // The longer rows as a block in the middle.
    for (let i = 0; i < extra; i++) long.add((rowCount - extra) / 2 + i);
  } else if (extra % 2 === 0) {
    // Half at the top, half at the bottom.
    for (let i = 0; i < extra / 2; i++) long.add(i).add(rowCount - 1 - i);
  } else {
    for (let i = 0; i < extra; i++) long.add(i);
  }
  const rows = Array.from({ length: rowCount }, (_, i) => (long.has(i) ? short + 1 : short));
  const longest = Math.max(...rows);
  return { columns: longest, rows, ...grid(longest) };
}

/** Several Home Assistant cards, arranged automatically by how many there are. */
export interface CardGridWidgetConfig extends WidgetConfig {
  type: 'card_grid';
  /**
   * The cards, in order (any Lovelace card configs, as in HA's stack cards), or a `{va:path}`
   * placeholder for a list of them in the View Assist device's status.
   */
  cards?: LovelaceCardConfig[] | string;
  /** Where a row with fewer cards sits across the widget (default center). */
  align?: HorizontalAlign;
  /** Where the cards sit in the widget's box when it fills the box (default middle). */
  card_vertical_align?: CardVerticalAlign;
  /** The widget's background (the theme's card background), 0-100 (default 100: none). */
  transparency?: number;
  /** Each card's own background, as a card item's `transparency` (default 0: solid). */
  card_transparency?: number;
  /**
   * Cards fill the width, keeping their own height / aspect ratio (no 40% / 50% cap in 1 or 2
   * columns; still narrowed if the rows would run off the bottom); default false.
   */
  max_size?: boolean;
}

const isCardConfig = (card: unknown): card is LovelaceCardConfig =>
  !!card &&
  typeof card === 'object' &&
  !Array.isArray(card) &&
  typeof (card as { type?: unknown }).type === 'string';

/**
 * The cards to show: the `cards` list, or the value a `{va:path}` placeholder (View Assist) or
 * `{var:name}` (a card variable, e.g. a template) names: a list of card configs, or one card.
 * Entries that aren't card configs are left out (the value isn't checked by `setConfig`).
 */
export function cardList(
  cards: CardGridWidgetConfig['cards'],
  status: VAStatus | undefined,
  vars: Readonly<Record<string, unknown>> = {},
): LovelaceCardConfig[] {
  if (Array.isArray(cards)) return cards;
  if (!isWholePlaceholder(cards)) return [];
  const value = resolveWholePlaceholder(cards, { va: status, vars });
  const list: unknown[] = Array.isArray(value) ? value : value === undefined ? [] : [value];
  return list.filter(isCardConfig);
}

/**
 * Lays its cards out automatically (`cardGridLayout()`, by their number and the widget's box),
 * each card at its own height. Each card is a
 * `va-card-widget-card` (the embedded card item), so placeholders, not-installed custom cards
 * and rebuilds work as for a card in the card's own widget list.
 */
class CardGridWidget extends VAWidget<CardGridWidgetConfig> {
  /** One card item config per card, kept between renders so the cards aren't rebuilt. */
  private _items: CardWidgetConfig[] = [];

  /** The box's shape, measured before the first render and on resize (undefined: unknown). */
  @state() private _shape?: CardGridShape;

  private _resizeObserver?: ResizeObserver;

  /** Re-fits when the box or the cards change size (cards load and draw after we render). */
  private _fitObserver?: ResizeObserver;

  private _observedGrid?: HTMLElement;

  public override connectedCallback(): void {
    super.connectedCallback();
    if (typeof ResizeObserver === 'undefined') return;
    this._resizeObserver ??= new ResizeObserver(([entry]) => {
      if (entry) this._setShape(entry.contentRect.width, entry.contentRect.height);
    });
    this._resizeObserver.observe(this);
    this._fitObserver ??= new ResizeObserver(() => this._fit());
    this._fitObserver.observe(this);
    if (this._observedGrid) this._fitObserver.observe(this._observedGrid);
  }

  public override disconnectedCallback(): void {
    super.disconnectedCallback();
    this._resizeObserver?.disconnect();
    this._fitObserver?.disconnect();
  }

  protected override updated(changedProps: PropertyValues): void {
    super.updated(changedProps);
    const grid = this.renderRoot.querySelector<HTMLElement>('.grid') ?? undefined;
    if (grid !== this._observedGrid) {
      if (this._observedGrid) this._fitObserver?.unobserve(this._observedGrid);
      if (grid) this._fitObserver?.observe(grid);
      this._observedGrid = grid;
    }
    // Before paint, so the first frame already fits (every `hass` renders too: skip those).
    if (changedProps.has('config') || changedProps.has('va') || changedProps.has('_shape')) {
      this._fit();
    }
  }

  /**
   * Cards whose height follows their width (button cards, pictures) can make the rows taller
   * than the widget's box, clipping the last row. Narrows the grid (a % width, placed by
   * `align`) to the widest that fits, down to MIN_FIT_WIDTH. Heights needn't be proportional
   * (HA's camera player caps a video's height, so a slightly narrower camera card is no
   * shorter), so it first checks the narrowest width: if that isn't shorter either (fixed-height
   * cards), narrowing can't help and the full width is kept (the box scrolls); else it searches
   * between the two. Synchronous layout reads, so no frame is drawn in between.
   */
  private _fit(): void {
    const grid = this._observedGrid;
    const scroller = grid?.parentElement;
    if (!grid || !scroller) return;
    grid.style.removeProperty('width');
    const room = scroller.clientHeight - SCROLLER_PADDING;
    const height = grid.offsetHeight;
    if (room <= 0 || height <= room) return;
    const heightAt = (width: number) => {
      grid.style.width = `${width}%`;
      return grid.offsetHeight;
    };
    const narrowest = heightAt(MIN_FIT_WIDTH);
    if (narrowest >= height) {
      grid.style.removeProperty('width');
      return;
    }
    if (narrowest > room) return; // Kept at the narrowest: as little overflow as there can be.
    let fits = MIN_FIT_WIDTH;
    let tooWide = 100;
    for (let step = 0; step < FIT_STEPS; step++) {
      const width = Math.round(((fits + tooWide) / 2) * 10) / 10;
      if (width <= fits || width >= tooWide) break;
      if (heightAt(width) <= room) fits = width;
      else tooWide = width;
    }
    grid.style.width = `${fits}%`;
  }

  /** Re-renders only when the shape changes, not on every pixel of a resize. */
  private _setShape(width: number, height: number): void {
    if (!width) return;
    const shape = cardGridShape(width, height);
    if (shape.maxColumns !== this._shape?.maxColumns || shape.portrait !== this._shape?.portrait) {
      this._shape = shape;
    }
  }

  // Every `hass` goes on to the cards, which filter it themselves (as the card item does).
  protected override shouldUpdate(): boolean {
    return !!this.config;
  }

  /** `cards` is a `{va:...}` placeholder, so View Assist changes may change the cards. */
  private get _fromVa(): boolean {
    return isVaPlaceholder(this.config.cards);
  }

  /** `cards` is a `{var:...}` card variable (e.g. a template giving a list of cards). */
  private get _fromVars(): boolean {
    return isWholePlaceholder(this.config.cards) && !this._fromVa;
  }

  /**
   * On a registered View Assist device the status arrives after the card first renders: until
   * then a `{va:...}` list has no cards yet, so nothing is drawn rather than the empty message.
   * The same while a template variable has no first result.
   */
  private get _waitingForVa(): boolean {
    if (this._fromVars) return !!this.variables?.pending;
    return this._fromVa && !this.va && !this.preview && isViewAssistDevice();
  }

  protected override willUpdate(changedProps: PropertyValues): void {
    // First paint must be final: measure the box now rather than reflow once observed.
    if (!this._shape && this.isConnected) {
      const { width, height } = this.getBoundingClientRect();
      this._setShape(width, height);
    }
    if (
      changedProps.has('config') ||
      (changedProps.has('va') && this._fromVa) ||
      (changedProps.has('variables') && this._fromVars)
    ) {
      const transparency = this.config.card_transparency || undefined;
      this._items = cardList(this.config.cards, this.va, this.variables?.values).map(
        (card, index) => {
          const previous = this._items[index];
          // A card item rebuilds its card only when `card` changes, so a new transparency alone
          // just restyles it.
          return previous &&
            previous.transparency === transparency &&
            JSON.stringify(previous.card) === JSON.stringify(card)
            ? previous
            : { type: CARD_ITEM_TYPE, card, transparency };
        },
      );
    }
  }

  protected override render() {
    const transparency = this.config.transparency ?? MAX_TRANSPARENCY;
    // Fully see-through (the default) is no background at all: no padding either.
    const background = transparency < MAX_TRANSPARENCY;
    const cardAlign = CARD_VERTICAL_ALIGNS.includes(this.config.card_vertical_align!)
      ? this.config.card_vertical_align!
      : 'middle';
    const align = isHorizontalAlign(this.config.align) ? this.config.align : 'center';
    const { tracks, span, rows } = cardGridLayout(
      this._items.length,
      this._shape,
      !this.config.max_size,
    );
    // Each card spans `span` tracks (two half-columns, or a capped width); the free tracks of a
    // row go before it (right), split either side (centre, so a row one card short sits between
    // the cards of a full row) or after it (left).
    const places: { column: number; row: number }[] = [];
    rows.forEach((length, row) => {
      const free = tracks - length * span;
      const offset = align === 'left' ? 0 : align === 'right' ? free : free / 2;
      for (let i = 0; i < length; i++) {
        places.push({ column: offset + span * i + 1, row: row + 1 });
      }
    });
    return html`
      <div
        class=${classMap({
          cards: true,
          surface: background,
          solid: background && isSolidSurface(transparency),
        })}
        style=${styleMap({
          '--surface-background': background ? surfaceBackground(transparency) : undefined,
        })}
      >
        <div class="scroller ${cardAlign}">
          ${
            this._items.length
              ? html`<div
                  class="grid"
                  style=${styleMap({
                    gridTemplateColumns: `repeat(${tracks}, minmax(0, 1fr))`,
                    // Narrowed by _fit(): kept where align puts it.
                    marginLeft: align === 'left' ? undefined : 'auto',
                    marginRight: align === 'right' ? undefined : 'auto',
                  })}
                >
                  ${this._items.map(
                    (item, index) => html`
                      <va-card-widget-card
                        style=${styleMap({
                          gridColumn: `${places[index]!.column} / span ${span}`,
                          gridRow: String(places[index]!.row),
                        })}
                        .hass=${this.hass}
                        .va=${this.va}
                        .variables=${this.variables}
                        .preview=${this.preview}
                        .config=${item}
                      ></va-card-widget-card>
                    `,
                  )}
                </div>`
              : this._waitingForVa
                ? nothing
                : this._renderEmpty()
          }
        </div>
      </div>
    `;
  }

  /** No cards: says so on the screen too; in the editor preview, also where to add them. */
  private _renderEmpty() {
    return html`
      <div class="empty" role="status">
        <ha-svg-icon .path=${mdiViewGridOutline}></ha-svg-icon>
        <div>${localize(this.hass, 'widgets.card_grid.empty')}</div>
        ${
          this.preview
            ? html`<div class="hint">${localize(this.hass, 'widgets.card_grid.empty_hint')}</div>`
            : nothing
        }
      </div>
    `;
  }

  static override styles = [
    VAWidget.styles,
    surfaceStyles,
    css`
      :host {
        width: 100%;
      }
      /* Fills its grid box (or, anchored there, is as tall as its cards). */
      .cards {
        height: var(--va-item-height, 100%);
        max-height: var(--va-item-max-height, 100%);
        flex: none;
        display: flex;
        flex-direction: column;
        box-sizing: border-box;
        min-height: 0;
      }
      .surface {
        padding: var(--va-card-grid-padding, clamp(8px, 1.5cqi, 24px));
      }
      /* More cards than fit scroll inside the widget, so the card header stays put. */
      .scroller {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        overflow: var(--va-item-overflow, auto);
        /*
         * The grid layout's vertical alignment places the widget. Filling its box (the default),
         * card_vertical_align puts the cards at its top, middle or bottom (safe: overflowing
         * cards scroll from the top). Anchored, the widget is only as tall as its cards.
         */
        justify-content: safe center;
        /* Room for the cards' shadows at the edges. */
        padding: 4px;
        margin: -4px;
      }
      .scroller.top {
        justify-content: flex-start;
      }
      .scroller.bottom {
        justify-content: safe flex-end;
      }
      /*
       * Tracks from cardGridLayout(), each card placed inline: two half-columns per card, so
       * shorter rows can sit centred under longer ones (or a capped width in 1-2 columns).
       */
      .grid {
        flex: none;
        /* Explicit, as the auto margins (for _fit()'s narrowing) stop the flex stretch. */
        width: 100%;
        display: grid;
        align-items: start;
        column-gap: var(--va-card-grid-gap, 8px);
        row-gap: var(--va-card-grid-gap, 8px);
      }
      .grid > va-card-widget-card {
        min-width: 0;
        /* Each card at its own height, whatever the grid box around this widget sets. */
        --va-item-height: auto;
        --va-item-max-height: none;
        --va-item-align: flex-start;
        --va-item-card-overflow: visible;
      }
      /* Centred where the cards would be, sized with the card like other widgets' messages. */
      .empty {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.4em;
        padding: 1em;
        text-align: center;
        color: var(--secondary-text-color);
        font-size: clamp(16px, 2.4cqi, 32px);
      }
      .empty ha-svg-icon {
        --mdc-icon-size: 2.4em;
        width: 2.4em;
        height: 2.4em;
        opacity: 0.6;
      }
      .hint {
        font-size: 0.75em;
      }
    `,
  ];
}

export const cardGridWidget = defineWidget<CardGridWidgetConfig>(
  {
    type: CARD_GRID_TYPE,
    element: 'va-card-widget-card-grid',
    icon: mdiViewGridPlusOutline,
    defaults: {
      align: 'center',
      card_vertical_align: 'middle',
      transparency: MAX_TRANSPARENCY,
      card_transparency: 0,
      max_size: false,
    },
    stub: { type: CARD_GRID_TYPE },
    // The cards list, with HA's card picker and card editor.
    editorElement: 'va-card-card-grid-editor',
    describe(t, config) {
      if (isWholePlaceholder(config.cards)) return t('summary_va', { value: config.cards });
      const count = Array.isArray(config.cards) ? config.cards.length : 0;
      return t('summary', { count });
    },
    validate(config) {
      validateHorizontalAlign(config.align, 'card_grid');
      if (
        config.card_vertical_align !== undefined &&
        !CARD_VERTICAL_ALIGNS.includes(config.card_vertical_align)
      ) {
        throw new Error(
          `card_grid: card_vertical_align must be one of ${CARD_VERTICAL_ALIGNS.join(', ')}`,
        );
      }
      validateTransparency('card_grid', config.transparency);
      if (config.max_size !== undefined && typeof config.max_size !== 'boolean') {
        throw new Error('card_grid: max_size must be true or false');
      }
      if (
        config.card_transparency !== undefined &&
        (typeof config.card_transparency !== 'number' ||
          config.card_transparency < 0 ||
          config.card_transparency > MAX_TRANSPARENCY)
      ) {
        throw new Error(
          `card_grid: card_transparency must be a number from 0 to ${MAX_TRANSPARENCY}`,
        );
      }
      const cards: unknown = config.cards;
      if (cards !== undefined) {
        // A {va:...} placeholder: the device's value is only known on the device.
        if (isWholePlaceholder(cards)) return;
        if (!Array.isArray(cards)) {
          throw new Error(
            'card_grid: cards must be a list of cards, or a {va:...} or {var:...} value',
          );
        }
        cards.forEach((card, index) => {
          if (!isCardConfig(card)) {
            throw new Error(`card_grid: cards[${index}] must be a card configuration with a type`);
          }
        });
      }
    },
    // The full page / panel modes, the background switch (the background is just its
    // transparency now) and the column count (now automatic) were removed: old keys are dropped.
    normalize(config) {
      const next = { ...config } as CardGridWidgetConfig & Record<string, unknown>;
      delete next.layout;
      delete next.title;
      delete next.show_background;
      delete next.columns;
      if (Array.isArray(next.cards) && !next.cards.length) delete next.cards;
      return next;
    },
    schema: (t, _config, common) => [
      formSection('layout', [horizontalAlignField(common)]),
      formSection('style', [
        iconChoice(
          'card_vertical_align',
          CARD_VERTICAL_ALIGNS.map((value) => ({
            value,
            label: t(`options.card_vertical_align.${value}`),
            icon: CARD_VERTICAL_ICONS[value],
          })),
        ),
        { name: 'max_size', selector: { boolean: {} } },
        { name: 'transparency', selector: transparencySelector },
        { name: 'card_transparency', selector: transparencySelector },
      ]),
    ],
  },
  CardGridWidget,
);
