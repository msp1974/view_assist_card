import { afterEach, describe, expect, it, vi } from 'vitest';
import '../src/view-assist-card';
import type { ViewAssistCardEditor } from '../src/editor/view-assist-card-editor';
import { resizePair, type GridSizer } from '../src/editor/grid-sizer';
import {
  equalSizes,
  gridAreas,
  gridLayout,
  gridSize,
  placementStyle,
  trackSizes,
  trackTemplate,
  type GridLayoutConfig,
} from '../src/layouts/grid';
import type { ViewAssistCard } from '../src/view-assist-card';
import type { ViewAssistCardConfig } from '../src/types/config';
import { mockHass } from './helpers';

type Updatable = HTMLElement & { updateComplete: Promise<boolean> };

const grid = (columns: number, rows: number): GridLayoutConfig => ({ type: 'grid', columns, rows });
const placement = gridLayout.placement!;

async function createCard(config: Partial<ViewAssistCardConfig>) {
  const card = document.createElement('view-assist-card') as ViewAssistCard;
  card.setConfig({ type: 'custom:view-assist-card', ...config });
  card.hass = mockHass([], { time_zone: 'server' });
  document.body.appendChild(card);
  await card.updateComplete;
  const el = card.shadowRoot!.querySelector('va-card-layout-grid') as Updatable;
  await el.updateComplete;
  return { card, el };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('grid placement', () => {
  it('keeps the grid within 1x1 and 4x3', () => {
    expect(gridSize({ type: 'grid' })).toEqual({ columns: 2, rows: 2 });
    expect(gridSize(grid(9, 0))).toEqual({ columns: 4, rows: 1 });
  });

  it('places an item at its box, filling the given columns and rows', () => {
    expect(placementStyle({ row: 1, column: 2, column_span: 2, row_span: 2 }, grid(4, 3))).toEqual({
      'grid-column': '2 / span 2',
      'grid-row': '1 / span 2',
    });
  });

  it('keeps stale placements inside a smaller grid', () => {
    expect(placementStyle({ row: 3, column: 4, column_span: 3 }, grid(2, 2))).toEqual({
      'grid-column': '2 / span 1',
      'grid-row': '2 / span 1',
    });
  });

  it('places items without a box automatically, still at their size', () => {
    expect(placementStyle(undefined, grid(3, 2))).toEqual({});
    expect(placementStyle({ column_span: 2 }, grid(3, 2))).toEqual({ 'grid-column': 'span 2' });
  });

  it('validates placement', () => {
    expect(() => placement.validate(undefined, 'Widget 1')).not.toThrow();
    expect(() => placement.validate({ row: 2, column: 1 }, 'Widget 1')).not.toThrow();
    expect(() => placement.validate('top', 'Widget 1')).toThrow(/Widget 1: placement must be/);
    expect(() => placement.validate({ row: 0 }, 'Widget 2')).toThrow(/placement.row/);
    expect(() => placement.validate({ column_span: 1.5 }, 'W')).toThrow(/column_span/);
  });

  it('converts between stored placement and the editor form', () => {
    const layout = grid(3, 2);
    expect(placement.toForm(undefined, layout)).toEqual({
      box: 'auto',
      column_span: 1,
      row_span: 1,
      align: 'stretch',
    });
    expect(placement.toForm({ row: 2, column: 3, column_span: 1 }, layout)).toEqual({
      box: '2:3',
      column_span: 1,
      row_span: 1,
      align: 'stretch',
    });
    expect(
      placement.fromForm({ box: 'auto', column_span: 1, row_span: 1 }, layout),
    ).toBeUndefined();
    expect(placement.fromForm({ box: '1:2', column_span: 2, row_span: 1 }, layout)).toEqual({
      row: 1,
      column: 2,
      column_span: 2,
    });
    // Spans can't run past the edge from the chosen box.
    expect(placement.fromForm({ box: '2:3', column_span: 3, row_span: 2 }, layout)).toEqual({
      row: 2,
      column: 3,
    });
  });

  it('aligns an item vertically in its box, filling it by default', () => {
    const layout = grid(2, 2);
    expect(placementStyle({ row: 1, column: 1, align: 'center' }, layout)).toMatchObject({
      'align-self': 'center',
    });
    // Alignment alone keeps automatic placement.
    expect(placementStyle({ align: 'end' }, layout)).toEqual({ 'align-self': 'end' });
    expect(placementStyle({ align: 'stretch' }, layout)).toEqual({});
    expect(placement.fromForm({ box: 'auto', align: 'start' }, layout)).toEqual({ align: 'start' });
    expect(placement.fromForm({ box: 'auto', align: 'stretch' }, layout)).toBeUndefined();
    expect(placement.toForm({ align: 'end' }, layout)).toMatchObject({ align: 'end' });
    expect(() => placement.validate({ align: 'middle' }, 'Widget 1')).toThrow(
      /placement.align must be one of stretch, start, center, end/,
    );
  });

  it('offers every box and spans that fit from the chosen box', () => {
    type Field = {
      name: string;
      schema?: Field[];
      selector?: Record<string, { max?: number; options?: unknown[] }>;
    };
    const schema = placement.schema(
      (key, values) => `${key}${values ? JSON.stringify(values) : ''}`,
      grid(3, 2),
      { box: '1:2' },
    ) as unknown as Field[];
    expect(schema[0].selector!.select.options).toHaveLength(7); // automatic + 3 x 2
    const spans = schema[1].schema!;
    expect(spans.map((f) => [f.name, f.selector!.number.max])).toEqual([
      ['column_span', 2],
      ['row_span', 2],
    ]);
  });
});

describe('grid layout', () => {
  it('renders the configured grid with items in their boxes', async () => {
    const { card, el } = await createCard({
      layout: { type: 'grid', columns: 3, rows: 2, gap: 12 },
      widgets: [
        { type: 'clock', placement: { row: 1, column: 2, column_span: 2 } },
        { type: 'clock' },
      ],
    });
    const container = el.shadowRoot!.querySelector('.grid') as HTMLElement;
    expect(container.style.getPropertyValue('--column-template')).toBe('repeat(3, minmax(0, 1fr))');
    expect(container.style.getPropertyValue('--row-template')).toBe('repeat(2, minmax(0, 1fr))');
    expect(container.style.getPropertyValue('--gap')).toBe('12px');
    const clocks = [...card.shadowRoot!.querySelectorAll<HTMLElement>('va-card-widget-clock')];
    expect(clocks[0].style.gridColumn).toBe('2 / span 2');
    expect(clocks[0].style.gridRow).toBe('1 / span 1');
    expect(clocks[1].getAttribute('style') ?? '').toBe('');
  });

  it('rejects an invalid placement in the grid, and ignores placement in other layouts', () => {
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    expect(() =>
      card.setConfig({
        type: 'custom:view-assist-card',
        layout: { type: 'grid' },
        widgets: [{ type: 'clock', placement: { row: -1 } }],
      }),
    ).toThrow(/Widget 1 \(clock\): placement.row/);
    expect(() =>
      card.setConfig({
        type: 'custom:view-assist-card',
        layout: { type: 'stack' },
        widgets: [{ type: 'clock', placement: { row: -1 } }],
      }),
    ).not.toThrow();
  });
});

describe('grid column and row sizes', () => {
  it('splits 100% as evenly as possible in whole percent', () => {
    expect(equalSizes(1)).toEqual([100]);
    expect(equalSizes(2)).toEqual([50, 50]);
    expect(equalSizes(3)).toEqual([34, 33, 33]);
  });

  it('uses the sizes as shares, or equal tracks when unset or for another count', () => {
    expect(trackTemplate([60, 40], 2)).toBe('minmax(0, 60fr) minmax(0, 40fr)');
    expect(trackTemplate(undefined, 3)).toBe('repeat(3, minmax(0, 1fr))');
    // Sizes for a different number of columns are ignored rather than misapplied.
    expect(trackTemplate([60, 40], 3)).toBe('repeat(3, minmax(0, 1fr))');
    expect(trackSizes([0, 100], 2)).toBeUndefined();
  });

  it('renders the configured widths and heights', async () => {
    const { el } = await createCard({
      layout: {
        type: 'grid',
        columns: 3,
        rows: 2,
        column_widths: [50, 25, 25],
        row_heights: [70, 30],
      },
    });
    const container = el.shadowRoot!.querySelector('.grid') as HTMLElement;
    expect(container.style.getPropertyValue('--column-template')).toBe(
      'minmax(0, 50fr) minmax(0, 25fr) minmax(0, 25fr)',
    );
    expect(container.style.getPropertyValue('--row-template')).toBe(
      'minmax(0, 70fr) minmax(0, 30fr)',
    );
  });

  it('validates the sizes', () => {
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    const set = (layout: Record<string, unknown>) => () =>
      card.setConfig({ type: 'x', layout: { type: 'grid', ...layout } });
    expect(set({ column_widths: [60, 40] })).not.toThrow();
    expect(set({ column_widths: 'wide' })).toThrow(/column_widths/);
    expect(set({ row_heights: [50, -50] })).toThrow(/row_heights/);
    expect(set({ row_heights: [] })).toThrow(/row_heights/);
  });

  it('drops sizes that no longer apply, or are all equal', () => {
    const normalize = gridLayout.normalize!;
    expect(normalize({ ...grid(3, 2), column_widths: [50, 50], row_heights: [70, 30] })).toEqual({
      ...grid(3, 2),
      row_heights: [70, 30],
    });
    expect(normalize({ ...grid(2, 2), column_widths: [50, 50] })).toEqual(grid(2, 2));
    expect(normalize({ ...grid(2, 2), column_widths: [60, 40] })).toEqual({
      ...grid(2, 2),
      column_widths: [60, 40],
    });
  });

  it('works out the boxes each item fills, as the browser does', () => {
    const areas = gridAreas(
      [
        undefined, // automatic: the first free box after the placed ones
        { row: 1, column: 1, column_span: 2 },
        { column_span: 2 }, // automatic, two wide: skips row 1 (one box left) for row 2
        { row: 3, column: 9 }, // clamped into the grid
        undefined, // the grid is full: the browser adds a row, so it isn't drawn
        undefined, // nor this one
      ],
      grid(3, 2),
    );
    expect(areas).toEqual([
      { index: 0, row: 1, column: 3, rowSpan: 1, columnSpan: 1 },
      { index: 1, row: 1, column: 1, rowSpan: 1, columnSpan: 2 },
      { index: 2, row: 2, column: 1, rowSpan: 1, columnSpan: 2 },
      { index: 3, row: 2, column: 3, rowSpan: 1, columnSpan: 1 },
    ]);
    // Dense: a later small item back-fills a box a wide one skipped.
    expect(
      gridAreas([undefined, { column_span: 2 }, undefined], grid(2, 2)).map((a) => [
        a.row,
        a.column,
      ]),
    ).toEqual([
      [1, 1],
      [2, 1],
      [1, 2],
    ]);
  });

  it('trades size between the two tracks beside a divider, keeping a minimum', () => {
    expect(resizePair([50, 50], 0, 62.4)).toEqual([62, 38]);
    expect(resizePair([34, 33, 33], 1, 50)).toEqual([34, 50, 16]);
    expect(resizePair([50, 50], 0, 99)).toEqual([95, 5]);
    expect(resizePair([50, 50], 0, -20)).toEqual([5, 95]);
  });
});

describe('grid sizer', () => {
  async function createSizer(config: GridLayoutConfig) {
    const sizer = document.createElement('va-card-grid-sizer') as GridSizer;
    sizer.hass = mockHass();
    sizer.config = config;
    const changed = vi.fn();
    sizer.addEventListener('layout-changed', (ev) =>
      changed((ev as CustomEvent<{ config: GridLayoutConfig }>).detail.config),
    );
    document.body.appendChild(sizer);
    await sizer.updateComplete;
    const dividers = (kind: 'vertical' | 'horizontal') => [
      ...sizer.shadowRoot!.querySelectorAll<HTMLElement>(`.divider.${kind}`),
    ];
    const labels = (kind: 'column' | 'row') =>
      [...sizer.shadowRoot!.querySelectorAll(`.${kind}-labels span`)].map((s) => s.textContent);
    return { sizer, changed, dividers, labels };
  }

  it('shows each column and row with its % and a divider between each pair', async () => {
    const { dividers, labels, sizer } = await createSizer({
      ...grid(3, 2),
      column_widths: [50, 25, 25],
    });
    expect(labels('column')).toEqual(['50%', '25%', '25%']);
    expect(labels('row')).toEqual(['50%', '50%']);
    expect(dividers('vertical').map((d) => d.style.left)).toEqual(['50%', '75%']);
    expect(dividers('horizontal').map((d) => d.style.top)).toEqual(['50%']);
    expect(sizer.shadowRoot!.querySelectorAll('.cell')).toHaveLength(6);
    expect(dividers('vertical')[0].getAttribute('aria-label')).toBe('Size of columns 1 and 2');
  });

  it('fills the boxes in use with each widget or card name', async () => {
    const { sizer } = await createSizer(grid(3, 2));
    sizer.widgets = [
      { type: 'clock', placement: { row: 1, column: 1, column_span: 2 } },
      { type: 'card', card: { type: 'custom:mushroom-light-card' } },
      { type: 'card' },
    ];
    await sizer.updateComplete;
    const items = [...sizer.shadowRoot!.querySelectorAll<HTMLElement>('.item')].map((item) => ({
      label: item.textContent!.trim(),
      row: item.style.gridRow,
      column: item.style.gridColumn,
    }));
    expect(items).toEqual([
      { label: 'Clock', row: '1 / span 1', column: '1 / span 2' },
      { label: 'mushroom-light-card', row: '1 / span 1', column: '3 / span 1' },
      { label: 'No card selected', row: '2 / span 1', column: '1 / span 1' },
    ]);
    // Every box is still drawn underneath, so empty ones show.
    expect(sizer.shadowRoot!.querySelectorAll('.cell')).toHaveLength(6);
  });

  it('resizes with the arrow keys', async () => {
    const { dividers, changed } = await createSizer(grid(2, 3));
    dividers('vertical')[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(changed.mock.lastCall![0]).toEqual({ ...grid(2, 3), column_widths: [51, 49] });
    dividers('horizontal')[1].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowUp', shiftKey: true }),
    );
    expect(changed.mock.lastCall![0].row_heights).toEqual([34, 28, 38]);
  });

  it('resizes by dragging, saving when released', async () => {
    const { sizer, dividers, labels, changed } = await createSizer(grid(2, 2));
    const frame = sizer.shadowRoot!.querySelector('.frame') as HTMLElement;
    frame.getBoundingClientRect = () => ({ left: 100, top: 0, width: 400, height: 225 }) as DOMRect;
    const divider = dividers('vertical')[0];
    const pointer = (type: string, clientX: number) =>
      divider.dispatchEvent(
        new PointerEvent(type, { clientX, clientY: 0, pointerId: 1, bubbles: true }),
      );
    pointer('pointerdown', 300);
    pointer('pointermove', 380); // 70% across
    await sizer.updateComplete;
    expect(labels('column')).toEqual(['70%', '30%']);
    expect(changed).not.toHaveBeenCalled();
    pointer('pointerup', 380);
    expect(changed.mock.lastCall![0].column_widths).toEqual([70, 30]);
  });

  it('makes everything equal again', async () => {
    const { sizer, changed } = await createSizer({ ...grid(2, 2), row_heights: [70, 30] });
    (sizer.shadowRoot!.querySelector('.reset') as HTMLElement).click();
    expect(changed.mock.lastCall![0]).toEqual(grid(2, 2));
    document.body.innerHTML = '';
    const equal = await createSizer(grid(2, 2));
    expect(equal.sizer.shadowRoot!.querySelector('.reset')).toBeNull();
  });

  it('is shown under the grid options and saves through the card editor', async () => {
    const editor = document.createElement('view-assist-card-editor') as ViewAssistCardEditor;
    editor.hass = mockHass();
    editor.setConfig({ type: 'custom:view-assist-card', layout: { type: 'grid', columns: 3 } });
    const changed = vi.fn();
    editor.addEventListener('config-changed', (ev) =>
      changed((ev as CustomEvent<{ config: ViewAssistCardConfig }>).detail.config),
    );
    document.body.appendChild(editor);
    await editor.updateComplete;
    const sizer = editor.shadowRoot!.querySelector('va-card-grid-sizer') as GridSizer;
    expect(sizer.config).toEqual({ type: 'grid', columns: 3, rows: 2, gap: 8 });
    expect(sizer.widgets).toEqual([]);
    sizer.dispatchEvent(
      new CustomEvent('layout-changed', {
        detail: { config: { ...sizer.config, column_widths: [50, 25, 25] } },
      }),
    );
    expect(changed.mock.lastCall![0].layout).toEqual({
      type: 'grid',
      columns: 3,
      column_widths: [50, 25, 25],
    });
    // Another number of columns: the widths no longer fit and are dropped.
    const form = editor.shadowRoot!.querySelector('ha-form') as HTMLElement;
    form.dispatchEvent(
      new CustomEvent('value-changed', {
        detail: {
          value: { type: 'grid', columns: 4, rows: 2, gap: 8, column_widths: [50, 25, 25] },
        },
      }),
    );
    expect(changed.mock.lastCall![0].layout).toEqual({ type: 'grid', columns: 4 });
  });

  it('is not shown for other layouts', async () => {
    const editor = document.createElement('view-assist-card-editor') as ViewAssistCardEditor;
    editor.hass = mockHass();
    editor.setConfig({ type: 'custom:view-assist-card', layout: 'stack' });
    document.body.appendChild(editor);
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector('va-card-grid-sizer')).toBeNull();
  });
});

