import { mdiViewGridOutline } from '@mdi/js';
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
}

/** Where an item sits: its top-left box (1-based) and how many boxes it fills. */
export interface GridPlacement {
  row?: number;
  column?: number;
  row_span?: number;
  column_span?: number;
  /** Vertical alignment in its box; `stretch` (default) fills the box's height. */
  align?: GridAlign;
}

export const GRID_ALIGNS = ['stretch', 'start', 'center', 'end'] as const;
export type GridAlign = (typeof GRID_ALIGNS)[number];
const DEFAULT_ALIGN: GridAlign = 'stretch';

const PLACEMENT_KEYS = ['row', 'column', 'row_span', 'column_span'] as const;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Grid size from config, kept within 1x1 - 4x3 whatever YAML says. */
export function gridSize(layout: GridLayoutConfig): { columns: number; rows: number } {
  return {
    columns: clamp(Math.round(layout.columns ?? 2), 1, MAX_GRID_COLUMNS),
    rows: clamp(Math.round(layout.rows ?? 2), 1, MAX_GRID_ROWS),
  };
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
  // Aligned items take their own height within the box instead of stretching to fill it.
  if (
    placement.align &&
    placement.align !== DEFAULT_ALIGN &&
    GRID_ALIGNS.includes(placement.align)
  ) {
    style['align-self'] = placement.align;
  }
  return style;
}

/**
 * A fixed grid of 1x1 up to 4x3 equal boxes filling the card. Each widget or card chooses its box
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
          '--columns': String(columns),
          '--rows': String(rows),
          '--gap': `${Math.max(this.config.gap ?? 8, 0)}px`,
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
        padding: var(--va-card-padding, var(--gap));
        gap: var(--gap);
        grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
        grid-template-rows: repeat(var(--rows), minmax(0, 1fr));
        /* Automatic items fill gaps left by placed ones. */
        grid-auto-flow: row dense;
        grid-auto-rows: minmax(0, 1fr);
      }
      ::slotted(*) {
        min-width: 0;
        min-height: 0;
        box-sizing: border-box;
        /*
         * Explicit, because grid items with an aspect-ratio (weather, timers) would otherwise
         * align to the start at their ratio height instead of filling the box. Placement
         * alignment overrides this inline.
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
    defaults: { columns: 2, rows: 2, gap: 8 },
    gridOptions: { columns: 'full', rows: 8, min_columns: 6, min_rows: 4 },
    schema: () => [
      {
        name: '',
        type: 'grid',
        schema: [
          {
            name: 'columns',
            selector: { number: { min: 1, max: MAX_GRID_COLUMNS, step: 1, mode: 'box' } },
          },
          {
            name: 'rows',
            selector: { number: { min: 1, max: MAX_GRID_ROWS, step: 1, mode: 'box' } },
          },
        ],
      },
      {
        name: 'gap',
        selector: {
          number: { min: 0, max: 48, step: 1, mode: 'slider', unit_of_measurement: 'px' },
        },
      },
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
          align: p.align ?? DEFAULT_ALIGN,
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
          {
            name: 'align',
            selector: {
              select: {
                mode: 'dropdown',
                options: GRID_ALIGNS.map((value) => ({
                  value,
                  label: t(`align_options.${value}`),
                })),
              },
            },
          },
        ];
      },
    },
  },
  GridLayout,
);
