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
        header: { elements: [{ type: 'clock' }] },
        layout: { type: 'weather', entity: 'weather.home', show_hourly: true },
        widgets: [{ type: 'clock' }],
      }),
    ).toEqual({
      type: TYPE,
      header: { elements: [{ type: 'clock' }] },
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
    const none: ViewAssistCardConfig = { type: TYPE };
    expect(migrateConfig(none)).toBe(none);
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
