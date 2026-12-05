import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  configNameError,
  configNames,
  getDisplayConfig,
  getPreviewConfigName,
  newConfigName,
  selectConfigName,
  setDisplayConfig,
  setPreviewConfigName,
  validateConfigs,
} from '../src/configs';
import type { ViewAssistCardEditor } from '../src/editor/view-assist-card-editor';
import { migrateConfig } from '../src/migrate';
import '../src/view-assist-card';
import type { ViewAssistCard } from '../src/view-assist-card';
import type { ViewAssistCardConfig } from '../src/types/config';
import { POLL_INTERVAL_MS } from '../src/viewassist/store';
import type { VAStatus } from '../src/viewassist/types';
import { mockHass } from './helpers';

type Updatable = HTMLElement & { updateComplete: Promise<boolean> };

const CONFIG: ViewAssistCardConfig = {
  type: 'custom:view-assist-card',
  header: { elements: [{ type: 'clock' }] },
  layout: 'stack',
  widgets: [{ type: 'clock' }],
  alternates: [
    { name: 'music', layout: 'grid', widgets: [{ type: 'timers' }] },
    { name: 'night', widgets: [{ type: 'todo' }] },
  ],
};

afterEach(() => {
  document.body.innerHTML = '';
  window.viewassist = undefined;
  setPreviewConfigName(undefined);
  vi.useRealTimers();
});

describe('configuration helpers', () => {
  it('names the top level default, then each named configuration', () => {
    expect(configNames(CONFIG)).toEqual(['default', 'music', 'night']);
    expect(configNames({ type: 'x' })).toEqual(['default']);
  });

  it('picks the display_layout configuration, else the default', () => {
    const names = configNames(CONFIG);
    expect(selectConfigName(names, 'music')).toBe('music');
    expect(selectConfigName(names, 'party')).toBe('default');
    expect(selectConfigName(names, undefined)).toBe('default');
    expect(selectConfigName(names, null)).toBe('default');
    expect(selectConfigName(names, 3)).toBe('default');
  });

  it('reads and replaces one configuration', () => {
    expect(getDisplayConfig(CONFIG, 'default')).toEqual({
      header: CONFIG.header,
      layout: 'stack',
      widgets: [{ type: 'clock' }],
    });
    expect(getDisplayConfig(CONFIG, 'music')).toEqual({
      layout: 'grid',
      widgets: [{ type: 'timers' }],
    });
    const top = setDisplayConfig(CONFIG, 'default', { widgets: [] });
    expect(top).not.toHaveProperty('header');
    expect(top.widgets).toEqual([]);
    expect(top.alternates).toBe(CONFIG.alternates);
    const named = setDisplayConfig(CONFIG, 'night', { layout: 'stack' });
    expect(named.alternates![1]).toEqual({ name: 'night', layout: 'stack' });
    expect(named.alternates![0]).toBe(CONFIG.alternates![0]);
    expect(named.widgets).toBe(CONFIG.widgets);
  });

  it('validates names', () => {
    expect(() => validateConfigs(undefined)).not.toThrow();
    expect(() => validateConfigs(CONFIG.alternates)).not.toThrow();
    expect(() => validateConfigs({})).toThrow(/list/);
    expect(() => validateConfigs(['x'])).toThrow(/entry 1 must be an object/);
    expect(() => validateConfigs([{ layout: 'stack' }])).toThrow(/must have a name/);
    expect(() => validateConfigs([{ name: 'default' }])).toThrow(/top-level/);
    expect(() => validateConfigs([{ name: 'a' }, { name: 'a' }])).toThrow(/used twice/);
    expect(configNameError(' ', [])).toBe('empty');
    expect(configNameError('a', ['a'])).toBe('duplicate');
    expect(configNameError('b', ['a'])).toBeUndefined();
  });

  it('finds a free name for a new configuration', () => {
    expect(newConfigName(['default'])).toBe('alternate_1');
    expect(newConfigName(['default', 'alternate_1', 'alternate_3'])).toBe('alternate_2');
  });

  it('migrates named configurations too', () => {
    const migrated = migrateConfig({
      type: 'x',
      alternates: [{ name: 'weather', layout: 'weather' }],
    });
    expect(migrated.alternates![0]).toEqual({
      name: 'weather',
      layout: { type: 'grid', columns: 1, rows: 1 },
      widgets: [{ type: 'weather' }],
    });
  });
});

