import { afterEach, describe, expect, it, vi } from 'vitest';
import '../src/view-assist-card';
import type { ViewAssistCardEditor } from '../src/editor/view-assist-card-editor';
import { gridLayout, gridSize, placementStyle, type GridLayoutConfig } from '../src/layouts/grid';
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
    expect(container.style.getPropertyValue('--columns')).toBe('3');
    expect(container.style.getPropertyValue('--rows')).toBe('2');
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
