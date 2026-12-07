import { mdiNumeric1BoxOutline, mdiNumeric2BoxOutline } from '@mdi/js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../src/view-assist-card';
import type { ViewAssistCardEditor } from '../src/editor/view-assist-card-editor';
import { resizePair, type GridSizer } from '../src/editor/grid-sizer';
import {
  areaPlacement,
  moveArea,
  resizeArea,
  trackAt,
  type PlacementGrid,
} from '../src/editor/placement-grid';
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

const shadow = (el: Element, selector: string) => el.shadowRoot!.querySelector(selector)!;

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

  it('fills its box by default, or anchors its content to the top, middle or bottom', () => {
    const layout = grid(2, 2);
    // Fill comes from the grid itself, so nothing is set on the item.
    expect(placementStyle({ row: 1, column: 1, align: 'stretch' }, layout)).toEqual({
      'grid-column': '1 / span 1',
      'grid-row': '1 / span 1',
    });
    // Anchored: the item still fills its box; its content keeps its own height at that edge.
    expect(placementStyle({ align: 'start' }, layout)).toMatchObject({
      '--va-item-align': 'flex-start',
    });
    expect(placementStyle({ align: 'center' }, layout)).toEqual({
      '--va-item-align': 'center',
      '--va-item-height': 'auto',
    });
    // Alignment alone keeps automatic placement.
    expect(placementStyle({ align: 'end' }, layout)).toEqual({
      '--va-item-align': 'flex-end',
      '--va-item-height': 'auto',
    });
    expect(placement.toForm({ align: 'stretch' }, layout)).toMatchObject({ align: 'stretch' });
    expect(placement.fromForm({ box: 'auto', align: 'center' }, layout)).toEqual({
      align: 'center',
    });
    expect(placement.fromForm({ box: 'auto', align: 'stretch' }, layout)).toBeUndefined();
    expect(placement.toForm({ align: 'end' }, layout)).toMatchObject({ align: 'end' });
    expect(() => placement.validate({ align: 'middle' }, 'Widget 1')).toThrow(
      /placement.align must be one of stretch, start, center, end/,
    );
  });

  it('makes every item fill its box by default', async () => {
    const { el } = await createCard({ layout: { type: 'grid' }, widgets: [{ type: 'clock' }] });
    const css = String(
      (customElements.get('va-card-layout-grid') as unknown as { styles: unknown[] }).styles[1],
    );
    expect(css).toContain('--va-item-align: flex-start;');
    expect(css).toContain('--va-item-height: 100%;');
    expect(el.shadowRoot!.querySelector('.grid')).not.toBeNull();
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
      layout: { type: 'grid', columns: 3, rows: 2, gap: 12, padding: 20 },
      widgets: [
        { type: 'clock', placement: { row: 1, column: 2, column_span: 2 } },
        { type: 'clock' },
      ],
    });
    const container = el.shadowRoot!.querySelector('.grid') as HTMLElement;
    expect(container.style.getPropertyValue('--column-template')).toBe('repeat(3, minmax(0, 1fr))');
    expect(container.style.getPropertyValue('--row-template')).toBe('repeat(2, minmax(0, 1fr))');
    expect(container.style.getPropertyValue('--gap')).toBe('12px');
    // The space around the grid is its own option, not the gap.
    expect(container.style.getPropertyValue('--grid-padding')).toBe('20px');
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
        layout: { type: 'view' },
        widgets: [{ type: 'clock', placement: { row: -1 } }],
      }),
    ).not.toThrow();
  });
});

