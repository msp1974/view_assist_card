import { afterEach, describe, expect, it, vi } from 'vitest';
import '../src/view-assist-card';
import type { ViewAssistCardEditor } from '../src/editor/view-assist-card-editor';
import { migrateConfig } from '../src/migrate';
import type { ViewAssistCard } from '../src/view-assist-card';
import type { ViewAssistCardConfig } from '../src/types/config';
import { mockHass } from './helpers';

const TYPE = 'custom:view-assist-card';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('config migration', () => {
  it('turns a weather or timers layout into that widget in a 1x1 grid', () => {
    expect(
      migrateConfig({
        type: TYPE,
        header: { elements: [{ type: 'clock' }] } as never,
        layout: { type: 'weather', entity: 'weather.home', show_hourly: true },
        widgets: [{ type: 'clock' }],
      }),
    ).toEqual({
      type: TYPE,
      // An older elements list becomes a key per element: only the unlisted timers differ.
      header: { timers: { show: false } },
      layout: { type: 'grid', columns: 1, rows: 1 },
      widgets: [{ type: 'weather', entity: 'weather.home', show_hourly: true }, { type: 'clock' }],
    });
    expect(migrateConfig({ type: TYPE, layout: 'timers' })).toEqual({
      type: TYPE,
      layout: { type: 'grid', columns: 1, rows: 1 },
      widgets: [{ type: 'timers' }],
    });
  });

  it('leaves current configs untouched', () => {
    const config: ViewAssistCardConfig = { type: TYPE, layout: { type: 'grid' }, widgets: [] };
    expect(migrateConfig(config)).toBe(config);
  });

  it('turns a stack, or no layout, into a grid with a box per widget', () => {
    const widgets = [{ type: 'clock' }, { type: 'weather' }];
    // No layout used to mean a vertical stack.
    expect(migrateConfig({ type: TYPE, widgets }).layout).toEqual({
      type: 'grid',
      columns: 1,
      rows: 2,
    });
    expect(migrateConfig({ type: TYPE }).layout).toEqual({ type: 'grid', columns: 1, rows: 1 });
    expect(migrateConfig({ type: TYPE, layout: 'stack', widgets }).layout).toEqual({
      type: 'grid',
      columns: 1,
      rows: 2,
    });
    // Horizontal: one row; the gap is kept; align/justify have no grid equivalent.
    expect(
      migrateConfig({
        type: TYPE,
        layout: { type: 'stack', direction: 'horizontal', gap: 20, justify: 'center' },
        widgets: [...widgets, { type: 'timers' }],
      }).layout,
    ).toEqual({ type: 'grid', columns: 3, rows: 1, gap: 20 });
    // Within the grid's limits (more widgets go in rows the grid adds below).
    const many = Array.from({ length: 6 }, () => ({ type: 'clock' }));
    expect(migrateConfig({ type: TYPE, widgets: many }).layout).toMatchObject({ rows: 3 });
    expect(
      migrateConfig({
        type: TYPE,
        layout: { type: 'stack', direction: 'horizontal' },
        widgets: many,
      }).layout,
    ).toMatchObject({ columns: 4, rows: 1 });
    // Alternates too.
    expect(
      migrateConfig({ type: TYPE, layout: 'grid', alternates: [{ name: 'a', widgets }] })
        .alternates![0].layout,
    ).toEqual({ type: 'grid', columns: 1, rows: 2 });
  });

  it('renders an old weather layout config as the weather widget', async () => {
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    card.setConfig({ type: TYPE, layout: { type: 'timers', confirm_cancel: true } } as never);
    card.hass = mockHass();
    document.body.appendChild(card);
    await card.updateComplete;
    expect(
      card.shadowRoot!.querySelector('va-card-layout-grid va-card-widget-timers'),
    ).not.toBeNull();
  });

  it('saves the migrated config with the next edit in the editor', async () => {
    const editor = document.createElement('view-assist-card-editor') as ViewAssistCardEditor;
    editor.hass = mockHass();
    editor.setConfig({ type: TYPE, layout: { type: 'weather', days: 3 } } as never);
    const changed = vi.fn();
    editor.addEventListener('config-changed', (ev) =>
      changed((ev as CustomEvent<{ config: ViewAssistCardConfig }>).detail.config),
    );
    document.body.appendChild(editor);
    await editor.updateComplete;
    expect(changed).not.toHaveBeenCalled(); // opening the editor doesn't save anything
    editor.shadowRoot!.querySelector('va-card-widget-list')!.dispatchEvent(
      new CustomEvent('widgets-changed', {
        detail: { widgets: [{ type: 'weather', days: 3 }, { type: 'clock' }] },
      }),
    );
    expect(changed).toHaveBeenLastCalledWith({
      type: TYPE,
      layout: { type: 'grid', columns: 1, rows: 1 },
      widgets: [{ type: 'weather', days: 3 }, { type: 'clock' }],
    });
  });
});
