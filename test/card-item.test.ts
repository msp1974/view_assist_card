import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ViewAssistCardEditor } from '../src/editor/view-assist-card-editor';
import type { ViewAssistCardConfig } from '../src/types/config';
import type { HomeAssistant, LovelaceCardConfig } from '../src/types/ha';
import '../src/view-assist-card';
import { CUSTOM_CARD_WAIT_MS, VA_STATUS_WAIT_MS, cardBackground } from '../src/widgets/card';
import { hasVaPlaceholders, resolveVaPlaceholders } from '../src/viewassist/placeholders';
import { POLL_INTERVAL_MS } from '../src/viewassist/store';
import type { VAStatus } from '../src/viewassist/types';
import type { ViewAssistCard } from '../src/view-assist-card';
import { mockHass } from './helpers';

type Updatable = HTMLElement & { updateComplete: Promise<boolean> };

/** Stand-in for a card built by HA's createCardElement. */
class FakeCard extends HTMLElement {
  config?: LovelaceCardConfig;
  hass?: HomeAssistant;
  preview = false;
  setConfig(config: LovelaceCardConfig) {
    if (config.invalid) throw new Error('invalid');
    this.config = config;
  }
}
customElements.define('fake-ha-card', FakeCard);

/** Stand-ins for HA's lazy-loaded editor elements. */
class FakePicker extends HTMLElement {}
customElements.define('hui-card-picker', FakePicker);
class FakeElementEditor extends HTMLElement {
  value?: LovelaceCardConfig;
  toggleMode = vi.fn();
}
customElements.define('hui-card-element-editor', FakeElementEditor);

const createCardElement = vi.fn(async (config: LovelaceCardConfig) => {
  const el = document.createElement('fake-ha-card') as FakeCard;
  el.config = config;
  return el;
});

beforeEach(() => {
  createCardElement.mockClear();
  window.loadCardHelpers = async () => ({ createCardElement }) as never;
});

