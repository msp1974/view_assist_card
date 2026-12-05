import { afterEach, describe, expect, it, vi } from 'vitest';
import '../src/view-assist-card';
import type { ViewAssistCardEditor } from '../src/editor/view-assist-card-editor';
import type { ViewAssistCardConfig } from '../src/types/config';
import { clearDashboardCache } from '../src/utils/lovelace';
import { mockHass } from './helpers';

async function createEditor(config: Partial<ViewAssistCardConfig>) {
  const editor = document.createElement('view-assist-card-editor') as ViewAssistCardEditor;
  editor.hass = mockHass();
  editor.setConfig({ type: 'custom:view-assist-card', ...config });
  const changed = vi.fn();
  editor.addEventListener('config-changed', (ev) =>
    changed((ev as CustomEvent<{ config: ViewAssistCardConfig }>).detail.config),
  );
  document.body.appendChild(editor);
  await editor.updateComplete;
  return { editor, changed };
}

/** HA elements aren't defined in tests; simulate ha-form by dispatching its event. */
function formChange(form: Element, value: unknown) {
  form.dispatchEvent(new CustomEvent('value-changed', { detail: { value }, bubbles: true }));
}

const shadow = (el: Element, selector: string) => el.shadowRoot!.querySelector(selector)!;

type Updatable = HTMLElement & { updateComplete: Promise<boolean> };

async function selectTab(editor: ViewAssistCardEditor, id: 'card' | 'header' | 'layout') {
  const tabs = shadow(editor, 'va-card-editor-tabs:not(.configs)') as Updatable;
  await tabs.updateComplete;
  (shadow(tabs, `#tab-${id}`) as HTMLElement).click();
  await editor.updateComplete;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('card editor', () => {
  it('adds a widget and opens its options', async () => {
    const { editor, changed } = await createEditor({});
    const list = shadow(editor, 'va-card-widget-list');
    await (list as ViewAssistCardEditor).updateComplete;

    formChange(shadow(list, 'ha-form'), { type: 'clock' });
    expect(changed).toHaveBeenLastCalledWith(
      expect.objectContaining({ widgets: [{ type: 'clock' }] }),
    );

    await editor.updateComplete;
    expect(shadow(editor, 'va-card-widget-editor')).toBeTruthy();
  });

  it('writes widget options without defaults', async () => {
    const { editor, changed } = await createEditor({ widgets: [{ type: 'clock' }] });
    const list = shadow(editor, 'va-card-widget-list');
    list.dispatchEvent(new CustomEvent('edit-widget', { detail: { index: 0 } }));
    await editor.updateComplete;

    const widgetEditor = shadow(editor, 'va-card-widget-editor') as ViewAssistCardEditor;
    await widgetEditor.updateComplete;
    formChange(shadow(widgetEditor, 'ha-form'), {
      type: 'clock',
      show_seconds: true,
      show_date: true, // default
      language: '',
    });

    expect(changed).toHaveBeenLastCalledWith(
      expect.objectContaining({ widgets: [{ type: 'clock', show_seconds: true }] }),
    );
  });

  it('drops widget options that no longer apply', async () => {
    const { editor, changed } = await createEditor({
      widgets: [{ type: 'weather', show_hourly: true, hours: 8 }],
    });
    shadow(editor, 'va-card-widget-list').dispatchEvent(
      new CustomEvent('edit-widget', { detail: { index: 0 } }),
    );
    await editor.updateComplete;
    const widgetEditor = shadow(editor, 'va-card-widget-editor') as ViewAssistCardEditor;
    await widgetEditor.updateComplete;
    formChange(shadow(widgetEditor, 'ha-form'), {
      type: 'weather',
      layout: 'panel',
      show_hourly: true,
      hours: 8,
      show_background: true,
      transparency: 20,
    });
    expect(changed).toHaveBeenLastCalledWith(
      expect.objectContaining({
        widgets: [{ type: 'weather', layout: 'panel', show_background: true, transparency: 20 }],
      }),
    );
  });

  it('reorders and removes widgets', async () => {
    const widgets = [
      { type: 'clock', date_format: 'short' as const },
      { type: 'clock', date_format: 'long' as const },
    ];
    const { editor, changed } = await createEditor({ widgets });
    const list = shadow(editor, 'va-card-widget-list') as ViewAssistCardEditor;
    await list.updateComplete;

    const itemList = shadow(list, 'va-card-item-list') as ViewAssistCardEditor;
    await itemList.updateComplete;
    const buttons = itemList.shadowRoot!.querySelectorAll('ha-icon-button');
    (buttons[1] as HTMLElement).click(); // move first widget down
    expect(changed).toHaveBeenLastCalledWith(
      expect.objectContaining({ widgets: [widgets[1], widgets[0]] }),
    );

    (buttons[3] as HTMLElement).click(); // remove first widget
    expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ widgets: [widgets[1]] }));
  });

  it('resets layout options when the layout type changes', async () => {
    const { editor, changed } = await createEditor({ layout: { type: 'stack', gap: 20 } });
    formChange(shadow(editor, 'ha-form'), { type: 'stack', gap: 20, direction: 'horizontal' });
    expect(changed).toHaveBeenLastCalledWith(
      expect.objectContaining({ layout: { type: 'stack', gap: 20, direction: 'horizontal' } }),
    );
  });
});

