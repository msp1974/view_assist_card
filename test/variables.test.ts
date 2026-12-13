import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ViewAssistCardEditor } from '../src/editor/view-assist-card-editor';
import type { ViewAssistCardConfig } from '../src/types/config';
import type { HomeAssistant, LovelaceCardConfig } from '../src/types/ha';
import { orderConfig, setPreviewConfigName } from '../src/configs';
import '../src/view-assist-card';
import type { ViewAssistCard } from '../src/view-assist-card';
import { isTemplate, validateVariables } from '../src/variables/config';
import { VariablesController } from '../src/variables/controller';
import { fillVaInTemplate } from '../src/variables/template';
import { COLLAPSED_KEY, PREVIEW_DELAY_MS } from '../src/editor/variables-editor';
import {
  hasVarPlaceholders,
  resolvePlaceholdersDetailed,
  resolveVaPlaceholders,
} from '../src/viewassist/placeholders';
import type { VAStatus } from '../src/viewassist/types';
import { VA_STATUS_WAIT_MS } from '../src/widgets/card';
import { mockHass } from './helpers';

type Updatable = HTMLElement & { updateComplete: Promise<boolean> };

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A fake websocket connection: each render_template subscription, with its callback. */
function mockConnection() {
  const subscriptions: {
    message: Record<string, unknown>;
    send: (message: unknown) => void;
    unsubscribe: ReturnType<typeof vi.fn>;
  }[] = [];
  const subscribeMessage = vi.fn(
    async (callback: (message: unknown) => void, message: Record<string, unknown>) => {
      const unsubscribe = vi.fn();
      subscriptions.push({ message, send: callback, unsubscribe });
      return unsubscribe;
    },
  );
  return { connection: { subscribeMessage }, subscriptions };
}

const hassWith = (connection: unknown): HomeAssistant =>
  ({ ...mockHass(), connection }) as unknown as HomeAssistant;

const STATUS: VAStatus = { mode: 'normal', config: { core: { name: 'Kitchen' } } } as VAStatus;

describe('card variable placeholders', () => {
  it('fills {var:name} like {va:path}: whole values keep their type, text interpolates', () => {
    const { config, complete } = resolvePlaceholdersDetailed(
      {
        type: 'tile',
        entity: '{var:entity}',
        show: '{var:flag}',
        name: '{var:room} is {va:mode} ({var:info.unit})',
        missing: '{var:nope}',
      },
      {
        va: STATUS,
        vars: { entity: 'light.a', flag: false, room: 'Kitchen', info: { unit: '°C' } },
      },
    );
    expect(config).toEqual({
      type: 'tile',
      entity: 'light.a',
      show: false,
      name: 'Kitchen is normal (°C)',
    });
    expect(complete).toBe(false); // {var:nope}
  });

  it('leaves {var:...} as written when not resolving variables', () => {
    expect(resolveVaPlaceholders({ name: '{var:room} {va:mode}' }, STATUS)).toEqual({
      name: '{var:room} normal',
    });
    expect(hasVarPlaceholders({ cards: [{ name: 'x {var:room}' }] })).toBe(true);
    expect(hasVarPlaceholders({ name: '{va:mode}' })).toBe(false);
  });
});

describe('card variables config', () => {
  it('validates names and values', () => {
    expect(() => validateVariables(undefined)).not.toThrow();
    expect(() => validateVariables({ room: 'x', n: 2, on: true, _a1: '{{ 1 }}' })).not.toThrow();
    expect(() => validateVariables(['x'])).toThrow(/map of names/);
    expect(() => validateVariables({ 'my-var': 'x' })).toThrow(/"my-var" must start/);
    expect(() => validateVariables({ '1x': 'x' })).toThrow(/must start/);
    expect(() => validateVariables({ x: { a: 1 } })).toThrow(/x must be text/);
  });

  it('tells templates from plain values', () => {
    expect(isTemplate("{{ states('sun.sun') }}")).toBe(true);
    expect(isTemplate('{% if true %}x{% endif %}')).toBe(true);
    expect(isTemplate('{va:mode}')).toBe(false);
    expect(isTemplate(3)).toBe(false);
  });

  it('saves the card-wide variables first, after the type', () => {
    const ordered = orderConfig({
      widgets: [],
      variables: { a: 1 },
      night_mode: {},
      type: 'custom:view-assist-card',
    });
    expect(Object.keys(ordered)).toEqual(['type', 'variables', 'night_mode', 'widgets']);
  });
});