afterEach(() => {
  document.body.innerHTML = '';
  delete window.loadCardHelpers;
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

async function createCard(widgets: unknown[]) {
  const card = document.createElement('view-assist-card') as ViewAssistCard;
  card.setConfig({ type: 'custom:view-assist-card', widgets: widgets as never });
  card.hass = mockHass();
  document.body.appendChild(card);
  await card.updateComplete;
  const item = card.shadowRoot!.querySelector('va-card-widget-card') as Updatable;
  await flush();
  await item.updateComplete;
  return { card, item };
}

const embedded = (item: HTMLElement) => item.shadowRoot!.querySelector('fake-ha-card') as FakeCard;

describe('embedded card item', () => {
  it('renders the card with HA createCardElement and passes hass', async () => {
    const { card, item } = await createCard([
      { type: 'card', card: { type: 'entities', entities: ['sun.sun'] } },
    ]);
    const inner = embedded(item);
    expect(inner.config).toEqual({ type: 'entities', entities: ['sun.sun'] });
    expect(inner.hass).toBe(card.hass);

    const next = mockHass();
    card.hass = next;
    await card.updateComplete;
    await item.updateComplete;
    expect(inner.hass).toBe(next);
  });

  it('renders in its layout slot like a widget', async () => {
    const { item } = await createCard([{ type: 'card', card: { type: 'markdown' } }]);
    expect(item.getAttribute('slot')).toBe('main');
  });

  describe('custom card not installed', () => {
    afterEach(() => vi.useRealTimers());

    const alert = (item: HTMLElement) => item.shadowRoot!.querySelector('.missing-bar');

    it('shows an error bar instead of HA error card, once the card had time to load', async () => {
      // Fake time still advances on its own, so the card helper's flush() runs.
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const { item } = await createCard([
        { type: 'card', card: { type: 'custom:not-installed-card' } },
      ]);
      // Still possibly loading: nothing yet (no error flash).
      expect(alert(item)).toBeNull();
      await vi.advanceTimersByTimeAsync(CUSTOM_CARD_WAIT_MS);
      await item.updateComplete;
      const info = alert(item)!;
      expect(info.getAttribute('role')).toBe('alert');
      expect(info.textContent!.trim()).toBe(
        'This view requires “not-installed-card”, which is not installed.',
      );
      expect(createCardElement).not.toHaveBeenCalled();
    });

    it('builds the card if it is defined later', async () => {
      // Fake time still advances on its own, so the card helper's flush() runs.
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const { item } = await createCard([
        { type: 'card', card: { type: 'custom:late-installed-card' } },
      ]);
      await vi.advanceTimersByTimeAsync(CUSTOM_CARD_WAIT_MS);
      await item.updateComplete;
      expect(alert(item)).not.toBeNull();
      customElements.define('late-installed-card', class extends HTMLElement {});
      await vi.advanceTimersByTimeAsync(0);
      await item.updateComplete;
      expect(alert(item)).toBeNull();
      expect(createCardElement).toHaveBeenCalledWith({ type: 'custom:late-installed-card' });
      expect(embedded(item)).not.toBeNull();
    });

    it('builds straight away when the element loads within the wait', async () => {
      // Fake time still advances on its own, so the card helper's flush() runs.
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const { item } = await createCard([
        { type: 'card', card: { type: 'custom:slow-loading-card' } },
      ]);
      customElements.define('slow-loading-card', class extends HTMLElement {});
      await vi.advanceTimersByTimeAsync(0);
      await item.updateComplete;
      expect(alert(item)).toBeNull();
      expect(embedded(item)).not.toBeNull();
    });

    it('builds an installed custom card without waiting', async () => {
      customElements.define('installed-card', class extends HTMLElement {});
      const { item } = await createCard([
        { type: 'card', card: { type: 'custom:installed-card' } },
      ]);
      expect(alert(item)).toBeNull();
      expect(embedded(item).config).toEqual({ type: 'custom:installed-card' });
    });
  });

  it('renders nothing while no card is chosen', async () => {
    const { item } = await createCard([{ type: 'card' }]);
    expect(embedded(item)).toBeNull();
    expect(createCardElement).not.toHaveBeenCalled();
  });

  it('rebuilds only when the card config changes, and on ll-rebuild', async () => {
    const { card, item } = await createCard([{ type: 'card', card: { type: 'markdown' } }]);
    card.hass = mockHass();
    await card.updateComplete;
    await flush();
    expect(createCardElement).toHaveBeenCalledTimes(1);

    embedded(item).dispatchEvent(new Event('ll-rebuild'));
    await flush();
    expect(createCardElement).toHaveBeenCalledTimes(2);

    card.setConfig({
      type: 'custom:view-assist-card',
      widgets: [{ type: 'card', card: { type: 'markdown', content: 'hi' } }],
    });
    await card.updateComplete;
    await flush();
    await item.updateComplete;
    expect(createCardElement).toHaveBeenCalledTimes(3);
    expect(embedded(item).config).toEqual({ type: 'markdown', content: 'hi' });
  });

  it('marks itself as a panel card so nested cards get their styling back', async () => {
    const { card } = await createCard([{ type: 'card', card: { type: 'markdown' } }]);
    expect(card.hasAttribute('ispanel')).toBe(false);

    card.layout = 'panel';
    await card.updateComplete;
    expect(card.hasAttribute('ispanel')).toBe(true);

    const css = (card.constructor as typeof ViewAssistCard).styles.toString();
    expect(css).toMatch(
      /:host\(\[ispanel\]\) \.body \{[^}]*--ha-card-border-radius: var\(--restore-card-border-radius\)/,
    );

    card.layout = 'grid';
    await card.updateComplete;
    expect(card.hasAttribute('ispanel')).toBe(false);
  });

  it('applies transparency to the embedded card background only', async () => {
    const { card, item } = await createCard([
      { type: 'card', transparency: 40, card: { type: 'markdown' } },
    ]);
    expect(item.style.getPropertyValue('--ha-card-background')).toBe(
      'color-mix(in srgb, var(--va-card-base-background) 60%, transparent)',
    );

    card.setConfig({
      type: 'custom:view-assist-card',
      widgets: [{ type: 'card', card: { type: 'markdown' } }],
    });
    await card.updateComplete;
    await item.updateComplete;
    expect(item.style.getPropertyValue('--ha-card-background')).toBe('');
  });

  it('removes the embedded card border when show_border is false', async () => {
    const { card, item } = await createCard([
      { type: 'card', show_border: false, card: { type: 'markdown' } },
    ]);
    expect(item.style.getPropertyValue('--ha-card-border-width')).toBe('0');

    card.setConfig({
      type: 'custom:view-assist-card',
      widgets: [{ type: 'card', card: { type: 'markdown' } }],
    });
    await card.updateComplete;
    await item.updateComplete;
    expect(item.style.getPropertyValue('--ha-card-border-width')).toBe('');
  });

  it('scales the embedded card with zoom', async () => {
    const { card, item } = await createCard([
      { type: 'card', scale: 80, card: { type: 'markdown' } },
    ]);
    const fill = () => item.shadowRoot!.querySelector('.fill') as HTMLElement;
    expect(fill().style.getPropertyValue('zoom')).toBe('80%');

    card.setConfig({
      type: 'custom:view-assist-card',
      widgets: [{ type: 'card', card: { type: 'markdown' } }],
    });
    await card.updateComplete;
    await item.updateComplete;
    // (happy-dom keeps a cleared zoom as "null"; browsers remove it)
    expect(fill().style.getPropertyValue('zoom')).not.toMatch(/\d/);
  });

  it('captures the theme card background for the mix', () => {
    const css = (customElements.get('view-assist-card') as unknown as { styles: object }).styles;
    expect(String(css)).toContain(
      '--va-card-base-background: var(--ha-card-background, var(--card-background-color, #fff))',
    );
  });

  it('maps transparency to opacity', () => {
    expect(cardBackground(undefined)).toBeUndefined();
    expect(cardBackground(0)).toBeUndefined();
    expect(cardBackground(100)).toContain(' 0%,');
    expect(cardBackground(25)).toContain(' 75%,');
  });

  it('validates the card config', () => {
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    expect(() =>
      card.setConfig({ type: 'x', widgets: [{ type: 'card', card: 'entities' as never }] }),
    ).toThrow(/card/);
    expect(() =>
      card.setConfig({ type: 'x', widgets: [{ type: 'card', card: {} as never }] }),
    ).toThrow(/type/);
    expect(() =>
      card.setConfig({
        type: 'x',
        widgets: [{ type: 'card', card: { type: 'markdown' }, show_border: 'no' as never }],
      }),
    ).toThrow(/show_border/);
    for (const scale of [10, 300, '80' as never]) {
      expect(() =>
        card.setConfig({
          type: 'x',
          widgets: [{ type: 'card', card: { type: 'markdown' }, scale }],
        }),
      ).toThrow(/scale/);
    }
  });
});

describe('card item editor', () => {
  async function createEditor(config: Partial<ViewAssistCardConfig>) {
    const editor = document.createElement('view-assist-card-editor') as ViewAssistCardEditor;
    editor.hass = mockHass();
    editor.lovelace = { config: { views: [] } };
    editor.setConfig({ type: 'custom:view-assist-card', ...config });
    const changed = vi.fn();
    editor.addEventListener('config-changed', (ev) =>
      changed((ev as CustomEvent<{ config: ViewAssistCardConfig }>).detail.config),
    );
    document.body.appendChild(editor);
    await editor.updateComplete;
    return { editor, changed };
  }

  const shadow = (el: Element, selector: string) => el.shadowRoot!.querySelector(selector)!;

  async function openItem(editor: ViewAssistCardEditor, index = 0) {
    shadow(editor, 'va-card-widget-list').dispatchEvent(
      new CustomEvent('edit-widget', { detail: { index } }),
    );
    await editor.updateComplete;
    const itemEditor = shadow(editor, 'va-card-card-item-editor') as Updatable;
    await itemEditor.updateComplete;
    return itemEditor;
  }

  it('lists "Home Assistant card" in the add dropdown, after the widgets', async () => {
    const { editor } = await createEditor({});
    const list = shadow(editor, 'va-card-widget-list') as Updatable;
    await list.updateComplete;
    const form = shadow(list, 'ha-form') as unknown as {
      schema: { selector: { select: { options: { value: string; label: string }[] } } }[];
    };
    const options = form.schema[0].selector.select.options;
    expect(options.map((o) => o.value)).toEqual(['clock', 'weather', 'timers', 'todo', 'card']);
    expect(options.map((o) => o.label)).toEqual([
      'Clock',
      'Weather',
      'Timers',
      'To-do list',
      'Home Assistant card',
    ]);
  });

  it('adding a card opens the HA card picker', async () => {
    const { editor, changed } = await createEditor({});
    const list = shadow(editor, 'va-card-widget-list') as Updatable;
    await list.updateComplete;
    shadow(list, 'ha-form').dispatchEvent(
      new CustomEvent('value-changed', { detail: { value: { type: 'card' } } }),
    );
    expect(changed.mock.lastCall![0].widgets).toEqual([{ type: 'card' }]);

    await editor.updateComplete;
    const itemEditor = shadow(editor, 'va-card-card-item-editor') as Updatable;
    await itemEditor.updateComplete;
    const picker = shadow(itemEditor, 'hui-card-picker') as HTMLElement & { lovelace: unknown };
    expect(picker).toBeTruthy();
    expect(picker.lovelace).toEqual({ config: { views: [] } });
  });

  it('picking a card stores it without leaking the picker event to HA', async () => {
    const { editor, changed } = await createEditor({ widgets: [{ type: 'card' }] });
    const itemEditor = await openItem(editor);
    const picker = shadow(itemEditor, 'hui-card-picker');
    picker.dispatchEvent(
      new CustomEvent('config-changed', {
        detail: { config: { type: 'entities', entities: [] } },
        bubbles: true,
        composed: true,
      }),
    );
    // Exactly one config-changed reached HA, and it is the whole card config.
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed.mock.lastCall![0].widgets).toEqual([
      { type: 'card', card: { type: 'entities', entities: [] } },
    ]);
  });

  it('edits the chosen card with the HA card element editor', async () => {
    const { editor, changed } = await createEditor({
      widgets: [{ type: 'card', card: { type: 'markdown', content: 'a' } }],
    });
    const itemEditor = await openItem(editor);
    const cardEditor = shadow(itemEditor, 'hui-card-element-editor') as FakeElementEditor;
    expect(cardEditor.value).toEqual({ type: 'markdown', content: 'a' });

    cardEditor.dispatchEvent(
      new CustomEvent('config-changed', {
        detail: { config: { type: 'markdown', content: 'b' }, guiModeAvailable: true },
        bubbles: true,
        composed: true,
      }),
    );
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed.mock.lastCall![0].widgets[0].card).toEqual({ type: 'markdown', content: 'b' });
  });

  it('toggles code editing and can change the card type', async () => {
    const { editor, changed } = await createEditor({
      widgets: [{ type: 'card', slot: 'main', card: { type: 'markdown' } }],
    });
    const itemEditor = await openItem(editor);
    const [changeType, toggle] = itemEditor.shadowRoot!.querySelectorAll('ha-button');

    (toggle as HTMLElement).click();
    expect(
      (shadow(itemEditor, 'hui-card-element-editor') as FakeElementEditor).toggleMode,
    ).toHaveBeenCalledOnce();

    (changeType as HTMLElement).click();
    expect(changed.mock.lastCall![0].widgets).toEqual([{ type: 'card', slot: 'main' }]);
  });

  it('sets transparency from the slider, omitting it when solid', async () => {
    // (single-slot stack layout: no tabs, just the options)
    const { editor, changed } = await createEditor({
      widgets: [{ type: 'card', card: { type: 'markdown' } }],
    });
    const itemEditor = await openItem(editor);
    const form = shadow(itemEditor, 'ha-form') as HTMLElement & {
      schema: { name: string; selector: { number?: { mode: string; max: number } } }[];
    };
    expect(form.schema.map((f) => f.name)).toEqual(['transparency', 'scale', 'show_border']); // one slot
    expect(form.schema[0].selector.number).toMatchObject({ mode: 'slider', max: 100 });

    const change = (value: unknown) =>
      form.dispatchEvent(new CustomEvent('value-changed', { detail: { value } }));
    change({ slot: 'main', transparency: 30 });
    expect(changed.mock.lastCall![0].widgets).toEqual([
      { type: 'card', card: { type: 'markdown' }, transparency: 30 },
    ]);
    change({ slot: 'main', transparency: 0 });
    expect(changed.mock.lastCall![0].widgets).toEqual([
      { type: 'card', card: { type: 'markdown' } },
    ]);
  });

  it('sets scale, omitting it at 100%', async () => {
    const { editor, changed } = await createEditor({
      widgets: [{ type: 'card', card: { type: 'markdown' } }],
    });
    const itemEditor = await openItem(editor);
    const form = shadow(itemEditor, 'ha-form') as HTMLElement & { data: Record<string, unknown> };
    expect(form.data.scale).toBe(100);
    const change = (value: unknown) =>
      form.dispatchEvent(new CustomEvent('value-changed', { detail: { value } }));
    change({ slot: 'main', transparency: 0, scale: 150, show_border: true });
    expect(changed.mock.lastCall![0].widgets).toEqual([
      { type: 'card', card: { type: 'markdown' }, scale: 150 },
    ]);
    change({ slot: 'main', transparency: 0, scale: 100, show_border: true });
    expect(changed.mock.lastCall![0].widgets).toEqual([
      { type: 'card', card: { type: 'markdown' } },
    ]);
  });

  it('sets show_border, omitting it when shown', async () => {
    const { editor, changed } = await createEditor({
      widgets: [{ type: 'card', card: { type: 'markdown' } }],
    });
    const itemEditor = await openItem(editor);
    const form = shadow(itemEditor, 'ha-form') as HTMLElement & { data: Record<string, unknown> };
    expect(form.data.show_border).toBe(true);
    const change = (value: unknown) =>
      form.dispatchEvent(new CustomEvent('value-changed', { detail: { value } }));
    change({ slot: 'main', transparency: 0, show_border: false });
    expect(changed.mock.lastCall![0].widgets).toEqual([
      { type: 'card', card: { type: 'markdown' }, show_border: false },
    ]);
    change({ slot: 'main', transparency: 0, show_border: true });
    expect(changed.mock.lastCall![0].widgets).toEqual([
      { type: 'card', card: { type: 'markdown' } },
    ]);
  });

  it('places the card in a grid box', async () => {
    const { editor, changed } = await createEditor({
      layout: { type: 'grid', columns: 2, rows: 2 },
      widgets: [{ type: 'card', card: { type: 'markdown' }, transparency: 20 }],
    });
    const itemEditor = await openItem(editor);
    const bar = shadow(itemEditor, 'va-card-editor-tabs') as Updatable;
    await bar.updateComplete;
    // Options tab first: the card's options and HA's card editor.
    expect(shadow(itemEditor, '.options').hasAttribute('hidden')).toBe(false);
    (shadow(bar, '#tab-position') as HTMLElement).click();
    await itemEditor.updateComplete;
    // HA's card editor stays mounted (hidden) so it keeps its state.
    expect(shadow(itemEditor, '.options').hasAttribute('hidden')).toBe(true);
    expect(shadow(itemEditor, '.options hui-card-element-editor')).toBeTruthy();
    const position = [...itemEditor.shadowRoot!.children].find((el) => el.localName === 'ha-form')!;
    position.dispatchEvent(
      new CustomEvent('value-changed', {
        detail: { value: { box: '1:1', column_span: 1, row_span: 2 } },
      }),
    );
    expect(changed.mock.lastCall![0].widgets).toEqual([
      {
        type: 'card',
        card: { type: 'markdown' },
        transparency: 20,
        placement: { row: 1, column: 1, row_span: 2 },
      },
    ]);
  });

  it('fills a grid box with the embedded card', async () => {
    const { item } = await createCard([{ type: 'card', card: { type: 'markdown' } }]);
    expect(embedded(item).parentElement!.classList.contains('fill')).toBe(true);
  });

  it('shows the card type in the list', async () => {
    const { editor } = await createEditor({
      widgets: [{ type: 'card', card: { type: 'custom:mushroom-light-card' } }, { type: 'card' }],
    });
    const list = shadow(editor, 'va-card-widget-list') as Updatable;
    await list.updateComplete;
    const items = (
      shadow(list, 'va-card-item-list') as unknown as {
        items: { name: string; description: string }[];
      }
    ).items;
    expect(items.map((i) => i.description)).toEqual(['mushroom-light-card', 'No card selected']);
  });
});