describe('layout editor data', () => {
  it("loads a layout's editor data and re-renders the form with it", async () => {
    clearDashboardCache();
    const hass = mockHass();
    const callWS = vi.fn(async () => ({ views: [{ path: 'home', title: 'Home' }] }));
    Object.assign(hass, {
      callWS,
      panelUrl: 'view-assist',
      connection: { subscribeEvents: vi.fn(async () => () => undefined) },
    });
    const editor = document.createElement('view-assist-card-editor') as ViewAssistCardEditor;
    editor.hass = hass;
    editor.setConfig({ type: 'custom:view-assist-card', layout: { type: 'view' } });
    document.body.appendChild(editor);
    await editor.updateComplete;
    expect(callWS).toHaveBeenCalledOnce();

    const viewOptions = () =>
      (
        shadow(editor, 'ha-form') as HTMLElement & {
          schema: { name: string; selector?: { select?: { options: { value: string }[] } } }[];
        }
      ).schema.find((field) => field.name === 'view')!.selector!.select!.options;
    await vi.waitFor(() => expect(viewOptions()).toEqual([{ value: 'home', label: 'Home' }]));
    clearDashboardCache();
  });
});

describe('header editor', () => {
  async function headerEditor(config: Partial<ViewAssistCardConfig>) {
    const result = await createEditor(config);
    await selectTab(result.editor, 'header');
    const header = shadow(result.editor, 'va-card-header-editor') as ViewAssistCardEditor;
    await header.updateComplete;
    return { ...result, header };
  }

  const elementEditor = async (editor: ViewAssistCardEditor) => {
    await editor.updateComplete;
    const sub = shadow(editor, 'va-card-header-element-editor') as ViewAssistCardEditor;
    await sub.updateComplete;
    return sub;
  };

  it('turns the header on with weather and timers', async () => {
    const { header, changed } = await headerEditor({});
    expect(header.shadowRoot!.querySelector('va-card-item-list')).toBeNull();
    formChange(shadow(header, 'ha-form'), { show: true });
    expect(changed.mock.lastCall![0].header).toEqual({
      elements: [{ type: 'weather' }, { type: 'timers' }],
    });
  });

  it('lists the elements with their type and position', async () => {
    const { header } = await headerEditor({
      header: {
        elements: [
          { type: 'clock', show_seconds: true },
          { type: 'weather', entity: 'weather.home', position: 'right' },
          { type: 'status_icon', icon: 'mdi:bell', attribute: 'mode', state: 'night' },
        ],
      },
    });
    const list = shadow(header, 'va-card-item-list') as HTMLElement & {
      items: { name: string; description: string; icon?: string }[];
    };
    expect(list.items).toEqual([
      expect.objectContaining({ name: 'Clock', description: 'Show seconds · Middle' }),
      expect.objectContaining({ name: 'Weather', description: 'weather.home · Right' }),
      expect.objectContaining({
        name: 'Status icon',
        description: 'mode = night · Right',
        icon: 'mdi:bell',
      }),
    ]);
  });

  it('adds an element from the dropdown and opens it', async () => {
    const { editor, header, changed } = await headerEditor({
      header: { elements: [{ type: 'weather' }] },
    });
    const add = shadow(header, 'ha-form.add') as HTMLElement & {
      schema: { selector: { select: { options: { value: string }[] } } }[];
    };
    expect(add.schema[0].selector.select.options.map((o) => o.value)).toEqual([
      'weather',
      'clock',
      'timers',
      'status_icon',
      'view_assist_icons',
    ]);
    formChange(add, { type: 'clock' });
    expect(changed.mock.lastCall![0].header).toEqual({
      elements: [{ type: 'weather' }, { type: 'clock' }],
    });
    expect(await elementEditor(editor)).toBeTruthy();
  });

  it('reorders and removes elements', async () => {
    const { header, changed } = await headerEditor({
      header: { elements: [{ type: 'weather' }, { type: 'clock' }] },
    });
    const list = shadow(header, 'va-card-item-list');
    list.dispatchEvent(new CustomEvent('item-moved', { detail: { from: 1, to: 0 } }));
    expect(changed.mock.lastCall![0].header.elements).toEqual([
      { type: 'clock' },
      { type: 'weather' },
    ]);
    list.dispatchEvent(new CustomEvent('item-removed', { detail: { index: 0 } }));
    expect(changed.mock.lastCall![0].header.elements).toEqual([{ type: 'clock' }]);
  });

  it('edits an element with its own options, position and tap action, without defaults', async () => {
    const { editor, header, changed } = await headerEditor({
      header: { elements: [{ type: 'clock' }] },
    });
    shadow(header, 'va-card-item-list').dispatchEvent(
      new CustomEvent('item-edit', { detail: { index: 0 } }),
    );
    const sub = await elementEditor(editor);
    const form = shadow(sub, 'ha-form') as HTMLElement & { schema: { name: string }[] };
    // No time format: 12/24 hour follows the device and HA.
    expect(JSON.stringify(form.schema)).not.toContain('"time_format"');
    expect(form.schema.map((f) => f.name).slice(-2)).toEqual(['position', 'tap_action']);
    formChange(form, {
      type: 'clock',
      position: 'center', // default
      time_format: '24', // an old option: dropped
      show_seconds: true,
      tap_action: { action: 'navigate', navigation_path: '/view-assist/clock' },
    });
    expect(changed.mock.lastCall![0].header.elements).toEqual([
      {
        type: 'clock',
        show_seconds: true,
        tap_action: { action: 'navigate', navigation_path: '/view-assist/clock' },
      },
    ]);
  });

  it('gives View Assist status icons no tap action (each icon has its own)', async () => {
    const { editor, header } = await headerEditor({
      header: { elements: [{ type: 'view_assist_icons' }] },
    });
    shadow(header, 'va-card-item-list').dispatchEvent(
      new CustomEvent('item-edit', { detail: { index: 0 } }),
    );
    const form = shadow(await elementEditor(editor), 'ha-form') as HTMLElement & {
      schema: { name: string }[];
    };
    expect(form.schema.map((f) => f.name)).toEqual(['show_menu', 'position']);
  });

  it('edits a status icon', async () => {
    const { editor, header, changed } = await headerEditor({
      header: { elements: [{ type: 'weather' }] },
    });
    formChange(shadow(header, 'ha-form.add'), { type: 'status_icon' });
    expect(changed.mock.lastCall![0].header.elements[1]).toEqual({
      type: 'status_icon',
      icon: 'mdi:microphone-off',
      attribute: 'muted',
    });
    formChange(shadow(await elementEditor(editor), 'ha-form'), {
      type: 'status_icon',
      icon: 'mdi:minus-circle',
      attribute: 'do_not_disturb',
      position: 'right', // default
      tap_action: { action: 'none' }, // default
      state: '',
    });
    expect(changed.mock.lastCall![0].header.elements[1]).toEqual({
      type: 'status_icon',
      icon: 'mdi:minus-circle',
      attribute: 'do_not_disturb',
    });
  });

  it('hiding keeps the elements, or removes an empty header', async () => {
    let { header, changed } = await headerEditor({
      header: { elements: [{ type: 'timers', count: 1 }] },
    });
    formChange(shadow(header, 'ha-form'), { show: false });
    expect(changed.mock.lastCall![0].header).toEqual({
      elements: [{ type: 'timers', count: 1 }],
      show: false,
    });

    document.body.innerHTML = '';
    ({ header, changed } = await headerEditor({ header: { elements: [] } }));
    formChange(shadow(header, 'ha-form'), { show: false });
    expect(changed.mock.lastCall![0]).not.toHaveProperty('header');
  });

  it('sets the header size and overlay side by side, leaving defaults out', async () => {
    const { header, changed } = await headerEditor({ header: { elements: [{ type: 'clock' }] } });
    const cells = [...header.shadowRoot!.querySelectorAll('.options > ha-form')] as (HTMLElement & {
      schema: { name: string }[];
    })[];
    expect(cells.map((c) => c.schema[0].name)).toEqual(['height', 'overlay']);
    formChange(cells[0], { height: 'large' });
    expect(changed.mock.lastCall![0].header).toEqual({
      elements: [{ type: 'clock' }],
      height: 'large',
    });
    await header.updateComplete;
    formChange(cells[1], { overlay: true });
    expect(changed.mock.lastCall![0].header).toMatchObject({ overlay: true });
    formChange(cells[0], { height: 'default' });
    formChange(cells[1], { overlay: false });
    expect(changed.mock.lastCall![0].header).not.toHaveProperty('overlay');
  });

  it('turning back on keeps the elements', async () => {
    const { header, changed } = await headerEditor({
      header: { show: false, elements: [{ type: 'clock' }] },
    });
    formChange(shadow(header, 'ha-form'), { show: true });
    expect(changed.mock.lastCall![0].header).toEqual({ elements: [{ type: 'clock' }] });
  });

  it('opens an old header in the new form', async () => {
    const { header } = await headerEditor({ header: { clock: { show: true } } } as never);
    const list = shadow(header, 'va-card-item-list') as HTMLElement & {
      items: { name: string }[];
    };
    expect(list.items.map((i) => i.name)).toEqual([
      'Weather',
      'Clock',
      'Timers, alarms & reminders',
    ]);
  });
});

