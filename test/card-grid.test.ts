import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ViewAssistCardEditor } from '../src/editor/view-assist-card-editor';
import type { ViewAssistCardConfig } from '../src/types/config';
import type { HomeAssistant, LovelaceCardConfig } from '../src/types/ha';
import { flattenFormSections } from '../src/utils/form-sections';
import '../src/view-assist-card';
import type { ViewAssistCard } from '../src/view-assist-card';
import { POLL_INTERVAL_MS } from '../src/viewassist/store';
import type { VAStatus } from '../src/viewassist/types';
import {
  cardGridLayout,
  cardGridShape,
  cardGridWidget,
  cardList,
  type CardGridWidgetConfig,
} from '../src/widgets/card-grid';
import { mockHass } from './helpers';

type Updatable = HTMLElement & { updateComplete: Promise<boolean> };

/** Stand-in for a card built by HA's createCardElement. */
class FakeCard extends HTMLElement {
  config?: LovelaceCardConfig;
  hass?: HomeAssistant;
  preview = false;
  setConfig(config: LovelaceCardConfig) {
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

const CARDS = [{ type: 'tile', entity: 'light.a' }, { type: 'markdown' }, { type: 'tile' }];

async function createCard(widget: Partial<CardGridWidgetConfig>, preview = false) {
  const card = document.createElement('view-assist-card') as ViewAssistCard;
  card.setConfig({
    type: 'custom:view-assist-card',
    widgets: [{ type: 'card_grid', ...widget }] as never,
  });
  card.hass = mockHass();
  card.preview = preview;
  document.body.appendChild(card);
  await card.updateComplete;
  const grid = card.shadowRoot!.querySelector('va-card-widget-card-grid') as Updatable;
  await grid.updateComplete;
  const items = [...grid.shadowRoot!.querySelectorAll('va-card-widget-card')] as Updatable[];
  await flush();
  await Promise.all(items.map((item) => item.updateComplete));
  return { card, grid, items };
}

describe('card grid widget', () => {
  it('lays its cards out as embedded card items, in order, passing hass on', async () => {
    const { card, grid, items } = await createCard({ cards: CARDS });
    expect(items).toHaveLength(3);
    expect(createCardElement.mock.calls.map(([config]) => config)).toEqual(CARDS);
    const built = items.map((item) => item.shadowRoot!.querySelector('fake-ha-card') as FakeCard);
    expect(built.every((el) => el.hass === card.hass)).toBe(true);
    // A new hass reaches every card (they filter it themselves).
    const hass = mockHass();
    card.hass = hass;
    await card.updateComplete;
    await grid.updateComplete;
    await Promise.all(items.map((item) => item.updateComplete));
    expect(built.every((el) => el.hass === hass)).toBe(true);
  });

  it('defaults to an automatic layout, centred, cards in the middle, no background', async () => {
    const { grid, items } = await createCard({ cards: CARDS });
    const row = grid.shadowRoot!.querySelector('.grid') as HTMLElement;
    // 3 cards: one row of 3, two half-columns each.
    expect(row.style.gridTemplateColumns).toBe('repeat(6, minmax(0, 1fr))');
    expect(items.map((item) => item.style.gridColumn)).toEqual([
      '1 / span 2',
      '3 / span 2',
      '5 / span 2',
    ]);
    expect(grid.shadowRoot!.querySelector('.scroller')!.className).toBe('scroller middle');
    expect(grid.shadowRoot!.querySelector('.surface')).toBeNull();
    expect(cardGridWidget.defaults).toEqual({
      align: 'center',
      card_vertical_align: 'middle',
      transparency: 100,
      card_transparency: 0,
      max_size: false,
    });
    // Filling its box, the cards sit in the middle (scrolling from the top when they overflow),
    // or at the top / bottom.
    const css = String(
      (customElements.get('va-card-widget-card-grid') as unknown as { styles: unknown[] })
        .styles[2],
    );
    expect(css).toMatch(/\.scroller \{[^}]*justify-content: safe center;/);
    expect(css).toMatch(/\.scroller\.top \{\s*justify-content: flex-start;/);
    expect(css).toMatch(/\.scroller\.bottom \{\s*justify-content: safe flex-end;/);
  });

  it('caps 2 columns at 40% and 1 at 50% of the width, centred or at the side set', async () => {
    const two = await createCard({ cards: CARDS.slice(0, 2) });
    const row = two.grid.shadowRoot!.querySelector('.grid') as HTMLElement;
    expect(row.style.gridTemplateColumns).toBe('repeat(10, minmax(0, 1fr))');
    expect(two.items.map((item) => item.style.gridColumn)).toEqual(['2 / span 4', '6 / span 4']);
    document.body.innerHTML = '';
    const one = await createCard({ cards: CARDS.slice(0, 1), align: 'right' });
    const oneRow = one.grid.shadowRoot!.querySelector('.grid') as HTMLElement;
    expect(oneRow.style.gridTemplateColumns).toBe('repeat(4, minmax(0, 1fr))');
    expect(one.items[0]!.style.gridColumn).toBe('3 / span 2');
    document.body.innerHTML = '';
    const left = await createCard({ cards: CARDS.slice(0, 2), align: 'left' });
    expect(left.items.map((item) => item.style.gridColumn)).toEqual(['1 / span 4', '5 / span 4']);
  });

  it('lets the cards fill the width with max_size, at their own height, in the same arrangement', async () => {
    const two = await createCard({ cards: CARDS.slice(0, 2), max_size: true });
    const row = two.grid.shadowRoot!.querySelector('.grid') as HTMLElement;
    expect(row.style.gridTemplateColumns).toBe('repeat(4, minmax(0, 1fr))');
    // Rows aren't stretched: each card keeps its height (aspect ratio), as without max_size.
    expect(row.style.gridTemplateRows).toBe('');
    // Still narrowed when width-driven cards would run off the bottom.
    const scroller = two.grid.shadowRoot!.querySelector('.scroller') as HTMLElement;
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 408 });
    Object.defineProperty(row, 'offsetHeight', {
      configurable: true,
      get: () => 6 * (parseFloat(row.style.width) || 100),
    });
    (two.grid as unknown as { _fit(): void })._fit();
    expect(parseFloat(row.style.width)).toBeLessThanOrEqual(66.7);
    expect(two.items.map((item) => item.style.gridColumn)).toEqual(['1 / span 2', '3 / span 2']);
    document.body.innerHTML = '';
    const one = await createCard({ cards: CARDS.slice(0, 1), max_size: true });
    expect(one.items[0]!.style.gridColumn).toBe('1 / span 2');
    document.body.innerHTML = '';
    const three = await createCard({ cards: CARDS.slice(0, 3), max_size: true });
    expect(three.items.map((item) => item.style.gridColumn)).toEqual([
      '1 / span 2',
      '3 / span 2',
      '5 / span 2',
    ]);
  });

  it('narrows the cards until their rows fit the box, unless that does not help', async () => {
    const { grid } = await createCard({ cards: CARDS.slice(0, 2) });
    const row = grid.shadowRoot!.querySelector('.grid') as HTMLElement;
    const scroller = grid.shadowRoot!.querySelector('.scroller') as HTMLElement;
    expect(row.style.marginLeft).toBe('auto');
    expect(row.style.marginRight).toBe('auto');
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 408 });
    const fit = () => (grid as unknown as { _fit(): void })._fit();
    // Width-driven cards (as buttons): 600px tall at full width, 400px of room.
    Object.defineProperty(row, 'offsetHeight', {
      configurable: true,
      get: () => 6 * (parseFloat(row.style.width) || 100),
    });
    fit();
    const width = parseFloat(row.style.width);
    expect(width).toBeGreaterThan(60);
    expect(width).toBeLessThanOrEqual(66.7);
    // Room enough again: full width.
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 1000 });
    fit();
    expect(row.style.width).toBe('');
    // Capped heights (HA's camera player): no shorter until much narrower, still narrowed to fit.
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 408 });
    Object.defineProperty(row, 'offsetHeight', {
      configurable: true,
      get: () => Math.min(500, 6 * (parseFloat(row.style.width) || 100)),
    });
    fit();
    expect(parseFloat(row.style.width)).toBeGreaterThan(66);
    expect(parseFloat(row.style.width)).toBeLessThanOrEqual(66.7);
    // Fixed-height cards: narrowing doesn't help, so the full width stays (and it scrolls).
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 408 });
    Object.defineProperty(row, 'offsetHeight', { configurable: true, get: () => 600 });
    fit();
    expect(row.style.width).toBe('');
  });

  it('places a shorter row centred, or at the side set', async () => {
    const FIVE = [...CARDS, { type: 'button' }, { type: 'button' }];
    const centred = await createCard({ cards: FIVE });
    // 5 cards: 3 above 2, the 2 offset by half a card.
    const row = centred.grid.shadowRoot!.querySelector('.grid') as HTMLElement;
    expect(row.style.gridTemplateColumns).toBe('repeat(6, minmax(0, 1fr))');
    expect(centred.items.map((item) => [item.style.gridRow, item.style.gridColumn])).toEqual([
      ['1', '1 / span 2'],
      ['1', '3 / span 2'],
      ['1', '5 / span 2'],
      ['2', '2 / span 2'],
      ['2', '4 / span 2'],
    ]);
    document.body.innerHTML = '';
    const right = await createCard({ cards: FIVE, align: 'right' });
    expect(right.items.slice(3).map((item) => item.style.gridColumn)).toEqual([
      '3 / span 2',
      '5 / span 2',
    ]);
    document.body.innerHTML = '';
    const left = await createCard({ cards: FIVE, align: 'left' });
    expect(left.items.slice(3).map((item) => item.style.gridColumn)).toEqual([
      '1 / span 2',
      '3 / span 2',
    ]);
    const css = String(
      (customElements.get('va-card-widget-card-grid') as unknown as { styles: unknown[] })
        .styles[2],
    );
    expect(css).toMatch(/\.grid \{[^}]*display: grid;[^}]*align-items: start;/);
    expect(css).toMatch(/\.grid > va-card-widget-card \{[^}]*--va-item-height: auto;/);
  });

  it('keeps the built cards when other options change', async () => {
    const { card, grid } = await createCard({ cards: CARDS });
    expect(createCardElement).toHaveBeenCalledTimes(3);
    card.setConfig({
      type: 'custom:view-assist-card',
      widgets: [
        { type: 'card_grid', cards: [...CARDS, { type: 'button' }], align: 'left' },
      ] as never,
    });
    await card.updateComplete;
    const next = card.shadowRoot!.querySelector('va-card-widget-card-grid') as Updatable;
    await next.updateComplete;
    await flush();
    // The same widget element: only the added card is built.
    expect(next).toBe(grid);
    expect(createCardElement).toHaveBeenCalledTimes(4);
  });

  it('draws a background below 100% transparency, solid enough for theme text up to 50%', async () => {
    const { grid } = await createCard({ cards: CARDS, transparency: 20 });
    const root = grid.shadowRoot!.querySelector('.cards') as HTMLElement;
    expect(root.classList.contains('surface')).toBe(true);
    expect(root.classList.contains('solid')).toBe(true);
    expect(root.style.getPropertyValue('--surface-background')).toContain('80%');
    expect(grid.shadowRoot!.querySelector('.title')).toBeNull();
    document.body.innerHTML = '';
    const faint = await createCard({ cards: CARDS, transparency: 70 });
    const faintRoot = faint.grid.shadowRoot!.querySelector('.cards')!;
    expect(faintRoot.classList.contains('surface')).toBe(true);
    expect(faintRoot.classList.contains('solid')).toBe(false);
  });

  it("sets each card's transparency, and where the cards sit in the box", async () => {
    const { card, grid, items } = await createCard({
      cards: CARDS,
      card_transparency: 40,
      card_vertical_align: 'bottom',
    });
    expect(grid.shadowRoot!.querySelector('.scroller')!.classList.contains('bottom')).toBe(true);
    expect(items.map((item) => item.style.getPropertyValue('--ha-card-background'))).toEqual(
      Array(3).fill('color-mix(in srgb, var(--va-card-base-background) 60%, transparent)'),
    );
    // A new card transparency restyles the cards without rebuilding them.
    createCardElement.mockClear();
    card.setConfig({
      type: 'custom:view-assist-card',
      widgets: [{ type: 'card_grid', cards: CARDS, card_transparency: 0 }] as never,
    });
    await card.updateComplete;
    await grid.updateComplete;
    await Promise.all(items.map((item) => item.updateComplete));
    await flush();
    expect(createCardElement).not.toHaveBeenCalled();
    expect(items[0].style.getPropertyValue('--ha-card-background')).toBe('');
  });

  it('says there are no cards to show, and in the editor preview where to add them', async () => {
    const { grid } = await createCard({});
    const empty = grid.shadowRoot!.querySelector('.empty')!;
    expect(empty.textContent).toContain('No cards to show');
    expect(empty.querySelector('.hint')).toBeNull();
    document.body.innerHTML = '';
    const preview = await createCard({ cards: [] }, true);
    expect(preview.grid.shadowRoot!.querySelector('.empty .hint')!.textContent).toContain(
      'Cards panel',
    );
  });

  it('validates its options', () => {
    const validate = (config: Partial<CardGridWidgetConfig>) => () =>
      cardGridWidget.validate!({ type: 'card_grid', ...config });
    expect(validate({ cards: CARDS })).not.toThrow();
    expect(validate({ card_vertical_align: 'middle', card_transparency: 30 })).not.toThrow();
    // The old column count is ignored (and dropped by normalize).
    expect(validate({ columns: 0 } as never)).not.toThrow();
    expect(validate({ align: 'middle' as never })).toThrow(/align must be one of/);
    expect(validate({ card_vertical_align: 'center' as never })).toThrow(
      /card_vertical_align must be one of top, middle, bottom/,
    );
    expect(validate({ card_transparency: 120 })).toThrow(/card_transparency must be a number/);
    expect(validate({ max_size: true })).not.toThrow();
    expect(validate({ max_size: 'yes' as never })).toThrow(/max_size must be true or false/);
    expect(validate({ cards: {} as never })).toThrow(/cards must be a list/);
    expect(validate({ cards: [{ entity: 'x' }] as never })).toThrow(/cards\[0\] must be a card/);
    expect(validate({ transparency: 120 })).toThrow(/transparency/);
  });

  it('drops the removed mode, title, background switch and columns', () => {
    expect(
      cardGridWidget.normalize!({
        type: 'card_grid',
        layout: 'panel',
        title: 'x',
        show_background: true,
        columns: 4,
        transparency: 40,
        cards: [],
      } as never),
    ).toEqual({ type: 'card_grid', transparency: 40 });
  });

  it('has alignment in Layout and Positioning; card alignment and transparencies in Style', () => {
    const t = (key: string) => key;
    const schema = cardGridWidget.schema(t, { type: 'card_grid' }, t);
    const names = (section: string) =>
      flattenFormSections(
        schema.filter((s) => (s as { name?: string }).name === section) as never,
      ).map((field) => field.name);
    expect(names('layout')).toEqual(['align']);
    expect(names('style')).toEqual([
      'card_vertical_align',
      'max_size',
      'transparency',
      'card_transparency',
    ]);
    expect(schema.map((s) => (s as { name?: string }).name)).toEqual(['layout', 'style']);
    expect(cardGridWidget.describe!((key) => key, { type: 'card_grid', cards: CARDS })).toBe(
      'summary',
    );
  });
});