describe('View Assist placeholders', () => {
  const status: VAStatus = {
    mode: 'normal',
    muted: true,
    volume: 0.4,
    status_icons: ['mic', 'dnd'],
    config: { default: { weather_entity: 'weather.home' } },
  };

  it('fills whole values keeping their type, and text inside strings', () => {
    expect(
      resolveVaPlaceholders(
        {
          type: 'markdown',
          entity: '{va:config.default.weather_entity}',
          show: '{va:muted}',
          level: '{va:volume}',
          icons: '{va:status_icons}',
          content: 'Mode: {va:mode}, icons: {va:status_icons}',
        },
        status,
      ),
    ).toEqual({
      type: 'markdown',
      entity: 'weather.home',
      show: true,
      level: 0.4,
      icons: ['mic', 'dnd'],
      content: 'Mode: normal, icons: mic, dnd',
    });
  });

  it('works at any depth, including nested cards and lists', () => {
    expect(
      resolveVaPlaceholders(
        {
          type: 'vertical-stack',
          cards: [{ type: 'tile', entity: '{va:config.default.weather_entity}' }],
          entities: ['{va:config.default.weather_entity}', 'sun.sun'],
        },
        status,
      ),
    ).toEqual({
      type: 'vertical-stack',
      cards: [{ type: 'tile', entity: 'weather.home' }],
      entities: ['weather.home', 'sun.sun'],
    });
  });

  it('drops whole values that have no value and empties missing text, also off-device', () => {
    const config = {
      type: 'tile',
      entity: '{va:missing.path}',
      list: ['{va:nope}', 'a'],
      name: 'Mode: {va:mode}!',
    };
    expect(resolveVaPlaceholders(config, status)).toEqual({
      type: 'tile',
      list: ['a'],
      name: 'Mode: normal!',
    });
    expect(resolveVaPlaceholders(config, undefined)).toEqual({
      type: 'tile',
      list: ['a'],
      name: 'Mode: !',
    });
  });

  it('leaves HA templates and other brace syntaxes alone', () => {
    const config = {
      type: 'markdown',
      content:
        "{{ states('sun.sun') }} {% if x %}{va:mode}{% endif %} [[[ return 1 ]]] ${x} {mode}",
      other: '{va:}',
    };
    expect(resolveVaPlaceholders(config, status)).toEqual({
      ...config,
      content: "{{ states('sun.sun') }} {% if x %}normal{% endif %} [[[ return 1 ]]] ${x} {mode}",
    });
    expect(hasVaPlaceholders({ type: 'markdown', content: '{{ va.mode }} {va:}' })).toBe(false);
    expect(hasVaPlaceholders({ cards: [{ entity: '{va:mode}' }] })).toBe(true);
  });

  describe('in an embedded card', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      window.viewassist = { config: { ...status } };
    });
    afterEach(() => {
      window.viewassist = undefined;
      vi.useRealTimers();
    });

    async function changeStatus(card: HTMLElement, item: Updatable, changes: VAStatus) {
      window.viewassist = { config: { ...status, ...changes } };
      vi.advanceTimersByTime(POLL_INTERVAL_MS);
      await (card as Updatable).updateComplete;
      await item.updateComplete;
      await flush();
    }

    it('builds the card with the values filled in, keeping the saved config as typed', async () => {
      const raw = { type: 'tile', entity: '{va:config.default.weather_entity}' };
      const { card, item } = await createCard([{ type: 'card', card: raw }]);
      expect(createCardElement).toHaveBeenLastCalledWith({ type: 'tile', entity: 'weather.home' });
      expect(embedded(item).config).toEqual({ type: 'tile', entity: 'weather.home' });
      expect((card as unknown as { _config: ViewAssistCardConfig })._config.widgets![0]).toEqual({
        type: 'card',
        card: raw,
      });
    });

    it('updates the card in place when the View Assist value changes', async () => {
      const { card, item } = await createCard([
        { type: 'card', card: { type: 'markdown', content: 'Mode: {va:mode}' } },
      ]);
      const element = embedded(item);
      await changeStatus(card, item, { mode: 'hold' });
      expect(createCardElement).toHaveBeenCalledOnce();
      expect(embedded(item)).toBe(element);
      expect(element.config).toEqual({ type: 'markdown', content: 'Mode: hold' });
    });

    it('does nothing when the filled-in config is unchanged', async () => {
      const { card, item } = await createCard([
        { type: 'card', card: { type: 'markdown', content: 'Mode: {va:mode}' } },
      ]);
      const setConfig = vi.spyOn(embedded(item), 'setConfig');
      await changeStatus(card, item, { muted: false });
      expect(setConfig).not.toHaveBeenCalled();
    });

    it('rebuilds when the card type changes, or the card rejects the new config', async () => {
      const { card, item } = await createCard([
        { type: 'card', card: { type: '{va:card_type}', invalid: '{va:invalid}' } },
      ]);
      await changeStatus(card, item, { card_type: 'tile' });
      expect(createCardElement).toHaveBeenLastCalledWith({ type: 'tile' });
      createCardElement.mockClear();
      await changeStatus(card, item, { card_type: 'tile', invalid: true });
      expect(createCardElement).toHaveBeenLastCalledWith({ type: 'tile', invalid: true });
    });

    it('ignores View Assist changes for cards without placeholders', async () => {
      const { card, item } = await createCard([{ type: 'card', card: { type: 'tile' } }]);
      const setConfig = vi.spyOn(embedded(item), 'setConfig');
      await changeStatus(card, item, { mode: 'hold' });
      expect(setConfig).not.toHaveBeenCalled();
      expect(createCardElement).toHaveBeenCalledOnce();
    });
  });

  describe('before View Assist has sent its status', () => {
    const raw = { type: 'tile', entity: '{va:config.default.weather_entity}' };

    beforeEach(() => {
      vi.useFakeTimers({
        toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
      });
      window.viewassist = undefined;
    });
    afterEach(() => {
      window.localStorage.removeItem('view_assist_status');
      window.viewassist = undefined;
      vi.useRealTimers();
    });

    async function mount(preview = false) {
      const card = document.createElement('view-assist-card') as ViewAssistCard;
      card.setConfig({ type: 'custom:view-assist-card', widgets: [{ type: 'card', card: raw }] });
      card.hass = mockHass();
      card.preview = preview;
      document.body.appendChild(card);
      await card.updateComplete;
      const item = card.shadowRoot!.querySelector('va-card-widget-card') as Updatable;
      await vi.advanceTimersByTimeAsync(0);
      await item.updateComplete;
      return { card, item };
    }

    async function statusArrives(card: ViewAssistCard, item: Updatable) {
      window.viewassist = { config: { ...status } };
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
      await card.updateComplete;
      await item.updateComplete;
      await vi.advanceTimersByTimeAsync(0);
    }

    it('waits on a registered device, then builds once with the values', async () => {
      window.localStorage.setItem('view_assist_status', 'registered');
      const { card, item } = await mount();
      expect(createCardElement).not.toHaveBeenCalled();
      await statusArrives(card, item);
      expect(createCardElement).toHaveBeenCalledOnce();
      expect(createCardElement).toHaveBeenLastCalledWith({ type: 'tile', entity: 'weather.home' });
    });

    it('builds anyway if the status never comes, and rebuilds when it does', async () => {
      window.localStorage.setItem('view_assist_status', 'registered');
      const { card, item } = await mount();
      await vi.advanceTimersByTimeAsync(VA_STATUS_WAIT_MS);
      expect(createCardElement).toHaveBeenLastCalledWith({ type: 'tile' });
      const first = embedded(item);
      await statusArrives(card, item);
      // Built again (HA made an error card from the incomplete config), not updated in place.
      expect(createCardElement).toHaveBeenCalledTimes(2);
      expect(createCardElement).toHaveBeenLastCalledWith({ type: 'tile', entity: 'weather.home' });
      expect(embedded(item)).not.toBe(first);
    });

    it("doesn't wait in browsers that aren't devices, or in the editor preview", async () => {
      await mount();
      expect(createCardElement).toHaveBeenCalledOnce();
      document.body.innerHTML = '';
      createCardElement.mockClear();
      window.localStorage.setItem('view_assist_status', 'registered');
      await mount(true);
      expect(createCardElement).toHaveBeenCalledOnce();
    });

    it('rebuilds a card that was built with values missing', async () => {
      const { card, item } = await mount();
      const setConfig = vi.spyOn(embedded(item), 'setConfig');
      await statusArrives(card, item);
      expect(setConfig).not.toHaveBeenCalled();
      expect(createCardElement).toHaveBeenLastCalledWith({ type: 'tile', entity: 'weather.home' });
    });
  });
});
