import { css, html, LitElement, nothing } from 'lit';
import { property, state } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';
import {
  equalSizes,
  gridAreas,
  gridSize,
  trackSizes,
  type GridArea,
  type GridLayoutConfig,
  type GridPlacement,
} from '../layouts/grid';
import { localize } from '../localize/localize';
import type { HomeAssistant } from '../types/ha';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';
import type { WidgetConfig } from '../widgets';
import { widgetLabel } from './widget-label';

declare global {
  interface HASSDomEvents {
    'placement-changed': { placement: Record<string, unknown> | undefined };
  }
}

/** The boxes an item covers (1-based), without the list index. */
export type Area = Pick<GridArea, 'row' | 'column' | 'rowSpan' | 'columnSpan'>;

export type Edge = 'n' | 's' | 'e' | 'w';

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** The track (1-based) at `fraction` (0-1) along tracks of the given sizes. */
export function trackAt(fraction: number, sizes: readonly number[]): number {
  const total = sizes.reduce((sum, size) => sum + size, 0);
  let edge = 0;
  for (let i = 0; i < sizes.length; i++) {
    edge += sizes[i] / total;
    if (fraction < edge) return i + 1;
  }
  return sizes.length;
}

/** `area` moved so its top-left is at (row, column), kept whole inside the grid. */
export function moveArea(
  area: Area,
  row: number,
  column: number,
  rows: number,
  columns: number,
): Area {
  return {
    ...area,
    row: clamp(row, 1, rows - area.rowSpan + 1),
    column: clamp(column, 1, columns - area.columnSpan + 1),
  };
}

/** `area` with one edge dragged to the box at (row, column); at least one box, inside the grid. */
export function resizeArea(
  area: Area,
  edge: Edge,
  row: number,
  column: number,
  rows: number,
  columns: number,
): Area {
  const bottom = area.row + area.rowSpan - 1;
  const right = area.column + area.columnSpan - 1;
  switch (edge) {
    case 's':
      return { ...area, rowSpan: clamp(row, area.row, rows) - area.row + 1 };
    case 'e':
      return { ...area, columnSpan: clamp(column, area.column, columns) - area.column + 1 };
    case 'n': {
      const top = clamp(row, 1, bottom);
      return { ...area, row: top, rowSpan: bottom - top + 1 };
    }
    case 'w': {
      const left = clamp(column, 1, right);
      return { ...area, column: left, columnSpan: right - left + 1 };
    }
  }
}

/** The stored placement for an area (spans of 1 left out), keeping other keys such as `align`. */
export function areaPlacement(area: Area, previous?: GridPlacement): GridPlacement {
  const placement: GridPlacement = { ...previous, row: area.row, column: area.column };
  delete placement.row_span;
  delete placement.column_span;
  if (area.rowSpan > 1) placement.row_span = area.rowSpan;
  if (area.columnSpan > 1) placement.column_span = area.columnSpan;
  return placement;
}

const sameArea = (a: Area | undefined, b: Area | undefined) =>
  !!a &&
  !!b &&
  a.row === b.row &&
  a.column === b.column &&
  a.rowSpan === b.rowSpan &&
  a.columnSpan === b.columnSpan;

const EDGES: readonly Edge[] = ['n', 'e', 's', 'w'];

/**
 * The grid layout's item placement editor: the grid in proportion with the other items muted
 * and this one highlighted. Drag it to move it, drag an edge to fill more or fewer columns/rows,
 * or click an empty box to move it there (arrow keys move it, Shift + arrows resize it). An item
 * left automatic is shown in the box it gets (the next free one) until it is moved. Fires
 * `placement-changed` with the new placement (undefined = automatic again).
 */