describe('grid overflow', () => {
  const style = (el: Updatable) => (el.shadowRoot!.querySelector('.grid') as HTMLElement).style;

  it('clips items to their boxes unless overflow is allowed', async () => {
    const clipped = await createCard({ layout: { type: 'grid' } });
    expect(style(clipped.el).getPropertyValue('--va-item-overflow')).toBe('hidden');
    expect(style(clipped.el).getPropertyValue('--va-item-card-overflow')).toBe('clip');
    expect(style(clipped.el).getPropertyValue('--va-item-max-height')).toBe('100%');
    document.body.innerHTML = '';
    const open = await createCard({ layout: { type: 'grid', overflow: true } });
    expect(style(open.el).getPropertyValue('--va-item-overflow')).toBe('visible');
    expect(style(open.el).getPropertyValue('--va-item-card-overflow')).toBe('visible');
    expect(style(open.el).getPropertyValue('--va-item-max-height')).toBe('none');
  });

  it('validates the options and offers them in the editor', () => {
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    const set = (layout: Record<string, unknown>) => () =>
      card.setConfig({ type: 'x', layout: { type: 'grid', ...layout } });
    expect(set({ overflow: true })).not.toThrow();
    expect(set({ overflow: 'yes' })).toThrow(/grid: overflow must be true or false/);
    expect(set({ padding: 0, gap: 0 })).not.toThrow();
    expect(set({ padding: -4 })).toThrow(/grid: padding must be a number of px from 0/);
    const names = gridLayout.schema((k) => k, grid(2, 2)).map((f) => f.name);
    expect(names).toEqual(['', 'gap', 'padding', 'overflow']);
  });
});