describe('View Assist values in templates', () => {
  const status = {
    cameras: ['camera.front', 'camera.back'],
    muted: true,
    mode: 'normal',
    config: { default: { weather_entity: 'weather.home' } },
  } as unknown as VAStatus;

  it('passes values in template code as Jinja variables, keeping their type', () => {
    expect(fillVaInTemplate('{{ {va:cameras} }}', status)).toEqual({
      template: '{{ _va_0 }}',
      variables: { _va_0: ['camera.front', 'camera.back'] },
    });
    expect(
      fillVaInTemplate(
        '{% if {va:muted} %}{{ {va:cameras} | count }}{{ {va:muted} }}{% endif %}',
        status,
      ),
    ).toEqual({
      template: '{% if _va_0 %}{{ _va_1 | count }}{{ _va_0 }}{% endif %}',
      variables: { _va_0: true, _va_1: ['camera.front', 'camera.back'] },
    });
    // A missing value is none.
    expect(fillVaInTemplate('{{ {va:nope} is none }}', status).variables).toEqual({ _va_0: null });
  });

  it('inserts text inside quoted strings, comments and plain text', () => {
    expect(
      fillVaInTemplate(
        "Mode {va:mode}: {{ states('{va:config.default.weather_entity}') }} " +
          '{{ "x \\" {va:mode}" }}{# {va:mode} #}',
        status,
      ),
    ).toEqual({
      template: "Mode normal: {{ states('weather.home') }} " + '{{ "x \\" normal" }}{# normal #}',
      variables: {},
    });
  });
});

