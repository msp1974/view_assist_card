import { afterEach, describe, expect, it, vi } from 'vitest';
import '../src/view-assist-card';
import type { ViewAssistCardEditor } from '../src/editor/view-assist-card-editor';
import type { ViewAssistCardConfig } from '../src/types/config';
import { clearDashboardCache } from '../src/utils/lovelace';
import { formatClockDate } from '../src/widgets/clock';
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

type PageId = 'header' | 'background' | 'night_mode' | 'layout';

/** Open a page from the main page: its row, or for the layout, the selected layout's tile. */
async function openPage(editor: ViewAssistCardEditor, id: PageId) {
  if (id === 'layout') {
    const picker = shadow(editor, 'va-card-layout-picker') as Updatable;
    await picker.updateComplete;
    (shadow(picker, '.tile.active .body') as HTMLElement).click();
  } else {
    (shadow(editor, `#row-${id}`) as HTMLElement).click();
  }
  await editor.updateComplete;
}

/** Pick a type from an "Add ..." pill's list. */
function pickToAdd(host: Element, value: string) {
  shadow(host, 'va-card-add-picker').dispatchEvent(
    new CustomEvent('add-picked', { detail: { value } }),
  );
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('card editor', () => {
  it('adds a widget and opens its options', async () => {
    const { editor, changed } = await createEditor({});
    const list = shadow(editor, 'va-card-widget-list');
    await (list as ViewAssistCardEditor).updateComplete;

    pickToAdd(list, 'clock');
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
    formChange(shadow(widgetEditor, '.group[data-section] ha-form'), {
      type: 'clock',
      show_seconds: true,
      show_date: true, // default
      language: '',
    });

    expect(changed).toHaveBeenLastCalledWith(
      expect.objectContaining({ widgets: [{ type: 'clock', show_seconds: true }] }),
    );
  });

  it.each([
    ['clock', ['Layout and Positioning', 'Style', 'Settings']],
    ['weather', ['Layout and Positioning', 'Style', 'Settings']],
    ['timers', ['Layout and Positioning', 'Style', 'Settings']],
    ['todo', ['Layout and Positioning', 'Style', 'Settings']],
  ])('shows the %s options in the Layout, Style and Settings panels', async (type, titles) => {
    const { editor } = await createEditor({ widgets: [{ type }] });
    shadow(editor, 'va-card-widget-list').dispatchEvent(
      new CustomEvent('edit-widget', { detail: { index: 0 } }),
    );
    await editor.updateComplete;
    const widgetEditor = shadow(editor, 'va-card-widget-editor') as ViewAssistCardEditor;
    await widgetEditor.updateComplete;
    // The Layout panel first (its own options, then where it sits in the grid).
    expect(
      [...widgetEditor.shadowRoot!.querySelectorAll('.group .group-title')].map((t) =>
        t.textContent!.trim(),
      ),
    ).toEqual(titles);
    expect(
      widgetEditor.shadowRoot!.querySelector('#group-layout va-card-placement-grid'),
    ).not.toBeNull();
    expect(
      widgetEditor.shadowRoot!.querySelector('#group-layout va-card-icon-radio[data-name=align]'),
    ).not.toBeNull();
    // Every panel's form edits the same widget.
    for (const form of widgetEditor.shadowRoot!.querySelectorAll('.group[data-section] ha-form')) {
      expect((form as unknown as { data: { type: string } }).data.type).toBe(type);
    }
  });

  it('shows the clock choices as icon tiles, writing back their own values', async () => {
    const { editor, changed } = await createEditor({ widgets: [{ type: 'clock' }] });
    shadow(editor, 'va-card-widget-list').dispatchEvent(
      new CustomEvent('edit-widget', { detail: { index: 0 } }),
    );
    await editor.updateComplete;
    const widgetEditor = shadow(editor, 'va-card-widget-editor') as ViewAssistCardEditor;
    await widgetEditor.updateComplete;
    type Tiles = Updatable & { label: string; value: string; options: { label: string }[] };
    const tiles = (name: string) =>
      widgetEditor.shadowRoot!.querySelector(
        `[data-section=settings] va-card-icon-radio[data-name=${name}]`,
      ) as Tiles;
    // Show seconds and show date are switches, each on its own line: a one-column grid, so
    // they sit close together.
    const switches = shadow(widgetEditor, '[data-section=settings] ha-form') as unknown as {
      schema: { name: string; type?: string; column_min_width?: string; schema?: unknown }[];
    };
    expect(switches.schema).toEqual([
      {
        name: '',
        type: 'grid',
        column_min_width: '100%',
        schema: [
          { name: 'show_seconds', selector: { boolean: {} } },
          { name: 'show_date', selector: { boolean: {} } },
        ],
      },
    ]);
    expect(
      [tiles('date_format')].map((t) => [t.label, t.value, t.options.map((o) => o.label)]),
    ).toEqual([
      [
        'Date format',
        'full',
        // Today in each format (the mock: English, UTC).
        (['short', 'medium', 'long', 'full'] as const).map((format) =>
          formatClockDate(new Date(), format, 'en', 'UTC'),
        ),
      ],
    ]);
    // 12/24 hour and the time style; unset shows the usual style for the editor's cycle (selected,
    // not saved).
    expect(tiles('time_format').value).toBe('auto');
    expect(tiles('time_style').value).toBe('h:mm');
    // No language option; the horizontal alignment is in Layout and Positioning, after the
    // grid placement, not in Style.
    expect(widgetEditor.shadowRoot!.textContent).not.toContain('Language');
    expect(
      widgetEditor.shadowRoot!.querySelector('[data-section=style] [data-name=align]'),
    ).toBeNull();
    expect(widgetEditor.shadowRoot!.querySelector('[data-section=layout]')).toBeNull();
    const align = widgetEditor.shadowRoot!.querySelector(
      '#group-layout va-card-icon-radio.fields[data-name=align]',
    ) as Tiles;
    expect(align.label).toBe('Horizontal alignment');
    // After the grid's own (vertical) alignment.
    const tiles_ = [
      ...widgetEditor.shadowRoot!.querySelectorAll('#group-layout va-card-icon-radio'),
    ];
    expect(tiles_.indexOf(align)).toBe(tiles_.length - 1);
    expect(tiles_.length).toBe(2);
    expect([align.value, align.options.map((o) => o.label)]).toEqual([
      'center',
      ['Left', 'Center', 'Right'],
    ]);
    align.dispatchEvent(new CustomEvent('icon-radio-changed', { detail: { value: 'left' } }));
    expect(changed.mock.lastCall![0].widgets).toEqual([{ type: 'clock', align: 'left' }]);
    formChange(switches as unknown as Element, { type: 'clock', show_seconds: true });
    expect(changed.mock.lastCall![0].widgets).toEqual([{ type: 'clock', show_seconds: true }]);
    tiles('date_format').dispatchEvent(
      new CustomEvent('icon-radio-changed', { detail: { value: 'short' } }),
    );
    expect(changed.mock.lastCall![0].widgets).toEqual([{ type: 'clock', date_format: 'short' }]);
  });

  it("saves a choose selector's chosen value only, showing the way matching it", async () => {
    const { editor, changed } = await createEditor({
      widgets: [{ type: 'alert', icon: '{va:alert.icon}' }],
    });
    editor.hass = { ...mockHass(), config: { time_zone: 'UTC', version: '2026.2.1' } } as never;
    await editor.updateComplete;
    shadow(editor, 'va-card-widget-list').dispatchEvent(
      new CustomEvent('edit-widget', { detail: { index: 0 } }),
    );
    await editor.updateComplete;
    const widgetEditor = shadow(editor, 'va-card-widget-editor') as Updatable;
    await widgetEditor.updateComplete;
    type Form = HTMLElement & {
      schema: { name: string }[];
      data: Record<string, unknown>;
      localizeValue: (key: string) => string;
    };
    const iconForm = () =>
      [...widgetEditor.shadowRoot!.querySelectorAll('[data-section=settings] ha-form')].find(
        (form) => (form as Form).schema.some((field) => field.name === 'icon'),
      ) as Form;
    const refresh = async () => {
      await editor.updateComplete;
      await widgetEditor.updateComplete;
    };

    // Opened with a placeholder icon: the placeholder way, the icon colour just below.
    expect(iconForm().schema.map((field) => field.name)).toEqual([
      'icon',
      'icon_color',
      'show_divider',
      'header',
      'header_color',
      'lines',
      'lines_color',
    ]);
    expect(iconForm().data.icon).toEqual({
      active_choice: 'placeholder',
      placeholder: '{va:alert.icon}',
    });
    expect(iconForm().localizeValue('selector.icon.choices.builtin')).toBe('Built in');
    expect(iconForm().localizeValue('selector.icon.choices.placeholder')).toBe('Placeholder');

    // Built in, as HA's selector sends it: no value for that way yet, so the icon is cleared.
    formChange(iconForm(), {
      type: 'alert',
      icon: { active_choice: 'builtin', placeholder: '{va:alert.icon}' },
    });
    expect(changed.mock.lastCall![0].widgets).toEqual([{ type: 'alert' }]);
    await refresh();
    expect(iconForm().data.icon).toEqual({ active_choice: 'builtin' });

    // An icon picked: saved as plain text.
    formChange(iconForm(), {
      type: 'alert',
      icon: { active_choice: 'builtin', builtin: 'mdi:fire' },
    });
    expect(changed.mock.lastCall![0].widgets).toEqual([{ type: 'alert', icon: 'mdi:fire' }]);
    await refresh();

    // Placeholder again: the way is kept while an unfinished placeholder is typed.
    formChange(iconForm(), {
      type: 'alert',
      icon: { active_choice: 'placeholder', builtin: 'mdi:fire' },
    });
    expect(changed.mock.lastCall![0].widgets).toEqual([{ type: 'alert' }]);
    await refresh();
    formChange(iconForm(), {
      type: 'alert',
      icon: { active_choice: 'placeholder', placeholder: '{var:i' },
    });
    expect(changed.mock.lastCall![0].widgets).toEqual([{ type: 'alert', icon: '{var:i' }]);
    await refresh();
    expect(iconForm().data.icon).toEqual({ active_choice: 'placeholder', placeholder: '{var:i' });
  });

  it('adds an HTML widget with the example HTML in its html key, kept on save', async () => {
    const example =
      '<div><span><ha-icon icon="mdi:star"/></span> Make something marvelous here!</div>';
    const { editor, changed } = await createEditor({});
    const list = shadow(editor, 'va-card-widget-list');
    await (list as ViewAssistCardEditor).updateComplete;
    pickToAdd(list, 'html');
    expect(changed.mock.lastCall![0].widgets).toEqual([{ type: 'html', html: example }]);
    await editor.updateComplete;

    // Its options open with the example in the code box; another change keeps it.
    const widgetEditor = shadow(editor, 'va-card-widget-editor') as Updatable;
    await widgetEditor.updateComplete;
    type Form = HTMLElement & { schema: { name: string }[]; data: Record<string, unknown> };
    const form = (name: string) =>
      [...widgetEditor.shadowRoot!.querySelectorAll('ha-form')].find((f) =>
        (f as Form).schema.some((field) => field.name === name),
      ) as Form;
    expect(form('html').data.html).toBe(example);
    formChange(form('show_background'), { ...form('show_background').data, show_background: true });
    expect(changed.mock.lastCall![0].widgets).toEqual([
      { type: 'html', html: example, show_background: true },
    ]);
  });

  it('never hands a field its previous value after an edit (the code editor would undo it)', async () => {
    const { editor, changed } = await createEditor({
      widgets: [
        { type: 'html', html: '<p>a</p>' },
        { type: 'alert', icon: '{var:i}' },
      ],
    });
    // HA with the choose selector (for the alert's icon).
    editor.hass = { ...mockHass(), config: { time_zone: 'UTC', version: '2026.2.0' } } as never;
    // As HA does, the saved config comes back through setConfig.
    editor.addEventListener('config-changed', (ev) =>
      editor.setConfig((ev as CustomEvent<{ config: ViewAssistCardConfig }>).detail.config),
    );
    type Form = HTMLElement & { schema: { name: string }[]; data: Record<string, unknown> };
    const open = async (index: number) => {
      const back = editor.shadowRoot!.querySelector('va-card-widget-editor') as Updatable | null;
      if (back) {
        back.dispatchEvent(new CustomEvent('go-back', { bubbles: true, composed: true }));
        await editor.updateComplete;
      }
      shadow(editor, 'va-card-widget-list').dispatchEvent(
        new CustomEvent('edit-widget', { detail: { index } }),
      );
      await editor.updateComplete;
      const widgetEditor = shadow(editor, 'va-card-widget-editor') as Updatable;
      await widgetEditor.updateComplete;
      return widgetEditor;
    };
    const formFor = (widgetEditor: Element, name: string) =>
      [...widgetEditor.shadowRoot!.querySelectorAll('ha-form')].find((form) =>
        (form as Form).schema.some((field) => field.name === name),
      ) as Form;
    /** Every `data` the form is given from now on (as HA's ha-form would receive it). */
    const record = (form: Form) => {
      const seen: Record<string, unknown>[] = [];
      let stored = form.data;
      Object.defineProperty(form, 'data', {
        configurable: true,
        get: () => stored,
        set: (value: Record<string, unknown>) => {
          seen.push(value);
          stored = value;
        },
      });
      return seen;
    };
    const settle = async (widgetEditor: Updatable) => {
      for (let i = 0; i < 3; i++) {
        await editor.updateComplete;
        await widgetEditor.updateComplete;
      }
    };

    // Typing in the HTML code box.
    let widgetEditor = await open(0);
    const htmlForm = formFor(widgetEditor, 'html');
    const htmlSeen = record(htmlForm);
    formChange(htmlForm, { ...htmlForm.data, html: '<p>ab</p>' });
    await settle(widgetEditor);
    expect(changed.mock.lastCall![0].widgets[0]).toEqual({ type: 'html', html: '<p>ab</p>' });
    expect(htmlSeen.length).toBeGreaterThan(0);
    expect(htmlSeen.map((data) => data.html)).not.toContain('<p>a</p>');

    // Switching the alert icon's way (HA's choose selector) is the same.
    widgetEditor = await open(1);
    const iconForm = formFor(widgetEditor, 'icon');
    const iconSeen = record(iconForm);
    formChange(iconForm, {
      ...iconForm.data,
      icon: { active_choice: 'builtin', placeholder: '{var:i}' },
    });
    await settle(widgetEditor);
    expect(changed.mock.lastCall![0].widgets[1]).toEqual({ type: 'alert' });
    expect(iconSeen.length).toBeGreaterThan(0);
    expect(iconSeen.map((data) => data.icon)).not.toContainEqual({
      active_choice: 'placeholder',
      placeholder: '{var:i}',
    });
    expect(iconSeen.at(-1)!.icon).toEqual({ active_choice: 'builtin' });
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
    formChange(shadow(widgetEditor, '.group[data-section] ha-form'), {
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

    // Remove asks first; Cancel keeps it.
    const dialog = shadow(list, 'va-card-confirm-dialog') as Updatable;
    const answer = async (button: 'confirm' | 'cancel') => {
      await dialog.updateComplete;
      (shadow(dialog, `.${button}`) as HTMLElement).click();
      await new Promise((resolve) => setTimeout(resolve));
    };
    changed.mockClear();
    (buttons[2] as HTMLElement).click(); // remove first widget
    await dialog.updateComplete;
    expect((shadow(dialog, 'dialog') as HTMLDialogElement).open).toBe(true);
    expect(shadow(dialog, '.title').textContent).toBe('Remove Clock?');
    await answer('cancel');
    expect(changed).not.toHaveBeenCalled();
    (buttons[2] as HTMLElement).click();
    await answer('confirm');
    // The list shows the moved order by now: the first is widgets[1], so widgets[0] remains.
    expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ widgets: [widgets[0]] }));
  });

  it("edits the layout's options on its page", async () => {
    const { editor, changed } = await createEditor({ layout: { type: 'grid', gap: 20 } });
    await openPage(editor, 'layout');
    formChange(shadow(editor, '#page-layout ha-form'), { gap: 20, columns: 3 });
    expect(changed).toHaveBeenLastCalledWith(
      expect.objectContaining({ layout: { type: 'grid', gap: 20, columns: 3 } }),
    );
  });

  it("resets layout options when another layout is chosen, and opens the new one's page", async () => {
    const { editor, changed } = await createEditor({ layout: { type: 'grid', gap: 20 } });
    const picker = shadow(editor, 'va-card-layout-picker') as Updatable;
    await picker.updateComplete;
    // The radio only chooses.
    (shadow(picker, '.tile[data-type=view] .radio') as HTMLElement).click();
    expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ layout: { type: 'view' } }));
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector('#page-layout')).toBeNull();
    // The rest of the tile also opens its options.
    await picker.updateComplete;
    (shadow(picker, '.tile[data-type=grid] .body') as HTMLElement).click();
    expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ layout: { type: 'grid' } }));
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector('#page-layout')).not.toBeNull();
    expect(shadow(editor, '.page-title').textContent).toBe('Grid');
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
    await openPage(editor, 'layout');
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
    await openPage(result.editor, 'header');
    const header = shadow(result.editor, 'va-card-header-editor') as ViewAssistCardEditor;
    await header.updateComplete;
    return { ...result, header };
  }

  const edit = (header: Element, index: number) =>
    shadow(header, 'va-card-item-list').dispatchEvent(
      new CustomEvent('item-edit', { detail: { index } }),
    );

  const elementEditor = async (editor: ViewAssistCardEditor) => {
    await editor.updateComplete;
    const sub = shadow(editor, 'va-card-header-element-editor') as ViewAssistCardEditor;
    await sub.updateComplete;
    return sub;
  };

  it('turns the header on with the clock, timers, status icons and menu', async () => {
    const { header, changed } = await headerEditor({});
    expect(header.shadowRoot!.querySelector('va-card-item-list')).toBeNull();
    formChange(shadow(header, 'ha-form'), { show: true });
    // Every element at its defaults: no keys.
    expect(changed.mock.lastCall![0].header).toEqual({});
  });

  it('lists every element in the fixed order, with a show switch and no add, move or remove', async () => {
    const { header } = await headerEditor({
      header: {
        clock: { show_seconds: true },
        weather: { show: true, entity: 'weather.home', position: 'right' },
        timers: { show: false },
      },
    });
    const list = shadow(header, 'va-card-item-list') as HTMLElement & {
      fixed: boolean;
      items: { name: string; description: string; shown: boolean }[];
    };
    expect(list.fixed).toBe(true);
    expect(header.shadowRoot!.querySelector('va-card-add-picker')).toBeNull();
    expect(list.items.map((i) => [i.name, i.description, i.shown])).toEqual([
      ['Clock', 'Show seconds · Left', true],
      ['Weather', 'Right', true],
      ['Timers', 'Middle', false],
      // On unless turned off.
      ['Status icons', 'Right', true],
      ['Menu', 'Right', true],
    ]);
    await (list as unknown as Updatable).updateComplete;
    // The list renders a switch per row and no move or remove buttons.
    expect(list.shadowRoot!.querySelectorAll('ha-switch')).toHaveLength(5);
    expect(list.shadowRoot!.querySelectorAll('ha-icon-button')).toHaveLength(0);
    expect(list.shadowRoot!.querySelectorAll('.item.off')).toHaveLength(1);
  });

  it('turns elements on and off, writing show only where it differs from the default', async () => {
    const { header, changed } = await headerEditor({
      header: { weather: { show: true, unit: 'degree' }, clock: { show: false } },
    });
    const list = shadow(header, 'va-card-item-list');
    // Weather (default off) off: only its other options stay.
    list.dispatchEvent(new CustomEvent('item-toggled', { detail: { index: 1, shown: false } }));
    expect(changed.mock.lastCall![0].header).toEqual({
      weather: { unit: 'degree' },
      clock: { show: false },
    });
    // Clock (default on) back on: nothing left, so no key.
    list.dispatchEvent(new CustomEvent('item-toggled', { detail: { index: 0, shown: true } }));
    expect(changed.mock.lastCall![0].header).toEqual({ weather: { show: true, unit: 'degree' } });
    list.dispatchEvent(new CustomEvent('item-toggled', { detail: { index: 4, shown: false } }));
    expect(changed.mock.lastCall![0].header).toEqual({
      weather: { show: true, unit: 'degree' },
      clock: { show: false },
      menu: { show: false },
    });
  });

  it('edits an element with its own options and position, without defaults', async () => {
    const { editor, header, changed } = await headerEditor({
      header: {},
    });
    edit(header, 0);
    const sub = await elementEditor(editor);
    const form = shadow(sub, '#group-options ha-form') as HTMLElement & {
      schema: { name: string }[];
    };
    // No time format: 12/24 hour follows the device and HA.
    expect(JSON.stringify(form.schema)).not.toContain('"time_format"');
    // Position in its own panel; no tap action (tapping goes to the device's home view).
    const placement = shadow(sub, '#group-placement') as HTMLElement;
    expect(placement.querySelector('.group-title')!.textContent!.trim()).toBe('Position');
    expect(
      [...placement.querySelectorAll('va-card-icon-radio, ha-form')].map((el) =>
        el.localName === 'ha-form'
          ? (el as unknown as { schema: { name: string }[] }).schema.map((f) => f.name).join()
          : `tiles:${el.getAttribute('data-name')}`,
      ),
    ).toEqual(['tiles:position']);
    const position = placement.querySelector('va-card-icon-radio') as HTMLElement & {
      label: string;
      value: string;
      options: { value: string; label: string; icon: string }[];
    };
    expect(position.label).toBe('Position');
    expect(position.value).toBe('left');
    expect(position.options.map((o) => [o.value, o.label, !!o.icon])).toEqual([
      ['left', 'Left', true],
      ['center', 'Middle', true],
      ['right', 'Right', true],
    ]);
    position.dispatchEvent(new CustomEvent('icon-radio-changed', { detail: { value: 'center' } }));
    expect(changed.mock.lastCall![0].header).toEqual({ clock: { position: 'center' } });
    formChange(form, {
      type: 'clock',
      position: 'left', // default
      time_format: '24', // an old option: dropped
      show_seconds: true,
      tap_action: { action: 'navigate', navigation_path: '/view-assist/clock' }, // old: dropped
    });
    expect(changed.mock.lastCall![0].header).toEqual({ clock: { show_seconds: true } });
  });

  it('gives View Assist status icons no tap action (each icon has its own)', async () => {
    const { editor, header } = await headerEditor({
      header: {},
    });
    edit(header, 3);
    const sub = await elementEditor(editor);
    // No options panel.
    expect(sub.shadowRoot!.querySelector('#group-options')).toBeNull();
    // Only the position tiles: no tap action form.
    expect(sub.shadowRoot!.querySelector('#group-placement ha-form')).toBeNull();
    expect(
      sub
        .shadowRoot!.querySelector('#group-placement va-card-icon-radio')!
        .getAttribute('data-name'),
    ).toBe('position');
    expect(shadow(sub, '#group-placement .group-title').textContent!.trim()).toBe('Position');
  });

  it('gives the weather element a Style panel: unit tiles and size sliders', async () => {
    const { editor, header, changed } = await headerEditor({
      header: { weather: { show: true } },
    });
    edit(header, 1);
    const sub = await elementEditor(editor);
    const panels = [...sub.shadowRoot!.querySelectorAll('.group')].map((group) => [
      group.querySelector('.group-title')!.textContent!.trim(),
      [...group.querySelectorAll('va-card-icon-radio, ha-form')].map((el) =>
        el.localName === 'ha-form'
          ? (el as unknown as { schema: { name: string }[] }).schema.map((f) => f.name).join()
          : `tiles:${el.getAttribute('data-name')}`,
      ),
    ]);
    expect(panels).toEqual([
      ['Style', ['tiles:unit', 'icon_size,text_size']],
      // No tap action: tapping opens the device's weather view.
      ['Position', ['tiles:position']],
    ]);
    const unit = shadow(sub, '#group-style va-card-icon-radio') as HTMLElement & {
      value: string;
      options: { value: string; label: string }[];
    };
    expect(unit.value).toBe('full');
    // Each tile shows the temperature written that way.
    expect(unit.options.map((o) => o.label)).toEqual(['21', '21°', '21 °C']);
    unit.dispatchEvent(new CustomEvent('icon-radio-changed', { detail: { value: 'degree' } }));
    expect(changed.mock.lastCall![0].header).toEqual({ weather: { show: true, unit: 'degree' } });
    formChange(shadow(sub, '#group-style ha-form'), {
      // ha-form passes back all the data it was given, defaults included.
      type: 'weather',
      show: true,
      icon_size: 20,
      text_size: 0,
    });
    expect(changed.mock.lastCall![0].header).toEqual({ weather: { show: true, icon_size: 20 } });
  });

  it('hiding keeps the elements, or removes an empty header', async () => {
    let { header, changed } = await headerEditor({
      header: { timers: { show_name: true } },
    });
    formChange(shadow(header, 'ha-form'), { show: false });
    expect(changed.mock.lastCall![0].header).toEqual({ timers: { show_name: true }, show: false });

    document.body.innerHTML = '';
    const off = { show: false };
    ({ header, changed } = await headerEditor({
      header: { clock: off, timers: off, status_icons: off, menu: off },
    }));
    formChange(shadow(header, 'ha-form'), { show: false });
    expect(changed.mock.lastCall![0]).not.toHaveProperty('header');
  });

  it('sets the header size and overlay, one per line in Appearance, leaving defaults out', async () => {
    const { header, changed } = await headerEditor({ header: { clock: { show_seconds: true } } });
    // Panels: Header (show), Appearance, Elements.
    expect(
      [...header.shadowRoot!.querySelectorAll('.group')].map((group) => [
        group.id,
        group.querySelector('.group-title')!.textContent,
      ]),
    ).toEqual([
      ['group-header', 'Header'],
      ['group-appearance', 'Appearance'],
      ['group-elements', 'Elements'],
    ]);
    // Size as icon tiles (Small / Medium / Large), then the overlay switch on its own line.
    const size = shadow(
      header,
      '#group-appearance va-card-icon-radio[data-name=height]',
    ) as Updatable & {
      label: string;
      value: string;
      options: { value: string; label: string; icon: string }[];
    };
    expect([size.label, size.value]).toEqual(['Header size', 'default']);
    expect(size.options.map((o) => [o.value, o.label, !!o.icon])).toEqual([
      ['small', 'Small', true],
      ['default', 'Medium', true],
      ['large', 'Large', true],
      ['x_large', 'Extra large', true],
    ]);
    const form = shadow(header, '#group-appearance ha-form') as HTMLElement & {
      schema: { name: string }[];
    };
    expect(form.schema.map((f) => f.name)).toEqual(['overlay']);
    size.dispatchEvent(new CustomEvent('icon-radio-changed', { detail: { value: 'large' } }));
    expect(changed.mock.lastCall![0].header).toEqual({
      clock: { show_seconds: true },
      height: 'large',
    });
    formChange(form, { overlay: true });
    expect(changed.mock.lastCall![0].header).toMatchObject({ overlay: true });
    formChange(form, { overlay: false });
    expect(changed.mock.lastCall![0].header).not.toHaveProperty('overlay');
    size.dispatchEvent(new CustomEvent('icon-radio-changed', { detail: { value: 'default' } }));
    expect(changed.mock.lastCall![0].header).not.toHaveProperty('height');
  });

  it('turning back on keeps the elements', async () => {
    const { header, changed } = await headerEditor({
      header: { show: false, clock: { show_seconds: true } },
    });
    formChange(shadow(header, 'ha-form'), { show: true });
    expect(changed.mock.lastCall![0].header).toEqual({ clock: { show_seconds: true } });
  });

  it('opens an old header in the new form', async () => {
    const { header } = await headerEditor({
      header: { elements: [{ type: 'weather' }, { type: 'view_assist_icons' }] },
    } as never);
    const list = shadow(header, 'va-card-item-list') as HTMLElement & {
      items: { name: string; shown: boolean }[];
    };
    // As the list showed it: weather and status icons listed (on), plus the clock and menu,
    // which were on when unlisted.
    expect(list.items.filter((i) => i.shown).map((i) => i.name)).toEqual([
      'Clock',
      'Weather',
      'Status icons',
      'Menu',
    ]);
  });
});