describe('card configurations', () => {
  beforeEach(() => vi.useFakeTimers());

  async function createCard(status: VAStatus | undefined, preview = false) {
    window.viewassist = status ? { config: status } : undefined;
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    card.setConfig(CONFIG);
    card.hass = mockHass();
    card.preview = preview;
    document.body.appendChild(card);
    await card.updateComplete;
    return card;
  }

  const shown = (card: ViewAssistCard) => ({
    layout: card.shadowRoot!.querySelector('.body > *')?.localName,
    widgets: [...card.shadowRoot!.querySelectorAll('.body > * > *')].map((el) => el.localName),
    header: !!card.shadowRoot!.querySelector('va-card-header'),
  });

  it('draws the default without a display_layout, or off-device', async () => {
    expect(shown(await createCard({ mode: 'normal' }))).toEqual({
      layout: 'va-card-layout-stack',
      widgets: ['va-card-widget-clock'],
      header: true,
    });
    document.body.innerHTML = '';
    expect(shown(await createCard(undefined)).widgets).toEqual(['va-card-widget-clock']);
  });

  it('draws the configuration named by display_layout, with its own header', async () => {
    expect(shown(await createCard({ display_layout: 'music' }))).toEqual({
      layout: 'va-card-layout-grid',
      widgets: ['va-card-widget-timers'],
      header: false,
    });
  });

  it('falls back to the default for an unknown name', async () => {
    expect(shown(await createCard({ display_layout: 'party' })).widgets).toEqual([
      'va-card-widget-clock',
    ]);
  });

  it('follows display_layout as it changes', async () => {
    const card = await createCard({ display_layout: 'default' });
    window.viewassist = { config: { display_layout: 'night' } };
    vi.advanceTimersByTime(POLL_INTERVAL_MS);
    await card.updateComplete;
    expect(shown(card).widgets).toEqual(['va-card-widget-todo']);
    window.viewassist = { config: { mode: 'normal' } };
    vi.advanceTimersByTime(POLL_INTERVAL_MS);
    await card.updateComplete;
    expect(shown(card).widgets).toEqual(['va-card-widget-clock']);
  });

  it('previews the configuration open in the editor', async () => {
    const card = await createCard({ display_layout: 'night' }, true);
    setPreviewConfigName('music');
    await card.updateComplete;
    expect(shown(card).widgets).toEqual(['va-card-widget-timers']);
    setPreviewConfigName(undefined);
    await card.updateComplete;
    expect(shown(card).widgets).toEqual(['va-card-widget-todo']);
  });

  it('rejects invalid configurations, naming the one at fault', () => {
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    expect(() =>
      card.setConfig({
        type: 'x',
        alternates: [{ name: 'a', widgets: [{ type: 'clock', date_format: 'nope' } as never] }],
      }),
    ).toThrow(/alternates "a": clock/);
    expect(() => card.setConfig({ type: 'x', alternates: [{ name: 'a' }, { name: 'a' }] })).toThrow(
      /used twice/,
    );
  });
});