describe('VariablesController', () => {
  function setup() {
    const host = { addController: vi.fn(), requestUpdate: vi.fn() };
    const controller = new VariablesController(host as never);
    controller.hostConnected();
    host.requestUpdate.mockClear();
    const { connection, subscriptions } = mockConnection();
    return { host, controller, hass: hassWith(connection), connection, subscriptions };
  }

  it('is undefined without variables', () => {
    const { controller, hass } = setup();
    controller.update(undefined, hass, STATUS);
    expect(controller.current).toBeUndefined();
  });

  it('fills plain values from View Assist, keeping whole values typed', () => {
    const { controller, hass } = setup();
    controller.update(
      { room: '{va:config.core.name}', label: 'Room {va:mode}', n: 3, gone: '{va:nope}' },
      hass,
      STATUS,
    );
    expect(controller.current).toEqual({
      values: { room: 'Kitchen', label: 'Room normal', n: 3 },
      pending: false,
    });
  });

  it('renders templates with HA, with {va:...} filled first and plain values as variables', async () => {
    const { host, controller, hass, subscriptions } = setup();
    const config = {
      room: '{va:config.core.name}',
      temp: "{{ room }}: {{ states('x') }} {va:mode}",
    };
    controller.update(config, hass, STATUS);
    expect(subscriptions).toHaveLength(1);
    expect(subscriptions[0]!.message).toEqual({
      type: 'render_template',
      template: "{{ room }}: {{ states('x') }} normal",
      variables: { room: 'Kitchen' },
      report_errors: true,
    });
    // Until HA answers, the template is pending (cards using variables wait).
    expect(controller.current).toEqual({ values: { room: 'Kitchen' }, pending: true });
    subscriptions[0]!.send({ result: 'Kitchen: 21 normal' });
    expect(controller.current).toEqual({
      values: { room: 'Kitchen', temp: 'Kitchen: 21 normal' },
      pending: false,
    });
    expect(host.requestUpdate).toHaveBeenCalledTimes(1);
    // The same result again: no new object, no update.
    const current = controller.current;
    subscriptions[0]!.send({ result: 'Kitchen: 21 normal' });
    expect(controller.current).toBe(current);
    expect(host.requestUpdate).toHaveBeenCalledTimes(1);

    // Same inputs: the subscription stays.
    controller.update(config, hass, STATUS);
    expect(subscriptions).toHaveLength(1);
    // A View Assist change in the template: re-subscribed, the last result kept meanwhile.
    controller.update(config, hass, { ...STATUS, mode: 'night' } as VAStatus);
    expect(subscriptions).toHaveLength(2);
    expect(subscriptions[1]!.message.template).toBe("{{ room }}: {{ states('x') }} night");
    await flush();
    expect(subscriptions[0]!.unsubscribe).toHaveBeenCalled();
    expect(controller.current!.values.temp).toBe('Kitchen: 21 normal');
    // A late message from the old subscription is ignored.
    subscriptions[0]!.send({ result: 'old' });
    expect(controller.current!.values.temp).toBe('Kitchen: 21 normal');
    subscriptions[1]!.send({ result: 'Kitchen: 21 night' });
    expect(controller.current!.values.temp).toBe('Kitchen: 21 night');
  });

  it('sends View Assist values in template code as Jinja variables', () => {
    const { controller, hass, subscriptions } = setup();
    controller.update({ n: 2, cams: '{{ {va:cameras} | count + n }}' }, hass, {
      cameras: ['a', 'b'],
    } as unknown as VAStatus);
    expect(subscriptions[0]!.message).toMatchObject({
      template: '{{ _va_0 | count + n }}',
      variables: { n: 2, _va_0: ['a', 'b'] },
    });
  });

  it('treats an error as no value (not pending), ignoring warnings', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { controller, hass, subscriptions } = setup();
    controller.update({ bad: '{{ nope( }}' }, hass, undefined);
    subscriptions[0]!.send({ error: 'undefined name', level: 'WARNING' });
    expect(controller.current!.pending).toBe(true);
    subscriptions[0]!.send({ error: 'TemplateSyntaxError', level: 'ERROR' });
    expect(controller.current).toEqual({ values: {}, pending: false });
    expect(warn).toHaveBeenCalledWith('view-assist-card: variable bad: TemplateSyntaxError');
    expect(controller.errors).toEqual({ bad: 'TemplateSyntaxError' });
    warn.mockRestore();
  });

  it('unsubscribes removed variables and on disconnect, and re-subscribes on reconnect', async () => {
    const { host, controller, hass, subscriptions } = setup();
    controller.update({ a: '{{ 1 }}', b: '{{ 2 }}' }, hass, undefined);
    controller.update({ a: '{{ 1 }}' }, hass, undefined);
    await flush();
    expect(subscriptions[1]!.unsubscribe).toHaveBeenCalled();
    subscriptions[0]!.send({ result: 1 });
    controller.hostDisconnected();
    await flush();
    expect(subscriptions[0]!.unsubscribe).toHaveBeenCalled();
    controller.hostConnected();
    expect(host.requestUpdate).toHaveBeenCalled();
    controller.update({ a: '{{ 1 }}' }, hass, undefined);
    expect(subscriptions).toHaveLength(3);
    // The last value is kept for the first paint.
    expect(controller.current).toEqual({ values: { a: 1 }, pending: false });
  });
});

/** Stand-in for a card built by HA's createCardElement. */
class VarFakeCard extends HTMLElement {
  config?: LovelaceCardConfig;
  setConfig(config: LovelaceCardConfig) {
    this.config = config;
  }
}
customElements.define('var-fake-card', VarFakeCard);