describe('grid options', () => {
  it('sets the columns and rows with sliders, side by side on one row', () => {
    const [row] = gridLayout.schema((k) => k, grid(2, 2)) as unknown as {
      type: string;
      column_min_width: string;
      schema: { name: string; selector: { number: { mode: string; max: number } } }[];
    }[];
    expect(row.type).toBe('grid');
    expect(row.column_min_width).toBe('100px');
    expect(row.schema.map((f) => [f.name, f.selector.number.mode, f.selector.number.max])).toEqual([
      ['columns', 'slider', 4],
      ['rows', 'slider', 3],
    ]);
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

  it("is shown on the grid's page and saves through the card editor", async () => {
    const editor = document.createElement('view-assist-card-editor') as ViewAssistCardEditor;
    editor.hass = mockHass();
    editor.setConfig({ type: 'custom:view-assist-card', layout: { type: 'grid', columns: 3 } });
    const openLayoutPage = async () => {
      const picker = editor.shadowRoot!.querySelector('va-card-layout-picker') as Updatable;
      await picker.updateComplete;
      (picker.shadowRoot!.querySelector('.tile.active .body') as HTMLElement).click();
      await editor.updateComplete;
    };
    const changed = vi.fn();
    editor.addEventListener('config-changed', (ev) =>
      changed((ev as CustomEvent<{ config: ViewAssistCardConfig }>).detail.config),
    );
    document.body.appendChild(editor);
    await editor.updateComplete;
    // On the layout's page, under its options.
    expect(editor.shadowRoot!.querySelector('va-card-grid-sizer')).toBeNull();
    await openLayoutPage();
    const sizer = editor.shadowRoot!.querySelector('va-card-grid-sizer') as GridSizer;
    expect(sizer.config).toEqual({
      type: 'grid',
      columns: 3,
      rows: 2,
      gap: 8,
      padding: 8,
      overflow: false,
    });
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

  const panels = (widgetEditor: HTMLElement) =>
    [...widgetEditor.shadowRoot!.querySelectorAll('.group')].map((group) => [
      group.getAttribute('data-section') ?? group.id,
      group.querySelector('.group-title')!.textContent!.trim(),
    ]);

  it('starts with Layout and Positioning: position, columns and rows to fill, and alignment', async () => {
    const { widgetEditor } = await openWidget({ type: 'grid' });
    expect(widgetEditor.shadowRoot!.querySelector('va-card-editor-tabs')).toBeNull();
    expect(panels(widgetEditor)).toEqual([
      ['group-layout', 'Layout and Positioning'],
      ['style', 'Style'],
      ['settings', 'Settings'],
    ]);
    // The clock has no layout options of its own: just its place in the grid.
    expect(widgetEditor.shadowRoot!.querySelector('#group-layout .layout-options')).toBeNull();
    // An interactive grid instead of a box dropdown and span sliders.
    const grid = shadow(widgetEditor, '#group-layout va-card-placement-grid') as Updatable & {
      layout: GridLayoutConfig;
      widgets: unknown[];
      index: number;
    };
    expect(grid.layout).toMatchObject({ type: 'grid', columns: 2, rows: 2 });
    expect(grid.widgets).toEqual([{ type: 'clock' }]);
    expect(grid.index).toBe(0);
    expect(widgetEditor.shadowRoot!.querySelector('#group-layout ha-form')).toBeNull();
    // Alignment as icon tiles under it.
    const align = shadow(widgetEditor, 'va-card-icon-radio[data-name=align]') as Updatable & {
      label: string;
      value: string;
      options: { value: string; label: string; icon: string }[];
    };
    expect(align.label).toBe('Vertical alignment');
    expect(align.value).toBe('stretch');
    expect(align.options.map((o) => [o.value, o.label, !!o.icon])).toEqual([
      ['stretch', 'Fill the box', true],
      ['start', 'Top', true],
      ['center', 'Middle', true],
      ['end', 'Bottom', true],
    ]);
    expect(
      widgetEditor.shadowRoot!.querySelector('[data-section=style] .group-help')!.textContent,
    ).toBe(
      'Leave sizes empty for the defaults: time 40vh, date 10vh (a share of the screen height).',
    );
  });

  it('saves the placement the grid reports', async () => {
    const { widgetEditor, changed } = await openWidget({ type: 'grid', columns: 3, rows: 2 });
    shadow(widgetEditor, '#group-layout va-card-placement-grid').dispatchEvent(
      new CustomEvent('placement-changed', {
        detail: { placement: { row: 2, column: 1, column_span: 2 } },
      }),
    );
    expect(changed).toHaveBeenLastCalledWith(
      expect.objectContaining({
        widgets: [{ type: 'clock', placement: { row: 2, column: 1, column_span: 2 } }],
      }),
    );
    shadow(widgetEditor, '#group-layout va-card-placement-grid').dispatchEvent(
      new CustomEvent('placement-changed', { detail: { placement: undefined } }),
    );
    expect(changed.mock.lastCall![0].widgets).toEqual([{ type: 'clock' }]);
  });

  it('sets the vertical alignment from the icon tiles, keeping the position', async () => {
    const { editor, widgetEditor, changed } = await openWidget({ type: 'grid' });
    shadow(widgetEditor, 'va-card-icon-radio[data-name=align]').dispatchEvent(
      new CustomEvent('icon-radio-changed', { detail: { value: 'end' } }),
    );
    expect(changed.mock.lastCall![0].widgets).toEqual([
      { type: 'clock', placement: { align: 'end' } },
    ]);
    await editor.updateComplete;
  });

  it("shows a widget's full/panel choice as Mode, numbered tiles at the top of Style", async () => {
    const editor = document.createElement('view-assist-card-editor') as ViewAssistCardEditor;
    editor.hass = mockHass();
    const changed = vi.fn();
    editor.addEventListener('config-changed', (ev) =>
      changed((ev as CustomEvent<{ config: ViewAssistCardConfig }>).detail.config),
    );
    editor.setConfig({
      type: 'custom:view-assist-card',
      layout: { type: 'grid' },
      widgets: [{ type: 'todo' }],
    });
    document.body.appendChild(editor);
    await editor.updateComplete;
    editor
      .shadowRoot!.querySelector('va-card-widget-list')!
      .dispatchEvent(new CustomEvent('edit-widget', { detail: { index: 0 } }));
    await editor.updateComplete;
    const widgetEditor = editor.shadowRoot!.querySelector('va-card-widget-editor') as Updatable;
    await widgetEditor.updateComplete;
    // Nothing of the widget's own in Layout and Positioning: just where it sits.
    expect(widgetEditor.shadowRoot!.querySelector('#group-layout [data-name=layout]')).toBeNull();
    expect(
      widgetEditor.shadowRoot!.querySelector('#group-layout va-card-icon-radio[data-name=align]'),
    ).not.toBeNull();
    const mode = shadow(
      widgetEditor,
      '[data-section=style] > .fields:first-of-type',
    ) as Updatable & {
      label: string;
      value: string;
      options: { value: string; label: string; icon: string }[];
    };
    expect(mode.getAttribute('data-name')).toBe('layout');
    expect(mode.label).toBe('Mode');
    expect(mode.value).toBe('full');
    expect(mode.options.map((o) => [o.value, o.label, o.icon])).toEqual([
      ['full', 'Full page', mdiNumeric1BoxOutline],
      ['panel', 'Panel', mdiNumeric2BoxOutline],
    ]);
    mode.dispatchEvent(new CustomEvent('icon-radio-changed', { detail: { value: 'panel' } }));
    expect(changed.mock.lastCall![0].widgets).toEqual([{ type: 'todo', layout: 'panel' }]);
    // The to-do style is the Theme: Home Assistant or Notepaper.
    const theme = shadow(widgetEditor, '[data-section=style] ha-form') as unknown as {
      schema: { name: string; selector: { select: { options: { label: string }[] } } }[];
      computeLabel: (field: { name: string }) => string;
    };
    expect(theme.schema[0].name).toBe('style');
    expect(theme.computeLabel(theme.schema[0])).toBe('Theme');
    expect(theme.schema[0].selector.select.options.map((o) => o.label)).toEqual([
      'Home Assistant',
      'Notepaper',
    ]);
  });

  it('has no position fields for layouts that arrange items themselves', async () => {
    const { widgetEditor } = await openWidget({ type: 'view' });
    // The clock has no layout options either, so no Layout panel at all.
    expect(widgetEditor.shadowRoot!.querySelector('#group-layout')).toBeNull();
    expect(widgetEditor.shadowRoot!.querySelector('va-card-placement-grid')).toBeNull();
  });
});

describe('placement grid', () => {
  it('moves, resizes and finds boxes within the grid', () => {
    expect(trackAt(0.1, [50, 50])).toBe(1);
    expect(trackAt(0.6, [50, 50])).toBe(2);
    expect(trackAt(0.6, [70, 30])).toBe(1);
    const area = { row: 1, column: 1, rowSpan: 1, columnSpan: 2 };
    // Moving keeps it whole inside the grid.
    expect(moveArea(area, 2, 3, 2, 3)).toEqual({ row: 2, column: 2, rowSpan: 1, columnSpan: 2 });
    // Each edge: never less than one box, never outside.
    expect(resizeArea(area, 's', 2, 1, 2, 3)).toMatchObject({ row: 1, rowSpan: 2 });
    expect(resizeArea(area, 'e', 1, 9, 2, 3)).toMatchObject({ column: 1, columnSpan: 3 });
    expect(resizeArea(area, 'e', 1, 1, 2, 3)).toMatchObject({ columnSpan: 1 });
    const lower = { row: 2, column: 2, rowSpan: 1, columnSpan: 1 };
    expect(resizeArea(lower, 'n', 1, 2, 2, 3)).toEqual({
      row: 1,
      column: 2,
      rowSpan: 2,
      columnSpan: 1,
    });
    expect(resizeArea(lower, 'w', 2, 1, 2, 3)).toEqual({
      row: 2,
      column: 1,
      rowSpan: 1,
      columnSpan: 2,
    });
    expect(resizeArea(lower, 'w', 2, 3, 2, 3)).toEqual(lower);
    // Spans of 1 are left out; the alignment is kept.
    expect(
      areaPlacement({ row: 2, column: 1, rowSpan: 1, columnSpan: 2 }, { align: 'end' }),
    ).toEqual({
      align: 'end',
      row: 2,
      column: 1,
      column_span: 2,
    });
  });

  async function createGrid(widgets: Record<string, unknown>[], index = 0, layout = grid(3, 2)) {
    const element = document.createElement('va-card-placement-grid') as PlacementGrid;
    element.hass = mockHass();
    element.layout = layout;
    element.widgets = widgets as never;
    element.index = index;
    const changed = vi.fn();
    element.addEventListener('placement-changed', (ev) =>
      changed((ev as CustomEvent<{ placement: unknown }>).detail.placement),
    );
    document.body.appendChild(element);
    await element.updateComplete;
    // A 300 x 200 frame: 100 px columns, 100 px rows.
    (shadow(element, '.frame') as HTMLElement).getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 300, height: 200 }) as DOMRect;
    return { element, changed };
  }

  const pointer = (target: Element, type: string, x: number, y: number) =>
    target.dispatchEvent(
      new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, bubbles: true }),
    );

  it('shows an automatic item in the next free box, the others muted, nothing saved', async () => {
    const { element, changed } = await createGrid(
      [{ type: 'clock', placement: { row: 1, column: 1, column_span: 2 } }, { type: 'weather' }],
      1,
    );
    const current = shadow(element, '.current') as HTMLElement;
    expect([current.style.gridRow, current.style.gridColumn]).toEqual(['1 / span 1', '3 / span 1']);
    expect(current.textContent).toContain('Weather');
    expect(
      [...element.shadowRoot!.querySelectorAll<HTMLElement>('.other')].map((o) => [
        o.textContent!.trim(),
        o.style.gridColumn,
      ]),
    ).toEqual([['Clock', '1 / span 2']]);
    expect(shadow(element, '.status').textContent).toContain('Automatic (next free box)');
    expect(element.shadowRoot!.querySelector('.automatic')).toBeNull();
    expect(element.shadowRoot!.querySelectorAll('.cell')).toHaveLength(6);
    expect(changed).not.toHaveBeenCalled();
  });

  it('moves the item by dragging it, saving when released', async () => {
    const { element, changed } = await createGrid([{ type: 'clock' }]);
    const current = shadow(element, '.current') as HTMLElement;
    pointer(current, 'pointerdown', 50, 50);
    pointer(current, 'pointermove', 250, 150);
    await element.updateComplete;
    expect((shadow(element, '.current') as HTMLElement).style.gridColumn).toBe('3 / span 1');
    expect(changed).not.toHaveBeenCalled();
    pointer(current, 'pointerup', 250, 150);
    expect(changed).toHaveBeenLastCalledWith({ row: 2, column: 3 });
  });

  it('fills more columns and rows by dragging an edge', async () => {
    const { element, changed } = await createGrid([
      { type: 'clock', placement: { row: 1, column: 1 } },
    ]);
    const east = shadow(element, '.handle.e');
    pointer(east, 'pointerdown', 95, 50);
    pointer(east, 'pointermove', 280, 50);
    pointer(east, 'pointerup', 280, 50);
    expect(changed).toHaveBeenLastCalledWith({ row: 1, column: 1, column_span: 3 });
    const south = shadow(element, '.handle.s');
    pointer(south, 'pointerdown', 50, 95);
    pointer(south, 'pointermove', 50, 190);
    pointer(south, 'pointerup', 50, 190);
    expect(changed).toHaveBeenLastCalledWith({ row: 1, column: 1, row_span: 2 });
  });

  it('moves to a clicked box, keeping its size where it fits', async () => {
    const { element, changed } = await createGrid([
      { type: 'clock', placement: { row: 1, column: 1, column_span: 2, align: 'end' } },
    ]);
    (shadow(element, '.cell[data-row="2"][data-column="3"]') as HTMLElement).click();
    expect(changed).toHaveBeenLastCalledWith({ row: 2, column: 2, column_span: 2, align: 'end' });
  });

  it('moves with the arrow keys and resizes with Shift', async () => {
    const { element, changed } = await createGrid([
      { type: 'clock', placement: { row: 1, column: 1 } },
    ]);
    const key = (key: string, shiftKey = false) =>
      shadow(element, '.current').dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey }));
    key('ArrowRight');
    expect(changed).toHaveBeenLastCalledWith({ row: 1, column: 2 });
    key('ArrowDown', true);
    expect(changed).toHaveBeenLastCalledWith({ row: 1, column: 1, row_span: 2 });
    changed.mockClear();
    key('ArrowLeft'); // already at the left edge
    expect(changed).not.toHaveBeenCalled();
  });

  it('goes back to automatic, keeping the alignment', async () => {
    const { element, changed } = await createGrid([
      { type: 'clock', placement: { row: 2, column: 2, align: 'center' } },
    ]);
    (shadow(element, '.automatic') as HTMLElement).click();
    expect(changed).toHaveBeenLastCalledWith({ align: 'center' });
  });

  it('says when an automatic item has no free box', async () => {
    const { element } = await createGrid([{ type: 'clock' }, { type: 'weather' }], 1, grid(1, 1));
    expect(element.shadowRoot!.querySelector('.current')).toBeNull();
    expect(shadow(element, '.status').textContent).toContain('No free box');
  });
});