describe('editor main page', () => {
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

  const groups = (editor: ViewAssistCardEditor) =>
    [...editor.shadowRoot!.querySelectorAll('.group')].map((group) => [
      group.id,
      group.querySelector('.group-title')!.textContent,
    ]);

  it('groups the card settings (first), the layout and the widgets & cards', async () => {
    const { editor } = await createEditor({});
    expect(groups(editor)).toEqual([
      ['group-card', 'Card settings'],
      ['group-layout', 'Layout'],
      ['group-widgets', 'Widgets & cards'],
    ]);
    const picker = shadow(editor, 'va-card-layout-picker') as Updatable & { selected: string };
    await picker.updateComplete;
    expect(picker.selected).toBe('grid');
    expect(
      [...picker.shadowRoot!.querySelectorAll('.tile')].map((tile) => [
        tile.getAttribute('data-type'),
        tile.querySelector('.name')!.textContent,
        tile.querySelector('[role=radio]')!.getAttribute('aria-checked'),
      ]),
    ).toEqual([
      ['grid', 'Grid', 'true'],
      ['view', 'Dashboard view', 'false'],
    ]);
  });

  it('summarises the header, background and night mode in their rows', async () => {
    const summary = (editor: ViewAssistCardEditor, id: string) =>
      shadow(editor, `#row-${id} .nav-description`).textContent;
    let { editor } = await createEditor({});
    expect(summary(editor, 'header')).toBe('Hidden');
    expect(summary(editor, 'background')).toBe('View Assist background');
    expect(summary(editor, 'night_mode')).toBe('10% brightness at night');
    document.body.innerHTML = '';
    ({ editor } = await createEditor({
      header: { weather: { show: true }, timers: { show: false } },
      background: { source: 'none' },
      night_mode: { brightness: 25 },
    }));
    // The shown elements, in the fixed order.
    expect(summary(editor, 'header')).toBe('Clock, Weather, Status icons, Menu');
    expect(summary(editor, 'background')).toBe('None (theme background)');
    expect(summary(editor, 'night_mode')).toBe('25% brightness at night');
  });

  it('opens a page from its row and goes back', async () => {
    const { editor } = await createEditor({});
    await openPage(editor, 'background');
    expect(editor.shadowRoot!.querySelector('.group')).toBeNull();
    expect(shadow(editor, '.page-title').textContent).toBe('Background');
    expect(shadow(editor, '#page-background va-card-background-editor')).toBeTruthy();
    // No configuration tabs on a page.
    expect(editor.shadowRoot!.querySelector('va-card-editor-tabs')).toBeNull();
    (shadow(editor, '.page-header .back') as HTMLElement).click();
    await editor.updateComplete;
    expect(groups(editor)).toHaveLength(3);
  });

  it('shows the night mode options on their page, in a panel', async () => {
    const { editor } = await createEditor({});
    await openPage(editor, 'night_mode');
    const night = shadow(editor, '#page-night_mode va-card-night-mode-editor') as Updatable;
    await night.updateComplete;
    expect(shadow(night, '.group .group-title').textContent).toBe('Night mode');
    expect(shadow(night, '.group .group-help').textContent).toContain('turns black');
    expect(night.shadowRoot!.querySelector('.group ha-form')).not.toBeNull();
  });

  it("shows a layout's own editor element on its page (the grid sizer)", async () => {
    const { editor } = await createEditor({ layout: { type: 'grid' } });
    await openPage(editor, 'layout');
    // The options and the sizer are groups, like the main page.
    const options = shadow(editor, '#page-layout #group-layout-options');
    expect(options.querySelector('.group-title')!.textContent!.trim()).toBe('Grid size');
    expect(options.querySelector('.group-help')!.textContent).toBe(
      'How many boxes across and down, the space between them and the space around the grid.',
    );
    expect(options.querySelector('ha-form')).not.toBeNull();
    const sizer = shadow(editor, '#page-layout va-card-grid-sizer') as Updatable;
    await sizer.updateComplete;
    expect(shadow(sizer, '.group .group-title').textContent).toBe('Column and row sizes');
  });

  it('opens an item from its row, which also has move and remove', async () => {
    const { editor } = await createEditor({ widgets: [{ type: 'clock' }, { type: 'weather' }] });
    const list = shadow(editor, 'va-card-widget-list') as Updatable;
    await list.updateComplete;
    const items = shadow(list, 'va-card-item-list') as Updatable;
    await items.updateComplete;
    const rows = [...items.shadowRoot!.querySelectorAll('.item')];
    expect(rows).toHaveLength(2);
    expect(
      [...rows[0].querySelectorAll('ha-icon-button')].map(
        (b) => (b as HTMLElement & { label: string }).label,
      ),
    ).toEqual(['Move up', 'Move down', 'Remove']);
    (rows[1].querySelector('.open') as HTMLElement).click();
    await editor.updateComplete;
    const sub = shadow(editor, 'va-card-widget-editor') as HTMLElement & {
      config: { type: string };
    };
    expect(sub.config.type).toBe('weather');
  });

  it('returns to the page an item was opened from', async () => {
    const { editor } = await createEditor({
      header: {},
    });
    await openPage(editor, 'header');
    shadow(editor, 'va-card-header-editor').dispatchEvent(
      new CustomEvent('edit-header-element', { detail: { index: 0 } }),
    );
    await editor.updateComplete;
    const sub = shadow(editor, 'va-card-header-element-editor');
    expect(sub).toBeTruthy();
    sub.dispatchEvent(new CustomEvent('go-back'));
    await editor.updateComplete;
    expect(shadow(editor, '#page-header va-card-header-editor')).toBeTruthy();
  });
});