export class PlacementGrid extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  /** The grid layout, defaults applied. */
  @property({ attribute: false }) public layout?: GridLayoutConfig;

  /** Every item in the layout, and which one is being placed. */
  @property({ attribute: false }) public widgets: WidgetConfig[] = [];

  @property({ attribute: false }) public index = 0;

  /** The area while it is being dragged (saved on release). */
  @state() private _preview?: Area;

  private _frame?: DOMRect;

  private _size() {
    return gridSize(this.layout ?? { type: 'grid' });
  }

  private get _placement(): GridPlacement | undefined {
    return this.widgets[this.index]?.placement as GridPlacement | undefined;
  }

  private _areas(): GridArea[] {
    const widgets = [...this.widgets];
    return gridAreas(
      widgets.map((widget) => widget.placement as GridPlacement | undefined),
      this.layout ?? { type: 'grid' },
    );
  }

  protected override render() {
    if (!this.layout) return nothing;
    const t = (key: string, values?: Record<string, string | number>) =>
      localize(this.hass, `layouts.grid.placement.${key}`, values);
    const { columns, rows } = this._size();
    const columnSizes = trackSizes(this.layout.column_widths, columns) ?? equalSizes(columns);
    const rowSizes = trackSizes(this.layout.row_heights, rows) ?? equalSizes(rows);
    const template = (sizes: number[]) => sizes.map((size) => `minmax(0, ${size}fr)`).join(' ');
    const areas = this._areas();
    const own = areas.find((area) => area.index === this.index);
    const current = this._preview ?? own;
    const automatic = !this._placement || this._placement.row === undefined;
    const label = this.widgets[this.index] ? widgetLabel(this.hass, this.widgets[this.index]) : '';
    const position = (area: Area) => ({
      gridRow: `${area.row} / span ${area.rowSpan}`,
      gridColumn: `${area.column} / span ${area.columnSpan}`,
    });

    return html`
      <div
        class="frame"
        style=${styleMap({ '--columns': template(columnSizes), '--rows': template(rowSizes) })}
      >
        ${Array.from({ length: rows }, (_r, r) =>
          Array.from(
            { length: columns },
            (_c, c) =>
              html`<button
                class="cell"
                data-row=${r + 1}
                data-column=${c + 1}
                aria-label=${t('box_label', { row: r + 1, column: c + 1 })}
                style=${styleMap({ gridRow: String(r + 1), gridColumn: String(c + 1) })}
                @click=${() => this._placeAt(r + 1, c + 1)}
              ></button>`,
          ),
        )}
        ${areas
          .filter((area) => area.index !== this.index)
          .map(
            (area) =>
              html`<div class="other" style=${styleMap(position(area))}>
                <span>${widgetLabel(this.hass, this.widgets[area.index])}</span>
              </div>`,
          )}
        ${
          current
            ? html`<div
                class="current ${this._preview ? 'dragging' : ''}"
                role="group"
                tabindex="0"
                aria-label=${`${label}: ${this._describe(current, t)}`}
                style=${styleMap(position(current))}
                @pointerdown=${(ev: PointerEvent) => this._startDrag(ev)}
                @keydown=${this._onKeyDown}
              >
                <span class="name">${label}</span>
                ${EDGES.map(
                  (edge) =>
                    html`<span
                      class="handle ${edge}"
                      data-edge=${edge}
                      @pointerdown=${(ev: PointerEvent) => this._startDrag(ev, edge)}
                    ></span>`,
                )}
              </div>`
            : nothing
        }
      </div>
      <div class="status">
        <span class="secondary">
          ${
            current
              ? automatic && !this._preview
                ? t('automatic_at', { position: this._describe(current, t) })
                : this._describe(current, t)
              : t('no_room')
          }
        </span>
        ${
          automatic
            ? nothing
            : html`<button class="automatic" @click=${this._makeAutomatic}>
                ${t('make_automatic')}
              </button>`
        }
      </div>
      <p class="secondary help">${t('grid_help')}</p>
    `;
  }

  private _describe(
    area: Area,
    t: (key: string, values?: Record<string, string | number>) => string,
  ) {
    return t('area', {
      row: area.row,
      column: area.column,
      columns: area.columnSpan,
      rows: area.rowSpan,
    });
  }

  /** Where the item is now: its own area, or (automatic and not fitting) none. */
  private _own(): Area | undefined {
    return this._areas().find((area) => area.index === this.index);
  }

  /* ---------- Changes ---------- */

  private _save(area: Area): void {
    if (!this._placement?.row || !sameArea(area, this._own())) {
      fireEvent(this, 'placement-changed', {
        placement: areaPlacement(area, this._placement) as Record<string, unknown>,
      });
    }
  }

  /** A click on a box: the item moves there, keeping its size where it fits. */
  private _placeAt(row: number, column: number): void {
    const { columns, rows } = this._size();
    const own = this._own() ?? { row, column, rowSpan: 1, columnSpan: 1 };
    this._save(moveArea(own, row, column, rows, columns));
  }

  private _makeAutomatic(): void {
    const placement: GridPlacement = { ...this._placement };
    delete placement.row;
    delete placement.column;
    delete placement.row_span;
    delete placement.column_span;
    fireEvent(this, 'placement-changed', {
      placement: Object.keys(placement).length ? (placement as Record<string, unknown>) : undefined,
    });
  }

  /* ---------- Dragging ---------- */

  /** The box under the pointer. */
  private _boxAt(ev: PointerEvent): { row: number; column: number } | undefined {
    const frame = this._frame;
    if (!frame?.width || !frame.height || !this.layout) return undefined;
    const { columns, rows } = this._size();
    const columnSizes = trackSizes(this.layout.column_widths, columns) ?? equalSizes(columns);
    const rowSizes = trackSizes(this.layout.row_heights, rows) ?? equalSizes(rows);
    return {
      column: trackAt(clamp((ev.clientX - frame.left) / frame.width, 0, 0.9999), columnSizes),
      row: trackAt(clamp((ev.clientY - frame.top) / frame.height, 0, 0.9999), rowSizes),
    };
  }

  private _startDrag(ev: PointerEvent, edge?: Edge): void {
    const own = this._own();
    const frame = this.shadowRoot?.querySelector('.frame');
    if (!own || !frame) return;
    ev.preventDefault();
    ev.stopPropagation();
    this._frame = frame.getBoundingClientRect();
    const start = this._boxAt(ev);
    if (!start) return;
    // Where in the item it was picked up, so it moves by that box.
    const grab = { row: start.row - own.row, column: start.column - own.column };
    const { columns, rows } = this._size();
    const target = ev.currentTarget as HTMLElement;
    target.setPointerCapture?.(ev.pointerId);
    const move = (moveEv: PointerEvent) => {
      const box = this._boxAt(moveEv);
      if (!box) return;
      this._preview = edge
        ? resizeArea(own, edge, box.row, box.column, rows, columns)
        : moveArea(own, box.row - grab.row, box.column - grab.column, rows, columns);
    };
    const end = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
      const preview = this._preview;
      this._preview = undefined;
      if (preview && !sameArea(preview, own)) this._save(preview);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  }

  /** Arrow keys move the item a box; with Shift they grow or shrink it from its far edges. */
  private _onKeyDown(ev: KeyboardEvent): void {
    const own = this._own();
    const step: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    const delta = step[ev.key];
    if (!own || !delta) return;
    ev.preventDefault();
    const { columns, rows } = this._size();
    const next = ev.shiftKey
      ? delta[0]
        ? resizeArea(own, 's', own.row + own.rowSpan - 1 + delta[0], own.column, rows, columns)
        : resizeArea(own, 'e', own.row, own.column + own.columnSpan - 1 + delta[1], rows, columns)
      : moveArea(own, own.row + delta[0], own.column + delta[1], rows, columns);
    if (!sameArea(next, own)) this._save(next);
  }

  static override styles = css`
    :host {
      display: block;
    }
    .secondary {
      color: var(--secondary-text-color);
      font-size: var(--ha-font-size-s, 12px);
    }
    /* The card is usually a landscape wall display. */
    .frame {
      position: relative;
      display: grid;
      grid-template-columns: var(--columns);
      grid-template-rows: var(--rows);
      aspect-ratio: 16 / 9;
      border: 1px solid var(--divider-color);
      border-radius: 8px;
      overflow: hidden;
      background: var(--secondary-background-color);
      user-select: none;
    }
    .cell {
      border: none;
      border-right: 1px dashed var(--divider-color);
      border-bottom: 1px dashed var(--divider-color);
      background: none;
      padding: 0;
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
    }
    .cell:hover {
      background: rgba(var(--rgb-primary-color, 3, 169, 244), 0.08);
    }
    .cell:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: -2px;
    }
    .other,
    .current {
      display: flex;
      align-items: center;
      justify-content: center;
      min-width: 0;
      min-height: 0;
      margin: 4px;
      padding: 2px 8px;
      box-sizing: border-box;
      border-radius: 6px;
      overflow: hidden;
      font-size: var(--ha-font-size-s, 12px);
    }
    .other {
      background: rgba(var(--rgb-primary-text-color, 0, 0, 0), 0.06);
      border: 1px solid var(--divider-color);
      color: var(--secondary-text-color);
      pointer-events: none;
    }
    .other span,
    .name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .current {
      position: relative;
      z-index: 1;
      background:
        linear-gradient(
          rgba(var(--rgb-primary-color, 3, 169, 244), 0.25),
          rgba(var(--rgb-primary-color, 3, 169, 244), 0.25)
        ),
        var(--card-background-color, #fff);
      border: 2px solid var(--primary-color);
      color: var(--primary-text-color);
      font-weight: var(--ha-font-weight-medium, 500);
      cursor: grab;
      touch-action: none;
      outline: none;
      transition: box-shadow 0.15s;
    }
    .current.dragging {
      cursor: grabbing;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.3);
    }
    .current:focus-visible {
      box-shadow: 0 0 0 3px rgba(var(--rgb-primary-color, 3, 169, 244), 0.4);
    }
    /* Edge handles: a wide hit area, a short bar in the middle of each edge. */
    .handle {
      position: absolute;
      touch-action: none;
    }
    .handle::after {
      content: '';
      position: absolute;
      border-radius: 2px;
      background: var(--primary-color);
    }
    .handle.n,
    .handle.s {
      left: 0;
      right: 0;
      height: 14px;
      cursor: row-resize;
    }
    .handle.n {
      top: -2px;
    }
    .handle.s {
      bottom: -2px;
    }
    .handle.n::after,
    .handle.s::after {
      left: calc(50% - 12px);
      width: 24px;
      height: 4px;
    }
    .handle.n::after {
      top: 2px;
    }
    .handle.s::after {
      bottom: 2px;
    }
    .handle.e,
    .handle.w {
      top: 0;
      bottom: 0;
      width: 14px;
      cursor: col-resize;
    }
    .handle.e {
      right: -2px;
    }
    .handle.w {
      left: -2px;
    }
    .handle.e::after,
    .handle.w::after {
      top: calc(50% - 12px);
      width: 4px;
      height: 24px;
    }
    .handle.e::after {
      right: 2px;
    }
    .handle.w::after {
      left: 2px;
    }
    .status {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      min-height: 32px;
      margin-top: 8px;
    }
    .automatic {
      border: none;
      background: none;
      padding: 4px 8px;
      color: var(--primary-color);
      font: inherit;
      font-size: var(--ha-font-size-m, 14px);
      cursor: pointer;
      border-radius: 4px;
    }
    .automatic:focus-visible {
      outline: 2px solid var(--primary-color);
    }
    .help {
      margin: 4px 0 0;
    }
  `;
}

safeDefine('va-card-placement-grid', PlacementGrid);