describe('card variables in embedded cards', () => {
  const createCardElement = vi.fn(async (config: LovelaceCardConfig) => {
    const el = document.createElement('var-fake-card') as VarFakeCard;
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
    vi.useRealTimers();
  });

  async function createCard(config: Partial<ViewAssistCardConfig>) {
    const { connection, subscriptions } = mockConnection();
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    card.setConfig({ type: 'custom:view-assist-card', ...config });
    card.hass = hassWith(connection);
    document.body.appendChild(card);
    await card.updateComplete;
    await flush();
    const items = [...card.shadowRoot!.querySelectorAll('va-card-widget-card')] as Updatable[];
    await Promise.all(items.map((item) => item.updateComplete));
    return { card, items, subscriptions };
  }

  const settle = async (card: ViewAssistCard, items: Updatable[]) => {
    await card.updateComplete;
    await Promise.all(items.map((item) => item.updateComplete));
    await flush();
  };

  it('rejects invalid variables in setConfig', () => {
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    expect(() =>
      card.setConfig({ type: 'custom:view-assist-card', variables: { 'a b': 1 } as never }),
    ).toThrow(/"a b" must start/);
  });

  it('fills plain variables straight away', async () => {
    const { items } = await createCard({
      variables: { light: 'light.kitchen' },
      widgets: [{ type: 'card', card: { type: 'tile', entity: '{var:light}' } }] as never,
    });
    expect(createCardElement).toHaveBeenCalledWith({ type: 'tile', entity: 'light.kitchen' });
    expect(items).toHaveLength(1);
  });

  it('waits for a template variable, then builds once and updates in place', async () => {
    const { card, items, subscriptions } = await createCard({
      variables: { temp: "{{ states('sensor.t') }}" },
      widgets: [
        { type: 'card', card: { type: 'tile', name: 'Outside {var:temp}' } },
        { type: 'card', card: { type: 'markdown', content: '{{ no variables here }}' } },
      ] as never,
    });
    // The card without variables builds at once; the other waits for HA's result.
    expect(createCardElement.mock.calls.map(([c]) => c.type)).toEqual(['markdown']);
    subscriptions[0]!.send({ result: '21' });
    await settle(card, items);
    expect(createCardElement).toHaveBeenLastCalledWith({ type: 'tile', name: 'Outside 21' });
    const built = items[0]!.shadowRoot!.querySelector('var-fake-card') as VarFakeCard;
    subscriptions[0]!.send({ result: '22' });
    await settle(card, items);
    // Updated in place: not rebuilt.
    expect(createCardElement).toHaveBeenCalledTimes(2);
    expect(built.config).toEqual({ type: 'tile', name: 'Outside 22' });
    // The markdown card's own template is left for it to render.
    expect(createCardElement.mock.calls[0]![0]).toEqual({
      type: 'markdown',
      content: '{{ no variables here }}',
    });
  });

  it('builds anyway if a template never answers', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { connection } = mockConnection();
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    card.setConfig({
      type: 'custom:view-assist-card',
      variables: { temp: '{{ 1 }}' },
      widgets: [{ type: 'card', card: { type: 'tile', name: 'T {var:temp}' } }] as never,
    });
    card.hass = hassWith(connection);
    document.body.appendChild(card);
    await card.updateComplete;
    const item = card.shadowRoot!.querySelector('va-card-widget-card') as Updatable;
    await item.updateComplete;
    await vi.advanceTimersByTimeAsync(0);
    expect(createCardElement).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(VA_STATUS_WAIT_MS);
    await item.updateComplete;
    await vi.advanceTimersByTimeAsync(0);
    expect(createCardElement).toHaveBeenCalledWith({ type: 'tile', name: 'T ' });
  });

  it('passes variables to the Card Grid cards', async () => {
    const { connection } = mockConnection();
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    card.setConfig({
      type: 'custom:view-assist-card',
      variables: { light: 'light.kitchen' },
      widgets: [{ type: 'card_grid', cards: [{ type: 'tile', entity: '{var:light}' }] }] as never,
    });
    card.hass = hassWith(connection);
    document.body.appendChild(card);
    await card.updateComplete;
    const grid = card.shadowRoot!.querySelector('va-card-widget-card-grid') as Updatable;
    await grid.updateComplete;
    const item = grid.shadowRoot!.querySelector('va-card-widget-card') as Updatable;
    await item.updateComplete;
    await flush();
    expect(createCardElement).toHaveBeenCalledWith({ type: 'tile', entity: 'light.kitchen' });
  });

  it("doesn't re-render other widgets when only the variables change", async () => {
    const { card, subscriptions } = await createCard({
      variables: { temp: '{{ 1 }}' },
      widgets: [{ type: 'clock' }] as never,
    });
    const clock = card.shadowRoot!.querySelector('va-card-widget-clock') as Updatable & {
      render(): unknown;
    };
    const render = vi.spyOn(clock, 'render');
    subscriptions[0]!.send({ result: 5 });
    await card.updateComplete;
    await clock.updateComplete;
    expect(render).not.toHaveBeenCalled();
  });
});