describe('grid placement editor', () => {
  async function openWidget(layout: Record<string, unknown>) {
    const editor = document.createElement('view-assist-card-editor') as ViewAssistCardEditor;
    editor.hass = mockHass();
    editor.setConfig({
      type: 'custom:view-assist-card',
      layout: layout as never,
      widgets: [{ type: 'clock' }],
    });
    const changed = vi.fn();
    editor.addEventListener('config-changed', (ev) =>
      changed((ev as CustomEvent<{ config: ViewAssistCardConfig }>).detail.config),
    );
    document.body.appendChild(editor);
    await editor.updateComplete;
    editor
      .shadowRoot!.querySelector('va-card-widget-list')!
      .dispatchEvent(new CustomEvent('edit-widget', { detail: { index: 0 } }));
    await editor.updateComplete;
    const widgetEditor = editor.shadowRoot!.querySelector('va-card-widget-editor') as Updatable;
    await widgetEditor.updateComplete;
    return { editor, widgetEditor, changed };
  }

  const tabs = (widgetEditor: HTMLElement) =>
    widgetEditor.shadowRoot!.querySelector('va-card-editor-tabs') as Updatable | null;

  async function selectTab(widgetEditor: Updatable, id: string) {
    const bar = tabs(widgetEditor)!;
    await bar.updateComplete;
    (bar.shadowRoot!.querySelector(`#tab-${id}`) as HTMLElement).click();
    await widgetEditor.updateComplete;
  }

  it('shows options and position as two tabs, opening on options', async () => {
    const { widgetEditor } = await openWidget({ type: 'grid' });
    const bar = tabs(widgetEditor)!;
    expect((bar as unknown as { tabs: { id: string; label: string }[] }).tabs).toEqual([
      expect.objectContaining({ id: 'options', label: 'Options' }),
      expect.objectContaining({ id: 'position', label: 'Position in grid' }),
    ]);
    const forms = () => [...widgetEditor.shadowRoot!.querySelectorAll('ha-form')];
    expect(forms()).toHaveLength(1);
    expect(forms()[0].hasAttribute('hidden')).toBe(false);

    await selectTab(widgetEditor, 'position');
    expect(forms()).toHaveLength(2);
    expect(forms().map((f) => f.hasAttribute('hidden'))).toEqual([false, true]);
  });

  it('sets a widget box and size on the position tab', async () => {
    const { widgetEditor, changed } = await openWidget({ type: 'grid', columns: 3, rows: 2 });
    await selectTab(widgetEditor, 'position');
    const placementForm = widgetEditor.shadowRoot!.querySelector('ha-form:not([hidden])')!;
    placementForm.dispatchEvent(
      new CustomEvent('value-changed', {
        detail: { value: { box: '2:1', column_span: 2, row_span: 1 } },
        bubbles: true,
      }),
    );
    expect(changed).toHaveBeenLastCalledWith(
      expect.objectContaining({
        widgets: [{ type: 'clock', placement: { row: 2, column: 1, column_span: 2 } }],
      }),
    );
  });

  it('has no tabs for layouts that arrange items themselves', async () => {
    const { widgetEditor } = await openWidget({ type: 'stack' });
    expect(tabs(widgetEditor)).toBeNull();
    expect(widgetEditor.shadowRoot!.querySelectorAll('ha-form')).toHaveLength(1);
    expect(widgetEditor.shadowRoot!.textContent).not.toContain('Position in grid');
  });
});
