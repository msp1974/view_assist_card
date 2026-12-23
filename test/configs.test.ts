import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  configNameError,
  configNames,
  getDisplayConfig,
  getPreviewConfigName,
  newConfigName,
  orderConfig,
  selectConfigName,
  setDisplayConfig,
  setPreviewConfigName,
  validateConfigs,
  validateVersion,
} from '../src/configs';
import type { ViewAssistCardEditor } from '../src/editor/view-assist-card-editor';
import { migrateConfig } from '../src/migrate';
import '../src/view-assist-card';
import type { ViewAssistCard } from '../src/view-assist-card';
import type { ViewAssistCardConfig } from '../src/types/config';
import { POLL_INTERVAL_MS } from '../src/viewassist/store';
import type { VAStatus } from '../src/viewassist/types';
import { loadViewAssistDeviceNames } from '../src/viewassist/devices';
import { mockHass } from './helpers';

type Updatable = HTMLElement & { updateComplete: Promise<boolean> };

const CONFIG: ViewAssistCardConfig = {
  type: 'custom:view-assist-card',
  header: { clock: { show_seconds: true } },
  layout: 'grid',
  widgets: [{ type: 'clock' }],
  alternates: [
    { name: 'music', devices: ['Kitchen'], layout: 'grid', widgets: [{ type: 'timers' }] },
    { name: 'night', devices: ['Bedroom', 'Kitchen'], widgets: [{ type: 'todo' }] },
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

  it("picks the first alternate listing the device's name, else the default", () => {
    const alternates = CONFIG.alternates!;
    expect(selectConfigName(alternates, 'Bedroom')).toBe('night');
    // Kitchen is listed by both: the first wins.
    expect(selectConfigName(alternates, 'Kitchen')).toBe('music');
    expect(selectConfigName(alternates, 'Lounge')).toBe('default');
    expect(selectConfigName(alternates, '')).toBe('default');
    expect(selectConfigName(alternates, undefined)).toBe('default');
    expect(selectConfigName(alternates, null)).toBe('default');
    expect(selectConfigName([{ name: 'a' }], 'Kitchen')).toBe('default');
  });

  it('reads and replaces one configuration', () => {
    expect(getDisplayConfig(CONFIG, 'default')).toEqual({
      header: CONFIG.header,
      layout: 'grid',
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
    const named = setDisplayConfig(CONFIG, 'night', { layout: 'grid' });
    // Display keys are replaced; the name and devices stay.
    expect(named.alternates![1]).toEqual({
      name: 'night',
      devices: ['Bedroom', 'Kitchen'],
      layout: 'grid',
    });
    expect(named.alternates![0]).toBe(CONFIG.alternates![0]);
    expect(named.widgets).toBe(CONFIG.widgets);
  });

  it('validates names', () => {
    expect(() => validateConfigs(undefined)).not.toThrow();
    expect(() => validateConfigs(CONFIG.alternates)).not.toThrow();
    expect(() => validateConfigs({})).toThrow(/list/);
    expect(() => validateConfigs(['x'])).toThrow(/entry 1 must be an object/);
    expect(() => validateConfigs([{ layout: 'grid' }])).toThrow(/must have a name/);
    expect(() => validateConfigs([{ name: 'default' }])).toThrow(/top-level/);
    expect(() => validateConfigs([{ name: 'a' }, { name: 'a' }])).toThrow(/used twice/);
    expect(() => validateConfigs([{ name: 'a', devices: 'Kitchen' }])).toThrow(/devices/);
    expect(() => validateConfigs([{ name: 'a', devices: [1] }])).toThrow(/devices/);
    expect(configNameError(' ', [])).toBe('empty');
    expect(configNameError('a', ['a'])).toBe('duplicate');
    expect(configNameError('b', ['a'])).toBeUndefined();
  });

  it("orders each widget's keys: type, then the rest alphabetically (alternates too)", () => {
    const ordered = orderConfig({
      type: 'custom:view-assist-card',
      widgets: [
        { show_date: true, placement: { row: 2, column: 1 }, type: 'clock', align: 'left' },
        { scale: 90, card: { type: 'tile', entity: 'light.a' }, type: 'card' },
      ],
      alternates: [{ name: 'a', widgets: [{ layout: 'panel', type: 'weather' }] }],
    } as never);
    expect(ordered.widgets!.map((widget) => Object.keys(widget))).toEqual([
      ['type', 'align', 'placement', 'show_date'],
      ['type', 'card', 'scale'],
    ]);
    // Nested options (and an embedded card's own config) keep their order.
    expect(Object.keys((ordered.widgets![0] as { placement: object }).placement)).toEqual([
      'row',
      'column',
    ]);
    expect(Object.keys((ordered.widgets![1] as unknown as { card: object }).card)).toEqual([
      'type',
      'entity',
    ]);
    expect(Object.keys(ordered.alternates![0].widgets![0])).toEqual(['type', 'layout']);
  });

  it('orders the keys: header, background, layout, widgets (alternates too)', () => {
    const ordered = orderConfig({
      widgets: [],
      grid_options: { columns: 12 },
      alternates: [{ widgets: [], layout: 'grid', devices: ['Kitchen'], name: 'a' }],
      layout: 'grid',
      night_mode: { brightness: 5 },
      background: 'none',
      header: {},
      type: 'custom:view-assist-card',
    } as ViewAssistCardConfig);
    expect(Object.keys(ordered)).toEqual([
      'type',
      'header',
      'background',
      'night_mode',
      'layout',
      'widgets',
      'alternates',
      'grid_options',
    ]);
    expect(Object.keys(ordered.alternates![0])).toEqual(['name', 'devices', 'layout', 'widgets']);
  });

  it('puts the version right after the type, before the variables', () => {
    const ordered = orderConfig({
      widgets: [],
      variables: { a: 1 },
      header: {},
      version: '1.2.0',
      type: 'custom:view-assist-card',
    } as ViewAssistCardConfig);
    expect(Object.keys(ordered)).toEqual(['type', 'version', 'variables', 'header', 'widgets']);
  });

  it('accepts a version as text or a number', () => {
    expect(() => validateVersion(undefined)).not.toThrow();
    expect(() => validateVersion('1.2.0')).not.toThrow();
    expect(() => validateVersion(3)).not.toThrow();
    for (const bad of [true, ['1'], { major: 1 }, NaN]) {
      expect(() => validateVersion(bad)).toThrow('version must be text or a number');
    }
  });

  it('finds a free name for a new configuration', () => {
    expect(newConfigName(['default'])).toBe('Alt1');
    expect(newConfigName(['default', 'Alt1', 'Alt3'])).toBe('Alt2');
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
  /** A View Assist device status with this device name (`config.core.name`). */
  const device = (name: string): VAStatus => ({ config: { core: { name } } });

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

  it('draws the default on a device no alternate lists, or off-device', async () => {
    expect(shown(await createCard(device('Lounge')))).toEqual({
      layout: 'va-card-layout-grid',
      widgets: ['va-card-widget-clock'],
      header: true,
    });
    document.body.innerHTML = '';
    expect(shown(await createCard({ mode: 'normal' })).widgets).toEqual(['va-card-widget-clock']);
    document.body.innerHTML = '';
    expect(shown(await createCard(undefined)).widgets).toEqual(['va-card-widget-clock']);
  });

  it('draws the alternate listing the device, with only its own options', async () => {
    // Nothing is inherited from the default: no header of its own means none.
    expect(shown(await createCard(device('Bedroom')))).toEqual({
      layout: 'va-card-layout-grid',
      widgets: ['va-card-widget-todo'],
      header: false,
    });
    document.body.innerHTML = '';
    // Listed by two alternates: the first.
    expect(shown(await createCard(device('Kitchen')))).toEqual({
      layout: 'va-card-layout-grid',
      widgets: ['va-card-widget-timers'],
      header: false,
    });
  });

  it('follows the device status once it arrives', async () => {
    vi.useFakeTimers();
    // VA fills window.viewassist.config only after registering, often after the card renders.
    const card = await createCard(undefined);
    expect(shown(card).widgets).toEqual(['va-card-widget-clock']);
    window.viewassist = { config: device('Bedroom') };
    vi.advanceTimersByTime(POLL_INTERVAL_MS);
    await card.updateComplete;
    expect(shown(card).widgets).toEqual(['va-card-widget-todo']);
  });

  it('previews the configuration open in the editor', async () => {
    const card = await createCard(device('Bedroom'), true);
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

describe('configuration version', () => {
  it('is accepted by the card, and an invalid one is an error', () => {
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    expect(() => card.setConfig({ ...CONFIG, version: '2.1' })).not.toThrow();
    expect(() => card.setConfig({ ...CONFIG, version: 2 })).not.toThrow();
    expect(() => card.setConfig({ ...CONFIG, version: true as never })).toThrow(
      'version must be text or a number',
    );
  });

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
    return { editor, changed };
  }

  it('shows in Card settings as the first entry, not editable, and is kept on save', async () => {
    const { editor, changed } = await createEditor({ ...CONFIG, version: 1.5 });
    const group = editor.shadowRoot!.querySelector('#group-card')!;
    const rows = [...group.querySelectorAll('.nav-row')];
    expect(rows[0]!.id).toBe('row-version');
    const row = rows[0] as HTMLElement;
    expect(row.localName).toBe('div');
    expect(row.querySelector('.nav-title')!.textContent).toBe('Configuration version');
    expect(row.querySelector('.nav-description')!.textContent).toBe('1.5');
    expect(row.querySelector('.chevron')).toBeNull();
    expect(group.querySelectorAll('input, ha-textfield, ha-form')).toHaveLength(0);
    // Clicking it opens nothing.
    row.click();
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector('#group-card')).not.toBeNull();

    // Any change saves it unchanged, right after the type.
    (editor.shadowRoot!.querySelector('button.add-config') as HTMLElement).click();
    const saved = changed.mock.lastCall![0] as ViewAssistCardConfig;
    expect(saved.version).toBe(1.5);
    expect(Object.keys(saved).slice(0, 2)).toEqual(['type', 'version']);

    // Card-wide: an alternate's page shows it too.
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector('#row-version .nav-description')!.textContent).toBe(
      '1.5',
    );
  });

  it('shows no row without a version', async () => {
    const { editor } = await createEditor(CONFIG);
    expect(editor.shadowRoot!.querySelector('#row-version')).toBeNull();
    expect(editor.shadowRoot!.querySelector('#group-card .nav-row')!.id).toBe('row-header');
  });
});

describe('editor configurations', () => {
  async function createEditor(config: ViewAssistCardConfig, hass = mockHass()) {
    const editor = document.createElement('view-assist-card-editor') as ViewAssistCardEditor;
    editor.hass = hass;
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
    await backToMain(editor);
    const tabs = configTabs(editor);
    await tabs.updateComplete;
    (tabs.shadowRoot!.querySelector(`#tab-config-${name}`) as HTMLElement).click();
    await editor.updateComplete;
  }

  /** Open a page from its row on the main page (going back to the main page first). */
  async function openPage(editor: ViewAssistCardEditor, id: string) {
    await backToMain(editor);
    (editor.shadowRoot!.querySelector(`#row-${id}`) as HTMLElement).click();
    await editor.updateComplete;
  }

  async function backToMain(editor: ViewAssistCardEditor) {
    const back = editor.shadowRoot!.querySelector('.page-header .back') as HTMLElement | null;
    if (!back) return;
    back.click();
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
    expect(last().alternates![0]).toEqual({
      name: 'music',
      devices: ['Kitchen'],
      layout: 'grid',
      widgets: [],
    });
    expect(last().widgets).toEqual([{ type: 'clock' }]);
  });

  it('saves the keys in order', async () => {
    const { editor, last } = await createEditor({
      widgets: [{ type: 'clock' }],
      layout: 'grid',
      type: 'custom:view-assist-card',
    });
    await openPage(editor, 'header');
    editor.shadowRoot!.querySelector('va-card-header-editor')!.dispatchEvent(
      new CustomEvent('header-changed', {
        detail: { header: { clock: { show_seconds: true } } },
      }),
    );
    expect(Object.keys(last())).toEqual(['type', 'header', 'layout', 'widgets']);
  });

  it('adds a configuration as a copy of the default', async () => {
    const { editor, last } = await createEditor({ type: 'x', layout: 'grid' });
    const add = editor.shadowRoot!.querySelector('button.add-config') as HTMLElement;
    expect(add.textContent!.trim()).toBe('Add config');
    add.click();
    await editor.updateComplete;
    expect(last().alternates).toEqual([{ name: 'Alt1', layout: 'grid' }]);
    expect(configTabs(editor).selected).toBe('config-Alt1');
    expect(getPreviewConfigName()).toBe('Alt1');
  });

  it('renames a configuration, refusing empty or taken names', async () => {
    const { editor, changed, last } = await createEditor(CONFIG);
    await openConfig(editor, 'music');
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
    expect(editor.shadowRoot!.querySelector('.config-name')).toBeNull();
  });

  /** Answer the "Delete alternate configuration?" window. */
  async function answer(editor: ViewAssistCardEditor, button: 'confirm' | 'cancel') {
    const dialog = editor.shadowRoot!.querySelector('va-card-confirm-dialog') as Updatable;
    await dialog.updateComplete;
    (dialog.shadowRoot!.querySelector(`.${button}`) as HTMLElement).click();
    await new Promise((resolve) => setTimeout(resolve));
    await editor.updateComplete;
  }

  it('asks before deleting an alternate, and keeps it on Cancel', async () => {
    const { editor, changed } = await createEditor(CONFIG);
    const tabs = configTabs(editor);
    await tabs.updateComplete;
    (tabs.shadowRoot!.querySelector('#action-config-night') as HTMLElement).click();
    const dialog = editor.shadowRoot!.querySelector('va-card-confirm-dialog') as Updatable;
    await dialog.updateComplete;
    const native = dialog.shadowRoot!.querySelector('dialog') as HTMLDialogElement;
    expect(native.open).toBe(true);
    expect(dialog.shadowRoot!.querySelector('.title')!.textContent).toBe(
      'Delete alternate configuration?',
    );
    expect(dialog.shadowRoot!.querySelector('.message')!.textContent).toBe(
      '“night” and all its settings will be deleted.',
    );
    await answer(editor, 'cancel');
    expect(native.open).toBe(false);
    expect(changed).not.toHaveBeenCalled();
    expect(configTabs(editor).tabs.map((t) => t.label)).toEqual(['Default', 'music', 'night']);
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
    await answer(editor, 'confirm');
    expect(last().alternates!.map((c) => c.name)).toEqual(['music']);
    expect(configTabs(editor).selected).toBe('config-music');
    // Deleting the open one returns to the default; the last one removes the key.
    await tabs.updateComplete;
    action('music')!.click();
    await answer(editor, 'confirm');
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
    await answer(editor, 'confirm');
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

  describe('devices', () => {
    /** View Assist's getAllInstances() helper, answering with these device names. */
    function vaInstances(names: string[]) {
      const getAllInstances = vi.fn(async () => ({
        instances: names.map((name, index) => ({ config_entry_id: `entry_${index}`, name })),
      }));
      window.viewassist = { getAllInstances };
      return getAllInstances;
    }

    /** Open an alternate's Devices tab and wait for the device names to load. */
    async function openDevices(editor: ViewAssistCardEditor, name: string) {
      await openConfig(editor, name);
      await openPage(editor, 'devices');
      await new Promise((resolve) => setTimeout(resolve));
      await editor.updateComplete;
    }

    const devicesForm = (editor: ViewAssistCardEditor) =>
      editor.shadowRoot!.querySelector('ha-form.devices') as HTMLElement & {
        data: { devices: string[] };
        schema: { selector: { select: { options: { value: string; label: string }[] } } }[];
      };

    it('lists the View Assist device names from getAllInstances()', async () => {
      const helper = vaInstances(['Kitchen', 'Bedroom', 'Kitchen', '']);
      expect(await loadViewAssistDeviceNames(mockHass())).toEqual(['Bedroom', 'Kitchen']);
      expect(helper).toHaveBeenCalledOnce();
    });

    it('calls the websocket command itself without the helper (older View Assist)', async () => {
      const hass = mockHass();
      const callWS = vi.fn(async () => ({ instances: [{ config_entry_id: 'a', name: 'Lounge' }] }));
      hass.callWS = callWS as never;
      expect(await loadViewAssistDeviceNames(hass)).toEqual(['Lounge']);
      expect(callWS).toHaveBeenCalledWith({ type: 'view_assist/get_all_instances' });
    });

    it('gives no names when View Assist has none or fails', async () => {
      window.viewassist = { getAllInstances: async () => undefined };
      expect(await loadViewAssistDeviceNames(mockHass())).toEqual([]);
      window.viewassist = {
        getAllInstances: () => Promise.reject(new Error('down')),
      };
      expect(await loadViewAssistDeviceNames(mockHass())).toEqual([]);
      window.viewassist = undefined;
      const hass = mockHass();
      hass.callWS = (() => Promise.reject(new Error('unknown command'))) as never;
      expect(await loadViewAssistDeviceNames(hass)).toEqual([]);
    });

    it('has the name and a Devices row on alternates only', async () => {
      vaInstances(['Kitchen']);
      const { editor } = await createEditor({
        ...CONFIG,
        alternates: [...CONFIG.alternates!, { name: 'empty' }],
      });
      const row = () => editor.shadowRoot!.querySelector('#row-devices .nav-description');
      expect(editor.shadowRoot!.querySelector('#group-alternate')).toBeNull();
      expect(row()).toBeNull();
      await openConfig(editor, 'night');
      expect(editor.shadowRoot!.querySelector('#group-alternate .group-title')!.textContent).toBe(
        'Alternate configuration',
      );
      expect(row()!.textContent).toBe('Bedroom, Kitchen');
      // An alternate's own panel comes first, above Card settings.
      expect(
        [...editor.shadowRoot!.querySelectorAll('.group')].map((group) => group.id).slice(0, 2),
      ).toEqual(['group-alternate', 'group-card']);
      await openConfig(editor, 'empty');
      expect(row()!.textContent).toBe('No devices selected: not shown anywhere');
    });

    it('picks devices from the View Assist names, marking ones an earlier alternate uses', async () => {
      const config = {
        ...CONFIG,
        alternates: [CONFIG.alternates![0], { ...CONFIG.alternates![1], devices: ['Garage'] }],
      };
      const helper = vaInstances(['Kitchen', 'Bedroom']);
      const { editor, last } = await createEditor(config);
      await openDevices(editor, 'night');
      const form = devicesForm(editor);
      // In a panel like the rest of the editor.
      expect(editor.shadowRoot!.querySelector('#group-devices .group-title')!.textContent).toBe(
        'View Assist devices',
      );
      expect(form.closest('#group-devices')).not.toBeNull();
      expect(form.data).toEqual({ devices: ['Garage'] });
      expect(form.schema[0].selector.select.options).toEqual([
        { value: 'Bedroom', label: 'Bedroom' },
        { value: 'Kitchen', label: 'Kitchen (uses music)' },
        // Saved but no longer set up: still shown, so it can be unticked.
        { value: 'Garage', label: 'Garage (not set up)' },
      ]);
      form.dispatchEvent(
        new CustomEvent('value-changed', { detail: { value: { devices: ['Bedroom'] } } }),
      );
      expect(last().alternates![1]).toEqual({
        name: 'night',
        devices: ['Bedroom'],
        // It had no layout: saved as the grid it has been converted to (migrate.ts).
        layout: { type: 'grid', columns: 1, rows: 1 },
        widgets: [{ type: 'todo' }],
      });
      expect(last().alternates![0]).toEqual(CONFIG.alternates![0]);
      form.dispatchEvent(new CustomEvent('value-changed', { detail: { value: { devices: [] } } }));
      expect(last().alternates![1]).not.toHaveProperty('devices');
      // Loaded once per editor.
      await openDevices(editor, 'music');
      expect(helper).toHaveBeenCalledOnce();
    });

    it('says when no View Assist devices are set up', async () => {
      vaInstances([]);
      const { editor } = await createEditor({ ...CONFIG, alternates: [{ name: 'a' }] });
      await openDevices(editor, 'a');
      expect(devicesForm(editor)).toBeNull();
      expect(editor.shadowRoot!.querySelector('ha-alert')!.textContent).toContain(
        'No View Assist devices',
      );
    });
  });

  it('clears the preview selection when closed', async () => {
    const { editor } = await createEditor(CONFIG);
    await openConfig(editor, 'night');
    editor.remove();
    expect(getPreviewConfigName()).toBeUndefined();
  });
});