describe('editor tabs', () => {
  it('shows the card version at the bottom, in sub-editors too', async () => {
    const { editor } = await createEditor({ widgets: [{ type: 'clock' }] });
    const version = () => editor.shadowRoot!.lastElementChild as HTMLElement;
    expect(version().className).toBe('version');
    expect(version().textContent!.trim()).toBe('View Assist Card test');
    shadow(editor, 'va-card-widget-list').dispatchEvent(
      new CustomEvent('edit-widget', { detail: { index: 0 } }),
    );
    await editor.updateComplete;
    expect(shadow(editor, 'va-card-widget-editor')).toBeTruthy();
    expect(version().textContent!.trim()).toBe('View Assist Card test');
  });

  const tabIds = (editor: ViewAssistCardEditor) => ({
    header: !!editor.shadowRoot!.querySelector('va-card-header-editor'),
    layout: !!editor.shadowRoot!.querySelector('va-card-widget-list'),
  });

  it('opens on the layout tab with layout options and widgets', async () => {
    const { editor } = await createEditor({});
    expect(tabIds(editor)).toEqual({ header: false, layout: true });
    expect(editor.shadowRoot!.querySelector('[role=tabpanel] > ha-form')).not.toBeNull();
  });

  it('has the Card, Header and Layout tabs, in that order', async () => {
    const { editor } = await createEditor({});
    const tabs = shadow(editor, 'va-card-editor-tabs:not(.configs)') as Updatable & {
      tabs: { id: string; label: string }[];
    };
    await tabs.updateComplete;
    expect(tabs.tabs.map((tab) => [tab.id, tab.label])).toEqual([
      ['card', 'Card'],
      ['header', 'Header'],
      ['layout', 'Layout'],
    ]);
  });

  it('shows the background and night mode options on the Card tab', async () => {
    const { editor } = await createEditor({});
    await selectTab(editor, 'card');
    const panel = shadow(editor, '[role=tabpanel]');
    expect([...panel.children].map((el) => el.localName)).toEqual([
      'va-card-background-editor',
      'va-card-night-mode-editor',
    ]);
  });

  it('switches to the header tab', async () => {
    const { editor } = await createEditor({});
    await selectTab(editor, 'header');
    expect(tabIds(editor)).toEqual({ header: true, layout: false });
    const tabs = shadow(editor, 'va-card-editor-tabs:not(.configs)') as Updatable;
    await tabs.updateComplete;
    expect(shadow(tabs, '#tab-header').getAttribute('aria-selected')).toBe('true');
    expect(shadow(tabs, '#tab-layout').getAttribute('aria-selected')).toBe('false');
  });

  it('supports arrow key navigation', async () => {
    const { editor } = await createEditor({});
    const tabs = shadow(editor, 'va-card-editor-tabs:not(.configs)') as Updatable;
    await tabs.updateComplete;
    shadow(tabs, '[role=tablist]').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    );
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector('va-card-background-editor')).not.toBeNull();
  });

  it('returns to the same tab after closing a sub-editor', async () => {
    const { editor } = await createEditor({
      header: { elements: [{ type: 'status_icon', icon: 'mdi:x', attribute: 'muted' }] },
    });
    await selectTab(editor, 'header');
    shadow(editor, 'va-card-header-editor').dispatchEvent(
      new CustomEvent('edit-header-element', { detail: { index: 0 } }),
    );
    await editor.updateComplete;
    const sub = shadow(editor, 'va-card-header-element-editor');
    expect(sub).toBeTruthy();
    expect(editor.shadowRoot!.querySelector('va-card-editor-tabs:not(.configs)')).toBeNull();

    sub.dispatchEvent(new CustomEvent('go-back'));
    await editor.updateComplete;
    expect(tabIds(editor).header).toBe(true);
  });
});