describe('card grid cards from a View Assist value', () => {
  const VA_CARDS = '{va:config.dashboard.grid_cards}';
  const statusWith = (cards: unknown): VAStatus => ({
    entity_id: 'sensor.kitchen_va',
    config: { dashboard: { grid_cards: cards } } as never,
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  });
  afterEach(() => {
    window.viewassist = undefined;
    window.localStorage.removeItem('view_assist_status');
    vi.useRealTimers();
  });

  it('reads the list, or a single card, from the device; other entries are left out', () => {
    expect(cardList(VA_CARDS, statusWith(CARDS))).toEqual(CARDS);
    expect(cardList(VA_CARDS, statusWith({ type: 'markdown' }))).toEqual([{ type: 'markdown' }]);
    expect(cardList(VA_CARDS, statusWith([CARDS[0], 'x', { entity: 'y' }, null]))).toEqual([
      CARDS[0],
    ]);
    expect(cardList(VA_CARDS, statusWith(undefined))).toEqual([]);
    expect(cardList(VA_CARDS, undefined)).toEqual([]);
    expect(cardList('lights', statusWith(CARDS))).toEqual([]);
    expect(cardList(CARDS, undefined)).toEqual(CARDS);
  });

  it('is accepted by setConfig; other text is not', () => {
    const validate = (cards: unknown) => () =>
      cardGridWidget.validate!({ type: 'card_grid', cards: cards as never });
    expect(validate(VA_CARDS)).not.toThrow();
    expect(validate('{var:my_cards}')).not.toThrow();
    expect(validate('lights')).toThrow(
      /cards must be a list of cards, or a \{va:\.\.\.\} or \{var:\.\.\.\} value/,
    );
    expect(validate('{va:a} and more')).toThrow(/cards must be a list/);
  });

  it("shows the device's cards and follows changes, keeping the unchanged ones", async () => {
    window.viewassist = { config: statusWith(CARDS.slice(0, 2)) };
    const { card, grid, items } = await createCard({ cards: VA_CARDS });
    expect(items).toHaveLength(2);
    expect(createCardElement.mock.calls.map(([config]) => config)).toEqual(CARDS.slice(0, 2));

    window.viewassist = { config: statusWith(CARDS) };
    vi.advanceTimersByTime(POLL_INTERVAL_MS);
    await card.updateComplete;
    await grid.updateComplete;
    await flush();
    expect(grid.shadowRoot!.querySelectorAll('va-card-widget-card')).toHaveLength(3);
    // Only the new card is built.
    expect(createCardElement).toHaveBeenCalledTimes(3);
    expect(createCardElement).toHaveBeenLastCalledWith(CARDS[2]);
  });

  it('draws nothing on a device until its status arrives, then the cards', async () => {
    window.localStorage.setItem('view_assist_status', 'registered');
    const { card, grid } = await createCard({ cards: VA_CARDS });
    expect(grid.shadowRoot!.querySelector('.empty')).toBeNull();
    expect(grid.shadowRoot!.querySelector('va-card-widget-card')).toBeNull();
    window.viewassist = { config: statusWith(CARDS) };
    vi.advanceTimersByTime(POLL_INTERVAL_MS);
    await card.updateComplete;
    await grid.updateComplete;
    expect(grid.shadowRoot!.querySelectorAll('va-card-widget-card')).toHaveLength(3);
    document.body.innerHTML = '';
    // Off a device (and with no value there) it says there are no cards.
    window.localStorage.removeItem('view_assist_status');
    window.viewassist = undefined;
    const off = await createCard({ cards: VA_CARDS });
    expect(off.grid.shadowRoot!.querySelector('.empty')).not.toBeNull();
  });
});