describe('panel spacing', () => {
  it('leaves the same gap under every heading, whatever the first field is', async () => {
    const { groupStyles } = await import('../src/editor/groups');
    const css = String(groupStyles);
    expect(css).toContain('.group > .group-title + :not(.group-help):not(.nav-row)');
    expect(css).toContain('.group > .group-help + :not(.nav-row)');
    expect(css).toMatch(/\.group > ha-form,\s*\.group > ha-alert \{\s*display: block;/);
  });
});

describe('add button', () => {
  it('opens a list of what can be added and adds the one picked', async () => {
    const picker = document.createElement('va-card-add-picker') as Updatable & {
      label: string;
      options: { value: string; label: string }[];
    };
    picker.label = 'Add widget or card';
    picker.options = [
      { value: 'clock', label: 'Clock' },
      { value: 'weather', label: 'Weather' },
    ];
    const picked = vi.fn();
    picker.addEventListener('add-picked', (ev) =>
      picked((ev as CustomEvent<{ value: string }>).detail.value),
    );
    document.body.appendChild(picker);
    await picker.updateComplete;
    const pill = shadow(picker, '.pill') as HTMLElement;
    expect(pill.textContent!.trim()).toBe('Add widget or card');
    expect(picker.shadowRoot!.querySelector('.options')).toBeNull();
    pill.click();
    await picker.updateComplete;
    expect(pill.getAttribute('aria-expanded')).toBe('true');
    const options = [...picker.shadowRoot!.querySelectorAll<HTMLElement>('.option')];
    expect(options.map((o) => o.textContent!.trim())).toEqual(['Clock', 'Weather']);
    options[1].click();
    await picker.updateComplete;
    expect(picked).toHaveBeenCalledWith('weather');
    // Closed again after picking.
    expect(picker.shadowRoot!.querySelector('.options')).toBeNull();
  });
});

describe('background editor', () => {
  async function backgroundForm(config: Partial<ViewAssistCardConfig>) {
    const result = await createEditor(config);
    await openPage(result.editor, 'background');
    const bg = shadow(result.editor, 'va-card-background-editor') as Updatable;
    await bg.updateComplete;
    return { ...result, form: shadow(bg, 'ha-form') };
  }

  it('shows Source (icon tiles), then Appearance (not for none), one control per line', async () => {
    const page = async (background?: unknown) => {
      document.body.innerHTML = '';
      const result = await createEditor(background ? { background: background as never } : {});
      await openPage(result.editor, 'background');
      const bg = shadow(result.editor, 'va-card-background-editor') as Updatable;
      await bg.updateComplete;
      return { ...result, bg };
    };
    const panels = (bg: Element) =>
      [...bg.shadowRoot!.querySelectorAll('.group')].map((group) => [
        group.querySelector('.group-title')!.textContent,
        [...group.querySelectorAll('va-card-icon-radio, ha-form')].map((el) =>
          el.localName === 'ha-form'
            ? (el as unknown as { schema: { name: string }[] }).schema.map((f) => f.name).join()
            : `tiles:${el.getAttribute('data-name')}`,
        ),
      ]);
    const first = await page();
    const { changed } = first;
    let { bg } = first;
    expect(panels(bg)).toEqual([
      ['Source', ['tiles:source']],
      ['Appearance', ['tiles:fit', 'dim']],
    ]);
    const source = shadow(bg, 'va-card-icon-radio[data-name=source]') as Updatable & {
      value: string;
      options: { value: string; label: string; icon: string }[];
    };
    expect(source.value).toBe('view_assist');
    expect(source.options.map((o) => [o.value, o.label, !!o.icon])).toEqual([
      ['view_assist', 'View Assist', true],
      ['image', 'Custom image', true],
      ['color', 'Colour', true],
      ['none', 'None', true],
    ]);
    source.dispatchEvent(new CustomEvent('icon-radio-changed', { detail: { value: 'none' } }));
    expect(changed.mock.lastCall![0].background).toEqual({ source: 'none' });

    const fit = shadow(bg, 'va-card-icon-radio[data-name=fit]') as Updatable & {
      value: string;
      options: { value: string; label: string; icon: string }[];
    };
    expect(fit.value).toBe('cover');
    expect(fit.options.map((o) => [o.value, o.label, !!o.icon])).toEqual([
      ['cover', 'Fill', true],
      ['contain', 'Fit', true],
    ]);
    fit.dispatchEvent(new CustomEvent('icon-radio-changed', { detail: { value: 'contain' } }));
    expect(changed.mock.lastCall![0].background).toEqual({ fit: 'contain' });

    ({ bg } = await page('/local/a.jpg'));
    expect(panels(bg)).toEqual([
      ['Source', ['tiles:source', 'image']],
      ['Appearance', ['tiles:fit', 'dim']],
    ]);
    ({ bg } = await page({ source: 'none' }));
    expect(panels(bg)).toEqual([['Source', ['tiles:source']]]);
  });

  it("picks a colour with HA's colour picker and saves it as hex", async () => {
    const page = async (background?: unknown) => {
      document.body.innerHTML = '';
      const result = await createEditor(background ? { background: background as never } : {});
      await openPage(result.editor, 'background');
      const bg = shadow(result.editor, 'va-card-background-editor') as Updatable;
      await bg.updateComplete;
      return { ...result, bg };
    };
    // Choosing Colour starts with black and drops the image options.
    let { bg, changed } = await page({ source: 'image', image: '/local/a.jpg', dim: 50 });
    shadow(bg, 'va-card-icon-radio[data-name=source]').dispatchEvent(
      new CustomEvent('icon-radio-changed', { detail: { value: 'color' } }),
    );
    expect(changed.mock.lastCall![0].background).toEqual({ source: 'color', color: '#000000' });

    ({ bg, changed } = await page({ source: 'color', color: '#1e3a5f' }));
    const groups = bg.shadowRoot!.querySelectorAll('.group');
    expect(groups).toHaveLength(1);
    const picker = groups[0].querySelector('ha-form') as unknown as HTMLElement & {
      data: { color: number[] };
      schema: { name: string; selector: Record<string, unknown> }[];
    };
    expect(picker.schema[0].selector).toEqual({ color_rgb: {} });
    expect(picker.data.color).toEqual([30, 58, 95]);
    formChange(picker, { color: [255, 0, 128] });
    expect(changed.mock.lastCall![0].background).toEqual({ source: 'color', color: '#ff0080' });
  });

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

    await openPage(editor, 'layout');
    formChange(shadow(editor, '#page-layout ha-form'), { type: 'grid', gap: 12 });
    const config = changed.mock.lastCall![0];
    expect(config).not.toHaveProperty('entity');
    expect(config).not.toHaveProperty('show_state');
    expect(config).not.toHaveProperty('tap_action');
    expect(config.widgets).toEqual([{ type: 'clock' }]);
  });
});

