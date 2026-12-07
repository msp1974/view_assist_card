import {
  mdiAlignVerticalBottom,
  mdiAlignVerticalCenter,
  mdiAlignVerticalTop,
  mdiArrowExpandVertical,
  mdiViewGridOutline,
} from '@mdi/js';
import { css, html } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';
import { VALayout, defineLayout } from './base-layout';
import type { LayoutConfig } from './types';

export const MAX_GRID_COLUMNS = 4;
export const MAX_GRID_ROWS = 3;
export const AUTO_BOX = 'auto';

export interface GridLayoutConfig extends LayoutConfig {
  type: 'grid';
  /** 1-4 */
  columns?: number;
  /** 1-3 */
  rows?: number;
  /** Space between boxes (px). */
  gap?: number;
  /** Space between the grid and the card's edge (px). */
  padding?: number;
  /** Each column's share of the width in % (one per column); unset = equal. Experimental. */
  column_widths?: number[];
  /** Each row's share of the height in % (one per row); unset = equal. Experimental. */
  row_heights?: number[];
  /** Items may draw outside their box (e.g. set font sizes larger than it); else clipped. */
  overflow?: boolean;
}

/** The smallest share a column or row can be given in the editor (%). */
export const MIN_TRACK_PERCENT = 5;

/** Where an item sits: its top-left box (1-based) and how many boxes it fills. */
export interface GridPlacement {
  row?: number;
  column?: number;
  row_span?: number;
  column_span?: number;
  /** Vertical alignment in its box: fill (default), top, middle or bottom. */
  align?: GridAlign;
}

export const GRID_ALIGNS = ['stretch', 'start', 'center', 'end'] as const;
export type GridAlign = (typeof GRID_ALIGNS)[number];
const DEFAULT_ALIGN: GridAlign = 'stretch';

/** How an item's content sits in its (always filled) box: flex positions. */
const ALIGN_FLEX: Record<Exclude<GridAlign, 'stretch'>, string> = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
};

const ALIGN_ICONS: Record<GridAlign, string> = {
  stretch: mdiArrowExpandVertical,
  start: mdiAlignVerticalTop,
  center: mdiAlignVerticalCenter,
  end: mdiAlignVerticalBottom,
};

const PLACEMENT_KEYS = ['row', 'column', 'row_span', 'column_span'] as const;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Grid size from config, kept within 1x1 - 4x3 whatever YAML says. */
export function gridSize(layout: GridLayoutConfig): { columns: number; rows: number } {
  return {
    columns: clamp(Math.round(layout.columns ?? 2), 1, MAX_GRID_COLUMNS),
    rows: clamp(Math.round(layout.rows ?? 2), 1, MAX_GRID_ROWS),
  };
}

/** Whole percentages summing to 100, as equal as possible (3 -> 34, 33, 33). */
export function equalSizes(count: number): number[] {
  const base = Math.floor(100 / count);
  return Array.from({ length: count }, (_, i) => base + (i < 100 - base * count ? 1 : 0));
}