describe('background editor', () => {
  async function backgroundForm(config: Partial<ViewAssistCardConfig>) {
    const result = await createEditor(config);
    await selectTab(result.editor, 'card');
    const bg = shadow(result.editor, 'va-card-background-editor') as Updatable;
    await bg.updateComplete;
    return { ...result, form: shadow(bg, 'ha-form') };
  }

  it('omits background when everything is default', async () => {
    const { form, changed } = await backgroundForm({ background: { dim: 50 } });
    formChange(form, { source: 'view_assist', fit: 'cover', dim: 20 });
    expect(changed.mock.lastCall![0]).not.toHaveProperty('background');
  });

  it('writes a custom image', async () => {
    const { form, changed } = await backgroundForm({});
    formChange(form, { source: 'image', image: '/local/a.jpg', fit: 'cover', dim: 20 });
    expect(changed.mock.lastCall![0].background).toEqual({
      source: 'image',
      image: '/local/a.jpg',
    });
  });

  it('drops options that do not apply to the source', async () => {
    const { form, changed } = await backgroundForm({});
    formChange(form, { source: 'none', image: '/local/a.jpg', fit: 'contain', dim: 50 });
    expect(changed.mock.lastCall![0].background).toEqual({ source: 'none' });
  });

  it('shows the image field only for a custom image', async () => {
    const { form } = await backgroundForm({ background: '/local/a.jpg' });
    const names = (form as unknown as { schema: { name: string }[] }).schema.map((s) => s.name);
    expect(names).toContain('image');
    expect((form as unknown as { data: { image: string } }).data.image).toBe('/local/a.jpg');
  });
});

describe('legacy config', () => {
  it('drops the old card-level entity keys on the next edit, not on open', async () => {
    const { editor, changed } = await createEditor({
      entity: 'light.light',
      show_state: true,
      tap_action: { action: 'more-info' },
      widgets: [{ type: 'clock' }],
    } as Partial<ViewAssistCardConfig>);
    expect(changed).not.toHaveBeenCalled();

    formChange(shadow(editor, 'ha-form'), { type: 'stack', gap: 12 });
    const config = changed.mock.lastCall![0];
    expect(config).not.toHaveProperty('entity');
    expect(config).not.toHaveProperty('show_state');
    expect(config).not.toHaveProperty('tap_action');
    expect(config.widgets).toEqual([{ type: 'clock' }]);
  });
});