describe('icon radio', () => {
  it('shows each choice as an icon tile and moves with the arrow keys', async () => {
    const radio = document.createElement('va-card-icon-radio') as Updatable & {
      label: string;
      value: string;
      options: { value: string; label: string; icon: string }[];
    };
    radio.label = 'Vertical alignment';
    radio.options = [
      { value: 'start', label: 'Top', icon: 'M0' },
      { value: 'end', label: 'Bottom', icon: 'M1' },
    ];
    radio.value = 'start';
    const changed = vi.fn();
    radio.addEventListener('icon-radio-changed', (ev) =>
      changed((ev as CustomEvent<{ value: string }>).detail.value),
    );
    document.body.appendChild(radio);
    await radio.updateComplete;
    const buttons = [...radio.shadowRoot!.querySelectorAll<HTMLElement>('[role=radio]')];
    expect(buttons.map((b) => [b.textContent!.trim(), b.getAttribute('aria-checked')])).toEqual([
      ['Top', 'true'],
      ['Bottom', 'false'],
    ]);
    buttons[1].click();
    expect(changed).toHaveBeenLastCalledWith('end');
    buttons[0].click(); // already chosen
    expect(changed).toHaveBeenCalledTimes(1);
    shadow(radio, '[role=radiogroup]').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    );
    expect(changed).toHaveBeenLastCalledWith('end');
  });
});

describe('confirm dialog', () => {
  async function ask() {
    const dialog = document.createElement('va-card-confirm-dialog') as Updatable & {
      ask(options: Record<string, string>): Promise<boolean>;
    };
    document.body.appendChild(dialog);
    await dialog.updateComplete;
    const answer = dialog.ask({
      title: 'Delete?',
      message: 'Gone.',
      confirm: 'Delete',
      cancel: 'Cancel',
    });
    await dialog.updateComplete;
    return { dialog, answer };
  }

  it('starts on Cancel, and answers yes only for the confirm button', async () => {
    const { dialog, answer } = await ask();
    expect(dialog.shadowRoot!.activeElement?.className).toBe('cancel');
    (shadow(dialog, '.confirm') as HTMLElement).click();
    expect(await answer).toBe(true);
  });

  it('answers no when closed another way (Escape, backdrop)', async () => {
    const { dialog, answer } = await ask();
    shadow(dialog, 'dialog').dispatchEvent(new Event('close'));
    expect(await answer).toBe(false);
  });
});