const isSizeList = (value: unknown): value is number[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every((size) => typeof size === 'number' && Number.isFinite(size) && size > 0);

/**
 * The sizes to use for `count` tracks, or undefined for equal ones: sizes set for a different
 * number of columns/rows (the grid was resized in YAML) are ignored rather than misapplied.
 */
export function trackSizes(value: unknown, count: number): number[] | undefined {
  return isSizeList(value) && value.length === count ? value : undefined;
}

/**
 * grid-template for the tracks: sizes become `fr` shares, so they divide the space left after
 * the gaps in proportion (and needn't add up to exactly 100).
 */
export function trackTemplate(value: unknown, count: number): string {
  const sizes = trackSizes(value, count);
  return sizes
    ? sizes.map((size) => `minmax(0, ${size}fr)`).join(' ')
    : `repeat(${count}, minmax(0, 1fr))`;
}

/** The boxes an item covers (1-based), as the browser lays the grid out. */
export interface GridArea {
  /** The item's index in the list it came from. */
  index: number;
  row: number;
  column: number;
  rowSpan: number;
  columnSpan: number;
}

/**
 * Where each item lands, mirroring the CSS the card applies: items with a box first, clamped as
 * `placementStyle` does, then the rest in order into the first free boxes where they fit
 * (`grid-auto-flow: row dense`). Automatic items that fit nowhere go into rows the browser adds
 * below the grid, so they are left out.
 */
export function gridAreas(
  placements: readonly (GridPlacement | undefined)[],
  layout: GridLayoutConfig,
): GridArea[] {
  const { columns, rows } = gridSize(layout);
  const used = Array.from({ length: rows }, () => new Array<boolean>(columns).fill(false));
  const free = (row: number, column: number, rowSpan: number, columnSpan: number) => {
    for (let r = row; r < row + rowSpan; r++) {
      for (let c = column; c < column + columnSpan; c++) if (used[r - 1][c - 1]) return false;
    }
    return true;
  };
  const take = (area: GridArea) => {
    for (let r = area.row; r < area.row + area.rowSpan; r++) {
      for (let c = area.column; c < area.column + area.columnSpan; c++) used[r - 1][c - 1] = true;
    }
  };
  const areas: GridArea[] = [];
  const automatic: number[] = [];
  placements.forEach((placement, index) => {
    if (placement?.row === undefined || placement.column === undefined) {
      automatic.push(index);
      return;
    }
    const row = clamp(placement.row, 1, rows);
    const column = clamp(placement.column, 1, columns);
    const area = {
      index,
      row,
      column,
      rowSpan: clamp(placement.row_span ?? 1, 1, rows - row + 1),
      columnSpan: clamp(placement.column_span ?? 1, 1, columns - column + 1),
    };
    take(area);
    areas.push(area);
  });
  for (const index of automatic) {
    const placement = placements[index];
    const rowSpan = clamp(placement?.row_span ?? 1, 1, rows);
    const columnSpan = clamp(placement?.column_span ?? 1, 1, columns);
    search: for (let row = 1; row + rowSpan - 1 <= rows; row++) {
      for (let column = 1; column + columnSpan - 1 <= columns; column++) {
        if (free(row, column, rowSpan, columnSpan)) {
          const area = { index, row, column, rowSpan, columnSpan };
          take(area);
          areas.push(area);
          break search;
        }
      }
    }
  }
  return areas.sort((a, b) => a.index - b.index);
}

/**
 * CSS grid position for a placement, clamped to the grid so a stale placement (e.g. after making
 * the grid smaller) still lands inside it. Without a box the item is placed automatically in the
 * next free box, still honouring its size.
 */
export function placementStyle(
  placement: GridPlacement | undefined,
  layout: GridLayoutConfig,
): Record<string, string> {
  const { columns, rows } = gridSize(layout);
  const axis = (start: number | undefined, span: number | undefined, count: number) => {
    if (start === undefined) return `span ${clamp(span ?? 1, 1, count)}`;
    const from = clamp(start, 1, count);
    return `${from} / span ${clamp(span ?? 1, 1, count - from + 1)}`;
  };
  if (!placement) return {};
  const style: Record<string, string> = {};
  const hasBox = placement.row !== undefined && placement.column !== undefined;
  if (hasBox || placement.column_span !== undefined) {
    style['grid-column'] = axis(
      hasBox ? placement.column : undefined,
      placement.column_span,
      columns,
    );
  }
  if (hasBox || placement.row_span !== undefined) {
    style['grid-row'] = axis(hasBox ? placement.row : undefined, placement.row_span, rows);
  }
  /*
   * The item itself always fills its box (widgets are size containers, sized against it) and
   * draws its content either over the whole box (fill, the default set on .grid) or at its own
   * height, anchored to the top, middle or bottom (`--va-item-align` / `--va-item-height`, read
   * by each widget and the card item).
   */
  if (placement.align && placement.align !== 'stretch' && GRID_ALIGNS.includes(placement.align)) {
    style['--va-item-align'] = ALIGN_FLEX[placement.align];
    style['--va-item-height'] = 'auto';
  }
  return style;
}

/**
 * A fixed grid of 1x1 up to 4x3 boxes filling the card, equal unless `column_widths` /
 * `row_heights` give each column and row its share. Each widget or card chooses its box
 * and how many columns and rows it fills (its `placement`); items without one fill the free boxes
 * in order.
 */
class GridLayout extends VALayout<GridLayoutConfig> {
  protected override render() {
    const { columns, rows } = gridSize(this.config);
    return html`
      <div
        class="grid"
        style=${styleMap({
          '--column-template': trackTemplate(this.config.column_widths, columns),
          '--row-template': trackTemplate(this.config.row_heights, rows),
          '--gap': `${Math.max(this.config.gap ?? 8, 0)}px`,
          '--grid-padding': `${Math.max(this.config.padding ?? 8, 0)}px`,
          // Read by the items (widgets, the card item).
          '--va-item-overflow': this.config.overflow ? 'visible' : 'hidden',
          '--va-item-card-overflow': this.config.overflow ? 'visible' : 'clip',
          '--va-item-max-height': this.config.overflow ? 'none' : '100%',
        })}
      >
        <slot name="main"></slot>
      </div>
    `;
  }

  static override styles = [
    VALayout.styles,
    css`
      /* Slotted items are the grid's items (a slot is display: contents). */
      .grid {
        display: grid;
        height: 100%;
        box-sizing: border-box;
        padding: var(--va-card-padding, var(--grid-padding));
        gap: var(--gap);
        grid-template-columns: var(--column-template);
        grid-template-rows: var(--row-template);
        /* Automatic items fill gaps left by placed ones. */
        grid-auto-flow: row dense;
        grid-auto-rows: minmax(0, 1fr);
        /*
         * Every item fills its box unless its placement anchors it. Set here, so a card
         * embedded in an item starts afresh.
         */
        --va-item-align: flex-start;
        --va-item-height: 100%;
      }
      ::slotted(*) {
        min-width: 0;
        min-height: 0;
        box-sizing: border-box;
        /*
         * Explicit, because grid items with an aspect-ratio (weather, timers) would otherwise
         * align to the start at their ratio height instead of filling the box. Placement
         * alignment anchors the content inside instead (see placementStyle).
         */
        align-self: stretch;
        justify-self: stretch;
      }
    `,
  ];
}

export const gridLayout = defineLayout<GridLayoutConfig>(
  {
    type: 'grid',
    element: 'va-card-layout-grid',
    icon: mdiViewGridOutline,
    slots: ['main'],
    defaults: { columns: 2, rows: 2, gap: 8, padding: 8, overflow: false },
    gridOptions: { columns: 'full', rows: 8, min_columns: 6, min_rows: 4 },
    // Column and row sizes are set by dragging in the editor's grid picture.
    editorElement: 'va-card-grid-sizer',
    validate(config) {
      for (const key of ['column_widths', 'row_heights'] as const) {
        const value: unknown = config[key];
        if (value !== undefined && !isSizeList(value)) {
          throw new Error(`grid: ${key} must be a list of percentages above 0`);
        }
      }
      for (const key of ['gap', 'padding'] as const) {
        const value: unknown = config[key];
        if (value !== undefined && !(typeof value === 'number' && value >= 0)) {
          throw new Error(`grid: ${key} must be a number of px from 0`);
        }
      }
      if (config.overflow !== undefined && typeof config.overflow !== 'boolean') {
        throw new Error('grid: overflow must be true or false');
      }
    },
    // Sizes for a different number of columns/rows, or all equal, are dropped.
    normalize(config) {
      const next = { ...config };
      const { columns, rows } = gridSize(config);
      const tidy = (key: 'column_widths' | 'row_heights', count: number) => {
        const sizes = trackSizes(next[key], count);
        if (!sizes || sizes.every((size) => size === sizes[0])) delete next[key];
      };
      tidy('column_widths', columns);
      tidy('row_heights', rows);
      return next;
    },
    schema: () => [
      // Columns and rows side by side, on one row: a small minimum column width (HA's grid
      // otherwise wraps below 2 x 200px), since the editor is often narrow.
      {
        name: '',
        type: 'grid',
        column_min_width: '100px',
        schema: [
          {
            name: 'columns',
            selector: { number: { min: 1, max: MAX_GRID_COLUMNS, step: 1, mode: 'slider' } },
          },
          {
            name: 'rows',
            selector: { number: { min: 1, max: MAX_GRID_ROWS, step: 1, mode: 'slider' } },
          },
        ],
      },
      {
        name: 'gap',
        selector: {
          number: { min: 0, max: 48, step: 1, mode: 'slider', unit_of_measurement: 'px' },
        },
      },
      {
        name: 'padding',
        selector: {
          number: { min: 0, max: 48, step: 1, mode: 'slider', unit_of_measurement: 'px' },
        },
      },
      { name: 'overflow', selector: { boolean: {} } },
    ],
    placement: {
      validate(placement, item) {
        if (placement === undefined) return;
        if (!placement || typeof placement !== 'object' || Array.isArray(placement)) {
          throw new Error(`${item}: placement must be an object`);
        }
        for (const key of PLACEMENT_KEYS) {
          const value = (placement as Record<string, unknown>)[key];
          if (value !== undefined && (!Number.isInteger(value) || (value as number) < 1)) {
            throw new Error(`${item}: placement.${key} must be a whole number from 1`);
          }
        }
        const align = (placement as GridPlacement).align;
        if (align !== undefined && !GRID_ALIGNS.includes(align)) {
          throw new Error(`${item}: placement.align must be one of ${GRID_ALIGNS.join(', ')}`);
        }
      },
      style: (placement, layout) => placementStyle(placement as GridPlacement | undefined, layout),
      toForm(placement) {
        const p = (placement ?? {}) as GridPlacement;
        return {
          box: p.row !== undefined && p.column !== undefined ? `${p.row}:${p.column}` : AUTO_BOX,
          column_span: p.column_span ?? 1,
          row_span: p.row_span ?? 1,
          align: p.align && GRID_ALIGNS.includes(p.align) ? p.align : DEFAULT_ALIGN,
        };
      },
      fromForm(form, layout) {
        const { columns, rows } = gridSize(layout);
        const placement: GridPlacement = {};
        if (typeof form.box === 'string' && form.box !== AUTO_BOX) {
          const [row, column] = form.box.split(':').map(Number);
          if (row >= 1 && column >= 1) Object.assign(placement, { row, column });
        }
        // Spans can't run past the grid edge from the chosen box.
        const columnSpan = clamp(
          Math.round(Number(form.column_span) || 1),
          1,
          columns - (placement.column ?? 1) + 1,
        );
        const rowSpan = clamp(
          Math.round(Number(form.row_span) || 1),
          1,
          rows - (placement.row ?? 1) + 1,
        );
        if (columnSpan > 1) placement.column_span = columnSpan;
        if (rowSpan > 1) placement.row_span = rowSpan;
        const align = form.align as GridAlign | undefined;
        if (align && align !== DEFAULT_ALIGN && GRID_ALIGNS.includes(align)) {
          placement.align = align;
        }
        return Object.keys(placement).length ? (placement as Record<string, unknown>) : undefined;
      },
      schema(t, layout, form) {
        const { columns, rows } = gridSize(layout);
        const [row, column] =
          typeof form.box === 'string' && form.box !== AUTO_BOX
            ? form.box.split(':').map(Number)
            : [1, 1];
        const boxes = [{ value: AUTO_BOX, label: t('automatic') }];
        for (let r = 1; r <= rows; r++) {
          for (let c = 1; c <= columns; c++) {
            boxes.push({ value: `${r}:${c}`, label: t('box_label', { row: r, column: c }) });
          }
        }
        const span = (max: number) =>
          max > 1
            ? { number: { min: 1, max, step: 1, mode: 'slider' as const } }
            : { number: { min: 1, max: 1, step: 1, mode: 'box' as const } };
        return [
          { name: 'box', selector: { select: { mode: 'dropdown', options: boxes } } },
          {
            name: '',
            type: 'grid',
            schema: [
              { name: 'column_span', selector: span(columns - column + 1) },
              { name: 'row_span', selector: span(rows - row + 1) },
            ],
          },
        ];
      },
      // Placed by dragging on a picture of the grid (editor/placement-grid.ts).
      editorElement: 'va-card-placement-grid',
      // Vertical alignment as icon tiles under the fields.
      iconChoices: (t) => [
        {
          name: 'align',
          options: GRID_ALIGNS.map((value) => ({
            value,
            label: t(`align_options.${value}`),
            icon: ALIGN_ICONS[value],
          })),
        },
      ],
    },
  },
  GridLayout,
);