describe('editor configurations', () => {
  async function createEditor(config: ViewAssistCardConfig) {
    const editor = document.createElement('view-assist-card-editor') as ViewAssistCardEditor;
    editor.hass = mockHass();
    editor.setConfig(config);
    const changed = vi.fn();
    editor.addEventListener('config-changed', (ev) =>
      changed((ev as CustomEvent<{ config: ViewAssistCardConfig }>).detail.config),
    );
    document.body.appendChild(editor);
    await editor.updateComplete;
    const last = (): ViewAssistCardConfig => changed.mock.lastCall![0];
    return { editor, changed, last };
  }

  const configTabs = (editor: ViewAssistCardEditor) =>
    editor.shadowRoot!.querySelector('va-card-editor-tabs.configs') as Updatable & {
      tabs: { id: string; label: string }[];
      selected: string;
    };

  async function openConfig(editor: ViewAssistCardEditor, name: string) {
    const tabs = configTabs(editor);
    await tabs.updateComplete;
    (tabs.shadowRoot!.querySelector(`#tab-config-${name}`) as HTMLElement).click();
    await editor.updateComplete;
  }

  async function openSection(editor: ViewAssistCardEditor, id: string) {
    const tabs = editor.shadowRoot!.querySelector('va-card-editor-tabs:not(.configs)') as Updatable;
    await tabs.updateComplete;
    (tabs.shadowRoot!.querySelector(`#tab-${id}`) as HTMLElement).click();
    await editor.updateComplete;
  }

  it('has a tab per configuration, the default first', async () => {
    const { editor } = await createEditor(CONFIG);
    expect(configTabs(editor).tabs.map((t) => t.label)).toEqual(['Default', 'music', 'night']);
    expect(configTabs(editor).selected).toBe('config-default');
    expect(getPreviewConfigName()).toBe('default');
  });

  it('edits the selected configuration only, and previews it', async () => {
    const { editor, last } = await createEditor(CONFIG);
    await openConfig(editor, 'music');
    expect(getPreviewConfigName()).toBe('music');
    const list = editor.shadowRoot!.querySelector('va-card-widget-list') as HTMLElement & {
      widgets: unknown[];
    };
    expect(list.widgets).toEqual([{ type: 'timers' }]);
    list.dispatchEvent(new CustomEvent('widgets-changed', { detail: { widgets: [] } }));
    expect(last().alternates![0]).toEqual({ name: 'music', layout: 'grid', widgets: [] });
    expect(last().widgets).toEqual([{ type: 'clock' }]);
  });

  it('adds a configuration as a copy of the default', async () => {
    const { editor, last } = await createEditor({ type: 'x', layout: 'stack' });
    (editor.shadowRoot!.querySelector('.add-config') as HTMLElement).click();
    await editor.updateComplete;
    expect(last().alternates).toEqual([{ name: 'alternate_1', layout: 'stack' }]);
    expect(configTabs(editor).selected).toBe('config-alternate_1');
    expect(getPreviewConfigName()).toBe('alternate_1');
  });

  it('renames a configuration, refusing empty or taken names', async () => {
    const { editor, changed, last } = await createEditor(CONFIG);
    await openConfig(editor, 'music');
    await openSection(editor, 'card');
    const form = () =>
      editor.shadowRoot!.querySelector('.config-name') as HTMLElement & {
        data: { name: string };
        error?: { name: string };
      };
    const rename = async (name: string) => {
      form().dispatchEvent(new CustomEvent('value-changed', { detail: { value: { name } } }));
      await editor.updateComplete;
    };
    expect(form().data).toEqual({ name: 'music' });
    await rename('night');
    expect(changed).not.toHaveBeenCalled();
    expect(form().error).toEqual({ name: 'Another configuration has this name' });
    await rename('default');
    expect(form().error?.name).toMatch(/main configuration/);
    await rename('');
    expect(form().error).toEqual({ name: 'Enter a name' });
    await rename('radio');
    expect(form().error).toBeUndefined();
    expect(last().alternates!.map((c) => c.name)).toEqual(['radio', 'night']);
    expect(configTabs(editor).selected).toBe('config-radio');
  });

  it('has no name field for the default', async () => {
    const { editor } = await createEditor(CONFIG);
    await openSection(editor, 'card');
    expect(editor.shadowRoot!.querySelector('.config-name')).toBeNull();
  });

  it('deletes an alternate from the delete icon on its tab', async () => {
    const { editor, last } = await createEditor(CONFIG);
    const tabs = configTabs(editor);
    await tabs.updateComplete;
    const action = (name: string) =>
      tabs.shadowRoot!.querySelector(`#action-config-${name}`) as HTMLElement | null;
    // Only alternates have one.
    expect(action('default')).toBeNull();
    expect(action('night')!.getAttribute('aria-label')).toBe(
      'Delete alternate configuration "night"',
    );
    // Deleting another tab's alternate keeps the open one.
    await openConfig(editor, 'music');
    action('night')!.click();
    await editor.updateComplete;
    expect(last().alternates!.map((c) => c.name)).toEqual(['music']);
    expect(configTabs(editor).selected).toBe('config-music');
    // Deleting the open one returns to the default; the last one removes the key.
    await tabs.updateComplete;
    action('music')!.click();
    await editor.updateComplete;
    expect(last()).not.toHaveProperty('alternates');
    expect(configTabs(editor).selected).toBe('config-default');
    expect(configTabs(editor).tabs.map((t) => t.label)).toEqual(['Default']);
  });

  it('deletes the focused alternate with the Delete key', async () => {
    const { editor, last } = await createEditor(CONFIG);
    await openConfig(editor, 'night');
    const tabs = configTabs(editor);
    await tabs.updateComplete;
    tabs
      .shadowRoot!.querySelector('#tab-config-night')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    await editor.updateComplete;
    expect(last().alternates!.map((c) => c.name)).toEqual(['music']);
  });

  it('ignores the Delete key on the default tab', async () => {
    const { editor, changed } = await createEditor(CONFIG);
    const tabs = configTabs(editor);
    await tabs.updateComplete;
    tabs
      .shadowRoot!.querySelector('#tab-config-default')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    expect(changed).not.toHaveBeenCalled();
  });

  it('clears the preview selection when closed', async () => {
    const { editor } = await createEditor(CONFIG);
    await openConfig(editor, 'night');
    editor.remove();
    expect(getPreviewConfigName()).toBeUndefined();
  });
});