describe('card-wide variables in widget options and Card Grid cards', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    delete window.loadCardHelpers;
  });

  async function render(config: Partial<ViewAssistCardConfig>) {
    const { connection, subscriptions } = mockConnection();
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    card.setConfig({ type: 'custom:view-assist-card', ...config });
    card.hass = hassWith(connection);
    document.body.appendChild(card);
    await card.updateComplete;
    return { card, subscriptions };
  }

  type Widget = Updatable & { config: Record<string, unknown> };
  const widget = (card: ViewAssistCard, tag: string) =>
    card.shadowRoot!.querySelector(tag) as Widget;

  it("fills a widget's own options, with defaults for missing values", async () => {
    const { card, subscriptions } = await render({
      variables: { format: '24', style: '{{ states("input_select.s") }}' },
      widgets: [
        { type: 'clock', time_format: '{var:format}', date_format: '{var:style}' },
      ] as never,
    });
    const clock = widget(card, 'va-card-widget-clock');
    expect(clock.config.time_format).toBe('24');
    // The template has no result yet: the option's default.
    expect(clock.config.date_format).toBe('full');
    const first = clock.config;
    subscriptions[0]!.send({ result: 'short' });
    await card.updateComplete;
    expect(widget(card, 'va-card-widget-clock').config.date_format).toBe('short');
    expect(widget(card, 'va-card-widget-clock').config).not.toBe(first);
  });

  it('checks the filled-in options, showing a warning for a bad value', async () => {
    const { card, subscriptions } = await render({
      variables: { format: '{{ "x" }}' },
      widgets: [{ type: 'clock', time_format: '{var:format}' }] as never,
    });
    subscriptions[0]!.send({ result: 'banana' });
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector('va-card-widget-clock')).toBeNull();
    expect(card.shadowRoot!.querySelector('ha-alert')!.textContent).toContain(
      'time_format must be one of',
    );
  });

  it('uses the same variables in every configuration', async () => {
    const { card } = await render({
      variables: { format: '12' },
      widgets: [{ type: 'clock' }] as never,
      alternates: [
        { name: 'Alt1', devices: [], widgets: [{ type: 'clock', time_format: '{var:format}' }] },
      ] as never,
    });
    setPreviewConfigName('Alt1');
    card.preview = true;
    await card.updateComplete;
    expect(widget(card, 'va-card-widget-clock').config.time_format).toBe('12');
    setPreviewConfigName(undefined);
  });

  it("takes the Card Grid's cards from a variable", async () => {
    const { card, subscriptions } = await render({
      variables: { my_cards: '{{ [{"type": "tile", "entity": "light.a"}] }}' },
      widgets: [{ type: 'card_grid', cards: '{var:my_cards}' }] as never,
    });
    const grid = widget(card, 'va-card-widget-card-grid');
    await grid.updateComplete;
    // Waiting for the template: no empty message.
    expect(grid.shadowRoot!.querySelector('.empty')).toBeNull();
    subscriptions[0]!.send({ result: [{ type: 'tile', entity: 'light.a' }, 'not a card'] });
    await card.updateComplete;
    await grid.updateComplete;
    const items = [...grid.shadowRoot!.querySelectorAll('va-card-widget-card')] as Widget[];
    expect(items.map((item) => item.config.card)).toEqual([{ type: 'tile', entity: 'light.a' }]);
  });
});

