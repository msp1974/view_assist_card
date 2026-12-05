import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { property, state } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';
import {
  equalSizes,
  gridAreas,
  gridSize,
  MIN_TRACK_PERCENT,
  trackSizes,
  type GridLayoutConfig,
  type GridPlacement,
} from '../layouts/grid';
import type { LayoutConfig } from '../layouts/types';
import { localize, scopedLocalize } from '../localize/localize';
import type { HomeAssistant } from '../types/ha';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';
import { getWidget, type WidgetConfig } from '../widgets';
import { isCardItem } from '../widgets/card';
import { editorStyles } from './styles';

declare global {
  interface HASSDomEvents {
    'layout-changed': { config: LayoutConfig };
  }
}

type Axis = 'columns' | 'rows';

const KEYS: Record<Axis, 'column_widths' | 'row_heights'> = {
  columns: 'column_widths',
  rows: 'row_heights',
};

/** Keyboard steps (%) for a divider: arrows, and with Shift. */
const STEP = 1;
const BIG_STEP = 5;

/**
 * Interactive picture of the grid layout (experimental): the columns and rows in proportion, each
 * labelled with its %, and a divider between each pair to drag (or move with the arrow keys).
 * Moving a divider trades size between the two tracks beside it, in whole percent, so the total
 * stays 100 and no track goes below MIN_TRACK_PERCENT. The change is saved when the drag ends.
 */