describe('card grid editor', () => {
  async function openGridEditor(widget: Partial<CardGridWidgetConfig> = {}) {
    const editor = document.createElement('view-assist-card-editor') as ViewAssistCardEditor;
    editor.hass = mockHass();
    editor.lovelace = { config: { views: [] } };
    editor.setConfig({
      type: 'custom:view-assist-card',
      widgets: [{ type: 'card_grid', ...widget }] as never,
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
    const cards = widgetEditor.shadowRoot!.querySelector('va-card-card-grid-editor') as Updatable;
    await cards.updateComplete;
    return { editor, widgetEditor, cards, changed };
  }

  /** Re-render after the editor stored a change, as HA would hand the config back. */
  async function settle(editor: ViewAssistCardEditor, cards: Updatable) {
    await editor.updateComplete;
    const widgetEditor = editor.shadowRoot!.querySelector('va-card-widget-editor') as Updatable;
    await widgetEditor.updateComplete;
    await cards.updateComplete;
  }

  const savedCards = (changed: ReturnType<typeof vi.fn>) =>
    (changed.mock.lastCall![0] as ViewAssistCardConfig).widgets![0].cards;

  it('shows a Cards panel listing the cards, after the widget options', async () => {
    const { widgetEditor, cards } = await openGridEditor({ cards: CARDS });
    const panels = [...widgetEditor.shadowRoot!.querySelectorAll('.group')].map((g) =>
      g.getAttribute('data-section'),
    );
    expect(panels.at(-1)).toBe('editor');
    expect(
      widgetEditor.shadowRoot!.querySelector('[data-section="editor"] .group-title')!.textContent,
    ).toContain('Cards');
    const list = cards.shadowRoot!.querySelector('va-card-item-list') as unknown as {
      items: { name: string }[];
    };
    expect(list.items.map((item) => item.name)).toEqual(['tile', 'markdown', 'tile']);
  });

  it("adds a card from HA's card picker and opens its editor", async () => {
    const { editor, cards, changed } = await openGridEditor({ cards: [CARDS[0]] });
    const haConfig = vi.fn();
    editor.addEventListener('config-changed', haConfig);
    (cards.shadowRoot!.querySelector('.add-card') as HTMLElement).click();
    cards
      .shadowRoot!.querySelector('va-card-picker-dialog')!
      .dispatchEvent(new CustomEvent('card-picked', { detail: { config: { type: 'markdown' } } }));
    expect(savedCards(changed)).toEqual([CARDS[0], { type: 'markdown' }]);
    await settle(editor, cards);
    const cardEditor = cards.shadowRoot!.querySelector(
      'hui-card-element-editor',
    ) as FakeElementEditor;
    expect(cardEditor.value).toEqual({ type: 'markdown' });
    expect(cards.shadowRoot!.querySelector('.card-title')!.textContent).toContain('Card 2');

    // HA's card editor changes the open card; its own event doesn't reach HA.
    haConfig.mockClear();
    cardEditor.dispatchEvent(
      new CustomEvent('config-changed', {
        detail: { config: { type: 'markdown', content: 'Hi' } },
        bubbles: true,
        composed: true,
      }),
    );
    expect(savedCards(changed)).toEqual([CARDS[0], { type: 'markdown', content: 'Hi' }]);
    expect(haConfig.mock.calls.map(([ev]) => (ev as CustomEvent).detail.config.type)).toEqual([
      'custom:view-assist-card',
    ]);

    // Back to the list, still in the widget's editor.
    await settle(editor, cards);
    (cards.shadowRoot!.querySelector('.back') as HTMLElement).click();
    await cards.updateComplete;
    expect(cards.shadowRoot!.querySelector('va-card-item-list')).not.toBeNull();
    expect(editor.shadowRoot!.querySelector('va-card-widget-editor')).not.toBeNull();
  });

  it("changes an open card's type from the picker", async () => {
    const { editor, cards, changed } = await openGridEditor({ cards: CARDS });
    cards
      .shadowRoot!.querySelector('va-card-item-list')!
      .dispatchEvent(new CustomEvent('item-edit', { detail: { index: 1 } }));
    await cards.updateComplete;
    (cards.shadowRoot!.querySelector('.change-type') as HTMLElement).click();
    cards
      .shadowRoot!.querySelector('va-card-picker-dialog')!
      .dispatchEvent(new CustomEvent('card-picked', { detail: { config: { type: 'button' } } }));
    expect(savedCards(changed)).toEqual([CARDS[0], { type: 'button' }, CARDS[2]]);
    await settle(editor, cards);
  });

  it('reorders cards, and asks before removing one', async () => {
    const { cards, changed } = await openGridEditor({ cards: CARDS });
    const list = cards.shadowRoot!.querySelector('va-card-item-list')!;
    list.dispatchEvent(new CustomEvent('item-moved', { detail: { from: 0, to: 1 } }));
    expect(savedCards(changed)).toEqual([CARDS[1], CARDS[0], CARDS[2]]);

    const confirm = cards.shadowRoot!.querySelector('va-card-confirm-dialog') as unknown as {
      ask: (options: { title: string }) => Promise<boolean>;
    };
    const ask = vi.spyOn(confirm, 'ask').mockResolvedValue(true);
    list.dispatchEvent(new CustomEvent('item-removed', { detail: { index: 2 } }));
    await flush();
    expect(ask.mock.calls[0][0].title).toBe('Remove card 3?');
    expect(savedCards(changed)).toEqual([CARDS[0], CARDS[1]]);
  });

  it('shows where {va:...} cards come from instead of the list, and can switch to a list', async () => {
    const VA_CARDS = '{va:config.dashboard.grid_cards}';
    const { cards, changed } = await openGridEditor({ cards: VA_CARDS });
    expect(cards.shadowRoot!.querySelector('va-card-item-list')).toBeNull();
    expect(cards.shadowRoot!.querySelector('.add-card')).toBeNull();
    expect(cards.shadowRoot!.querySelector('.from-va')!.textContent).toContain(VA_CARDS);
    expect(
      cardGridWidget.describe!((key, values) => `${key} ${values?.value}`, {
        type: 'card_grid',
        cards: VA_CARDS,
      }),
    ).toBe(`summary_va ${VA_CARDS}`);

    const confirm = cards.shadowRoot!.querySelector('va-card-confirm-dialog') as unknown as {
      ask: () => Promise<boolean>;
    };
    const ask = vi.spyOn(confirm, 'ask').mockResolvedValue(false);
    (cards.shadowRoot!.querySelector('.use-list') as HTMLElement).click();
    await flush();
    expect(ask).toHaveBeenCalledOnce();
    expect(changed).not.toHaveBeenCalled();
    ask.mockResolvedValue(true);
    (cards.shadowRoot!.querySelector('.use-list') as HTMLElement).click();
    await flush();
    // An empty list isn't saved: the widget is back to having no cards.
    expect((changed.mock.lastCall![0] as ViewAssistCardConfig).widgets![0]).toEqual({
      type: 'card_grid',
    });
  });

  it('saves the widget options without defaults', async () => {
    const { widgetEditor, changed } = await openGridEditor({ cards: CARDS });
    const form = widgetEditor.shadowRoot!.querySelector('[data-section="style"] ha-form')!;
    form.dispatchEvent(
      new CustomEvent('value-changed', {
        detail: {
          value: {
            ...cardGridWidget.defaults,
            type: 'card_grid',
            cards: CARDS,
            card_vertical_align: 'top',
          },
        },
      }),
    );
    expect((changed.mock.lastCall![0] as ViewAssistCardConfig).widgets![0]).toEqual({
      type: 'card_grid',
      cards: CARDS,
      card_vertical_align: 'top',
    });
  });
});

describe('cardGridLayout', () => {
  const rows = (count: number, shape?: Parameters<typeof cardGridLayout>[1]) =>
    cardGridLayout(count, shape).rows.join(',');

  it('arranges cards as symmetrically as it can, wider than tall', () => {
    expect(cardGridLayout(0)).toEqual({ columns: 1, rows: [], tracks: 4, span: 2 });
    expect(Array.from({ length: 16 }, (_, i) => `${i + 1}:${rows(i + 1)}`).join(' ')).toBe(
      '1:1 2:2 3:3 4:2,2 5:3,2 6:3,3 7:2,3,2 8:4,4 9:3,3,3 10:5,5 11:4,3,4 12:4,4,4 ' +
        '13:4,3,3,3 14:3,4,4,3 15:5,5,5 16:4,4,4,4',
    );
    expect(cardGridLayout(7)).toEqual({ columns: 3, rows: [2, 3, 2], tracks: 6, span: 2 });
    expect(cardGridLayout(10)).toEqual({ columns: 5, rows: [5, 5], tracks: 10, span: 2 });
  });

  it('turns it on its side in a portrait box, and never uses more columns than fit', () => {
    const portrait = { maxColumns: 6, portrait: true };
    expect(rows(3, portrait)).toBe('1,1,1');
    expect(rows(5, portrait)).toBe('2,1,2');
    expect(rows(8, portrait)).toBe('2,2,2,2');
    expect(rows(8, { maxColumns: 3, portrait: false })).toBe('3,2,3');
    expect(rows(20, { maxColumns: 6, portrait: false })).toBe('5,5,5,5');
  });

  it('caps 2 columns at 40% each and 1 at 50%, where 3 would fit', () => {
    const grid = ({ tracks, span }: { tracks: number; span: number }) => ({ tracks, span });
    expect(grid(cardGridLayout(2))).toEqual({ tracks: 10, span: 4 });
    expect(grid(cardGridLayout(4))).toEqual({ tracks: 10, span: 4 });
    expect(cardGridLayout(3, { maxColumns: 6, portrait: true })).toEqual({
      columns: 1,
      rows: [1, 1, 1],
      tracks: 4,
      span: 2,
    });
    // Only 2 (or 1) fit: they share the width.
    expect(grid(cardGridLayout(2, { maxColumns: 2, portrait: false }))).toEqual({
      tracks: 4,
      span: 2,
    });
    expect(grid(cardGridLayout(1, { maxColumns: 1, portrait: false }))).toEqual({
      tracks: 2,
      span: 2,
    });
  });

  it('does not cap 1 or 2 columns when uncapped (max_size), keeping the arrangement', () => {
    expect(cardGridLayout(2, undefined, false)).toEqual({
      columns: 2,
      rows: [2],
      tracks: 4,
      span: 2,
    });
    expect(cardGridLayout(1, undefined, false)).toEqual({
      columns: 1,
      rows: [1],
      tracks: 2,
      span: 2,
    });
    expect(cardGridLayout(7, undefined, false)).toEqual(cardGridLayout(7));
  });

  it('measures how many cards fit across and whether the box is portrait', () => {
    expect(cardGridShape(1280, 720)).toEqual({ maxColumns: 6, portrait: false });
    expect(cardGridShape(400, 700)).toEqual({ maxColumns: 2, portrait: true });
    expect(cardGridShape(100, 50)).toEqual({ maxColumns: 1, portrait: false });
  });
});