describe('variables editor', () => {
  async function openVariables(config: Partial<ViewAssistCardConfig>) {
    const editor = document.createElement('view-assist-card-editor') as ViewAssistCardEditor;
    editor.hass = mockHass();
    editor.setConfig({ type: 'custom:view-assist-card', ...config });
    const changed = vi.fn();
    editor.addEventListener('config-changed', (ev) =>
      changed((ev as CustomEvent<{ config: ViewAssistCardConfig }>).detail.config),
    );
    document.body.appendChild(editor);
    await editor.updateComplete;
    const row = editor.shadowRoot!.querySelector('#row-variables') as HTMLElement;
    const summary = row.textContent;
    row.click();
    await editor.updateComplete;
    const page = editor.shadowRoot!.querySelector(
      '#page-variables va-card-variables-editor',
    ) as Updatable;
    await page.updateComplete;
    return { editor, page, changed, summary };
  }

  afterEach(() => {
    document.body.innerHTML = '';
    vi.useRealTimers();
    localStorage.removeItem(COLLAPSED_KEY);
  });

  it('lists the variables, and shows them in the Card settings row', async () => {
    const { page, summary } = await openVariables({ variables: { room: 'x', temp: '{{ 1 }}' } });
    expect(summary).toContain('{var:room}, {var:temp}');
    expect(page.shadowRoot!.querySelector('.group-title')!.textContent).toBe('Variables');
    const names = [...page.shadowRoot!.querySelectorAll('.variable-name')].map(
      (n) => n.textContent,
    );
    expect(names).toEqual(['{var:room}', '{var:temp}']);
  });

  it('adds, edits and keeps an invalid or repeated name as a draft', async () => {
    const { page, changed } = await openVariables({});
    expect(page.shadowRoot!.querySelector('.empty')).not.toBeNull();
    (page.shadowRoot!.querySelector('.add-variable') as HTMLElement).click();
    await page.updateComplete;
    expect(changed.mock.lastCall![0].variables).toEqual({ variable_1: '' });

    const form = () => page.shadowRoot!.querySelector('.variable ha-form')!;
    const change = async (value: unknown) => {
      form().dispatchEvent(new CustomEvent('value-changed', { detail: { value } }));
      await page.updateComplete;
    };
    await change({ name: 'temp', value: "{{ states('sensor.t') }}" });
    expect(changed.mock.lastCall![0].variables).toEqual({ temp: "{{ states('sensor.t') }}" });

    changed.mockClear();
    await change({ name: 'bad name', value: 'x' });
    expect(changed).not.toHaveBeenCalled();
    expect(page.shadowRoot!.querySelector('.variable ha-alert')!.textContent).toContain(
      'letters, digits and _',
    );
    await change({ name: 'ok', value: 'x' });
    expect(changed.mock.lastCall![0].variables).toEqual({ ok: 'x' });
  });

  it('edits the card-wide variables from any configuration', async () => {
    const { page, changed } = await openVariables({
      variables: { a: 1 },
      alternates: [{ name: 'Alt1' }] as never,
    });
    const form = page.shadowRoot!.querySelector('.variable ha-form')!;
    form.dispatchEvent(
      new CustomEvent('value-changed', { detail: { value: { name: 'a', value: '2' } } }),
    );
    expect(changed.mock.lastCall![0]).toMatchObject({ variables: { a: '2' } });
    expect(changed.mock.lastCall![0].alternates[0].variables).toBeUndefined();
  });

  it('shows each value live: plain, rendered template, errors and missing values', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { connection, subscriptions } = mockConnection();
    const editor = document.createElement('view-assist-card-editor') as ViewAssistCardEditor;
    editor.hass = hassWith(connection);
    editor.setConfig({
      type: 'custom:view-assist-card',
      variables: { room: 'Kitchen', temp: "{{ room }} {{ states('x') }}", va: '{va:mode}' },
    });
    document.body.appendChild(editor);
    await editor.updateComplete;
    (editor.shadowRoot!.querySelector('#row-variables') as HTMLElement).click();
    await editor.updateComplete;
    const page = editor.shadowRoot!.querySelector('va-card-variables-editor') as Updatable;
    await page.updateComplete;
    const results = () =>
      [...page.shadowRoot!.querySelectorAll('.variable')].map((row) =>
        row.querySelector('.result, .result-error')!.textContent!.replace(/\s+/g, ' ').trim(),
      );
    expect(subscriptions[0]!.message).toMatchObject({
      template: "{{ room }} {{ states('x') }}",
      variables: { room: 'Kitchen' },
    });
    expect(results()).toEqual([
      'Value: Kitchen',
      'Rendering…',
      'No value here: View Assist values are only filled in on a View Assist device.',
    ]);
    subscriptions[0]!.send({ result: 'Kitchen 21' });
    await page.updateComplete;
    expect(results()[1]).toBe('Now: Kitchen 21');

    // Typing: "Updating…" until it pauses, then the new template renders.
    const form = page.shadowRoot!.querySelectorAll('.variable ha-form')[1]!;
    form.dispatchEvent(
      new CustomEvent('value-changed', { detail: { value: { name: 'temp', value: '{{ x( }}' } } }),
    );
    await page.updateComplete;
    expect(results()[1]).toBe('Updating…');
    expect(subscriptions).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(PREVIEW_DELAY_MS);
    await page.updateComplete;
    expect(subscriptions).toHaveLength(2);
    subscriptions[1]!.send({ error: 'unexpected end of template', level: 'ERROR' });
    await page.updateComplete;
    expect(results()[1]).toBe('Template error: unexpected end of template');
    vi.useRealTimers();
  });

  it('collapses a live value, remembering it and no longer rendering the template', async () => {
    const { connection, subscriptions } = mockConnection();
    const editor = document.createElement('view-assist-card-editor') as ViewAssistCardEditor;
    editor.hass = hassWith(connection);
    editor.setConfig({ type: 'custom:view-assist-card', variables: { temp: '{{ 1 }}' } });
    document.body.appendChild(editor);
    await editor.updateComplete;
    (editor.shadowRoot!.querySelector('#row-variables') as HTMLElement).click();
    await editor.updateComplete;
    const page = editor.shadowRoot!.querySelector('va-card-variables-editor') as Updatable;
    await page.updateComplete;
    const toggle = () => page.shadowRoot!.querySelector('.preview-toggle') as HTMLElement;
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(toggle().textContent).toContain('Live value');
    expect(subscriptions).toHaveLength(1);

    toggle().click();
    await page.updateComplete;
    await flush();
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(page.shadowRoot!.querySelector('.result')).toBeNull();
    expect(subscriptions[0]!.unsubscribe).toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem(COLLAPSED_KEY)!)).toEqual(['temp']);

    // Remembered when the page opens again.
    document.body.innerHTML = '';
    const again = document.createElement('va-card-variables-editor') as Updatable & {
      hass?: HomeAssistant;
      variables?: unknown;
    };
    again.hass = hassWith(mockConnection().connection);
    again.variables = { temp: '{{ 1 }}' };
    document.body.appendChild(again);
    await again.updateComplete;
    expect(again.shadowRoot!.querySelector('.preview-toggle')!.getAttribute('aria-expanded')).toBe(
      'false',
    );

    (again.shadowRoot!.querySelector('.preview-toggle') as HTMLElement).click();
    await again.updateComplete;
    expect(again.shadowRoot!.querySelector('.result')!.textContent).toContain('Rendering');
    expect(JSON.parse(localStorage.getItem(COLLAPSED_KEY)!)).toEqual([]);
  });

  it('keeps a typed YAML value until its text changes', async () => {
    const { page, changed } = await openVariables({ variables: { n: 3 } });
    const form = page.shadowRoot!.querySelector('.variable ha-form')!;
    form.dispatchEvent(
      new CustomEvent('value-changed', { detail: { value: { name: 'm', value: '3' } } }),
    );
    await page.updateComplete;
    expect(changed.mock.lastCall![0].variables).toEqual({ m: 3 });
  });
});