export class GridSizer extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public config?: GridLayoutConfig;

  /** The layout's widgets and cards, drawn in the boxes they fill. */
  @property({ attribute: false }) public widgets: WidgetConfig[] = [];

  /** Sizes while a divider is being dragged (saved on release). */
  @state() private _dragging?: { axis: Axis; sizes: number[] };

  private _frame?: DOMRect;

  protected override willUpdate(changed: PropertyValues): void {
    // A new config (e.g. the grid was resized) ends any drag based on the old one.
    if (changed.has('config') && this._dragging && !this._pointerDown) this._dragging = undefined;
  }

  private _pointerDown = false;

  /** The sizes shown for an axis: being dragged, else configured, else equal. */
  private _sizes(axis: Axis): number[] {
    if (this._dragging?.axis === axis) return this._dragging.sizes;
    const count = gridSize(this.config ?? { type: 'grid' })[axis];
    return trackSizes(this.config?.[KEYS[axis]], count) ?? equalSizes(count);
  }

  protected override render() {
    if (!this.config) return nothing;
    const t = (key: string, values?: Record<string, string | number>) =>
      localize(this.hass, `layouts.grid.sizer.${key}`, values);
    const columns = this._sizes('columns');
    const rows = this._sizes('rows');
    const template = (sizes: number[]) => sizes.map((size) => `minmax(0, ${size}fr)`).join(' ');
    const customised =
      this.config.column_widths !== undefined || this.config.row_heights !== undefined;
    return html`
      <div class="section-title">
        <span>${t('title')}</span>
        ${
          customised
            ? html`<button class="reset" @click=${this._reset}>${t('reset')}</button>`
            : nothing
        }
      </div>
      <p class="secondary help">${t('help', { min: MIN_TRACK_PERCENT })}</p>
      <div
        class="sizer"
        style=${styleMap({ '--columns': template(columns), '--rows': template(rows) })}
      >
        <div class="column-labels" aria-hidden="true">
          ${columns.map((size) => html`<span>${Math.round(size)}%</span>`)}
        </div>
        <div class="row-labels" aria-hidden="true">
          ${rows.map((size) => html`<span>${Math.round(size)}%</span>`)}
        </div>
        <div class="frame">
          <div class="cells">
            ${rows.map((_r, r) =>
              columns.map(
                (_c, c) =>
                  html`<div
                    class="cell"
                    style=${styleMap({ gridRow: String(r + 1), gridColumn: String(c + 1) })}
                  >
                    ${t('box', { row: r + 1, column: c + 1 })}
                  </div>`,
              ),
            )}
            ${this._renderItems()}
          </div>
          ${this._renderDividers('columns', columns, t)} ${this._renderDividers('rows', rows, t)}
        </div>
      </div>
    `;
  }

  /** Each widget or card as a filled block over the boxes it covers, with its name. */
  private _renderItems() {
    const placements = this.widgets.map((w) => w.placement as GridPlacement | undefined);
    return gridAreas(placements, this.config ?? { type: 'grid' }).map((area) => {
      const label = this._label(this.widgets[area.index]);
      return html`<div
        class="item"
        title=${label}
        style=${styleMap({
          gridRow: `${area.row} / span ${area.rowSpan}`,
          gridColumn: `${area.column} / span ${area.columnSpan}`,
        })}
      >
        <span>${label}</span>
      </div>`;
    });
  }

  /** A widget's name; an embedded card's type (as in the widget list). */
  private _label(widget: WidgetConfig): string {
    const definition = getWidget(widget.type);
    if (!definition) return widget.type;
    const t = scopedLocalize(this.hass, `widgets.${widget.type}`);
    return isCardItem(widget)
      ? (definition.describe?.(t, { ...definition.defaults, ...widget }) ?? t('name'))
      : t('name');
  }

  private _renderDividers(
    axis: Axis,
    sizes: number[],
    t: (key: string, values?: Record<string, string | number>) => string,
  ) {
    const total = sizes.reduce((sum, size) => sum + size, 0);
    let position = 0;
    return sizes.slice(0, -1).map((size, index) => {
      position += size;
      const percent = (position / total) * 100;
      const vertical = axis === 'columns';
      return html`
        <div
          class="divider ${vertical ? 'vertical' : 'horizontal'}"
          role="separator"
          tabindex="0"
          aria-orientation=${vertical ? 'vertical' : 'horizontal'}
          aria-label=${t(vertical ? 'between_columns' : 'between_rows', {
            first: index + 1,
            second: index + 2,
          })}
          aria-valuemin="0"
          aria-valuemax="100"
          aria-valuenow=${Math.round(percent)}
          style=${styleMap(vertical ? { left: `${percent}%` } : { top: `${percent}%` })}
          @pointerdown=${(ev: PointerEvent) => this._startDrag(ev, axis, index)}
          @keydown=${(ev: KeyboardEvent) => this._onKey(ev, axis, index)}
        ></div>
      `;
    });
  }

  /* ---------- Dragging ---------- */

  private _startDrag(ev: PointerEvent, axis: Axis, index: number): void {
    const frame = this.shadowRoot?.querySelector('.frame');
    if (!frame) return;
    ev.preventDefault();
    this._frame = frame.getBoundingClientRect();
    this._pointerDown = true;
    this._dragging = { axis, sizes: [...this._sizes(axis)] };
    const target = ev.currentTarget as HTMLElement;
    target.setPointerCapture?.(ev.pointerId);
    const move = (moveEv: PointerEvent) => this._drag(moveEv, axis, index);
    const end = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
      this._pointerDown = false;
      const dragging = this._dragging;
      this._dragging = undefined;
      if (dragging) this._save(axis, dragging.sizes);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  }

  private _drag(ev: PointerEvent, axis: Axis, index: number): void {
    const frame = this._frame;
    if (!frame || !this._dragging) return;
    const length = axis === 'columns' ? frame.width : frame.height;
    if (!length) return;
    const offset = axis === 'columns' ? ev.clientX - frame.left : ev.clientY - frame.top;
    const sizes = this._dragging.sizes;
    const total = sizes.reduce((sum, size) => sum + size, 0);
    const before = sizes.slice(0, index).reduce((sum, size) => sum + size, 0);
    // The divider's position, as a share of the whole, becomes the first track's new size.
    const target = (offset / length) * total - before;
    this._dragging = { axis, sizes: resizePair(sizes, index, target) };
  }

  private _onKey(ev: KeyboardEvent, axis: Axis, index: number): void {
    const step = ev.shiftKey ? BIG_STEP : STEP;
    const back = axis === 'columns' ? 'ArrowLeft' : 'ArrowUp';
    const forward = axis === 'columns' ? 'ArrowRight' : 'ArrowDown';
    const delta = ev.key === back ? -step : ev.key === forward ? step : 0;
    if (!delta) return;
    ev.preventDefault();
    const sizes = this._sizes(axis);
    this._save(axis, resizePair(sizes, index, sizes[index] + delta));
  }

  private _save(axis: Axis, sizes: number[]): void {
    if (!this.config) return;
    fireEvent(this, 'layout-changed', { config: { ...this.config, [KEYS[axis]]: sizes } });
  }

  private _reset(): void {
    if (!this.config) return;
    const config: GridLayoutConfig = { ...this.config };
    delete config.column_widths;
    delete config.row_heights;
    fireEvent(this, 'layout-changed', { config });
  }

  static override styles = [
    editorStyles,
    css`
      :host {
        display: block;
        margin-top: 16px;
      }
      .section-title {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .reset {
        border: none;
        background: none;
        padding: 4px 8px;
        color: var(--primary-color);
        font: inherit;
        font-size: var(--ha-font-size-m, 14px);
        cursor: pointer;
        border-radius: 4px;
      }
      .reset:focus-visible {
        outline: 2px solid var(--primary-color);
      }
      .help {
        margin: 0 0 12px;
      }
      .sizer {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        grid-template-rows: auto auto;
        gap: 4px 8px;
        user-select: none;
      }
      .column-labels {
        grid-column: 2;
        display: grid;
        grid-template-columns: var(--columns);
      }
      .row-labels {
        grid-column: 1;
        grid-row: 2;
        display: grid;
        grid-template-rows: var(--rows);
        min-width: 3em;
      }
      .column-labels span,
      .row-labels span {
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--secondary-text-color);
        font-size: var(--ha-font-size-s, 12px);
        font-variant-numeric: tabular-nums;
      }
      .row-labels span {
        justify-content: flex-end;
      }
      /* The card is usually a landscape wall display. */
      .frame {
        grid-column: 2;
        grid-row: 2;
        position: relative;
        aspect-ratio: 16 / 9;
        border: 1px solid var(--divider-color);
        border-radius: 8px;
        overflow: hidden;
        background: var(--secondary-background-color);
      }
      .cells {
        display: grid;
        height: 100%;
        grid-template-columns: var(--columns);
        grid-template-rows: var(--rows);
      }
      .cell {
        display: flex;
        align-items: center;
        justify-content: center;
        min-width: 0;
        overflow: hidden;
        border-right: 1px dashed var(--divider-color);
        border-bottom: 1px dashed var(--divider-color);
        color: var(--disabled-text-color, var(--secondary-text-color));
        font-size: var(--ha-font-size-xs, 11px);
        white-space: nowrap;
      }
      /* A box in use: filled, with the item's name. Overlapping items both show. */
      .item {
        display: flex;
        align-items: center;
        justify-content: center;
        min-width: 0;
        min-height: 0;
        margin: 3px;
        padding: 2px 6px;
        box-sizing: border-box;
        border-radius: 6px;
        /* A tint over a solid base, so the box numbers underneath don't show through. */
        background:
          linear-gradient(
            rgba(var(--rgb-primary-color, 3, 169, 244), 0.22),
            rgba(var(--rgb-primary-color, 3, 169, 244), 0.22)
          ),
          var(--card-background-color, #fff);
        border: 1px solid rgba(var(--rgb-primary-color, 3, 169, 244), 0.6);
        color: var(--primary-text-color);
        font-size: var(--ha-font-size-s, 12px);
        font-weight: var(--ha-font-weight-medium, 500);
        overflow: hidden;
        pointer-events: none;
      }
      .item span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      /* A wide, invisible hit area around a visible line. */
      .divider {
        position: absolute;
        z-index: 1;
        touch-action: none;
        outline: none;
      }
      .divider::after {
        content: '';
        position: absolute;
        background: var(--primary-color);
        opacity: 0.6;
        border-radius: 2px;
        transition: opacity 0.15s;
      }
      .divider:hover::after,
      .divider:focus-visible::after,
      .divider:active::after {
        opacity: 1;
      }
      .divider.vertical {
        top: 0;
        bottom: 0;
        width: 20px;
        margin-left: -10px;
        cursor: col-resize;
      }
      .divider.vertical::after {
        top: 0;
        bottom: 0;
        left: 8px;
        width: 4px;
      }
      .divider.horizontal {
        left: 0;
        right: 0;
        height: 20px;
        margin-top: -10px;
        cursor: row-resize;
      }
      .divider.horizontal::after {
        left: 0;
        right: 0;
        top: 8px;
        height: 4px;
      }
      .divider:focus-visible::after {
        box-shadow: 0 0 0 2px var(--primary-color);
      }
    `,
  ];
}

/**
 * Give track `index` the size `target` (rounded to whole percent), taking the difference from the
 * track after it, so the pair's total stays the same and neither goes below MIN_TRACK_PERCENT.
 */
export function resizePair(sizes: number[], index: number, target: number): number[] {
  const next = [...sizes];
  const pair = sizes[index] + sizes[index + 1];
  const first = Math.min(Math.max(Math.round(target), MIN_TRACK_PERCENT), pair - MIN_TRACK_PERCENT);
  // A pair too small to keep both at the minimum is left alone.
  if (first < MIN_TRACK_PERCENT || pair - first < MIN_TRACK_PERCENT) return next;
  next[index] = first;
  next[index + 1] = pair - first;
  return next;
}

safeDefine('va-card-grid-sizer', GridSizer);
