import { afterEach, describe, expect, it, vi } from 'vitest';
import '../src/view-assist-card';
import type { ViewAssistCard } from '../src/view-assist-card';
import type { HomeAssistant } from '../src/types/ha';
import { clearTodoCache, todoPages, type TodoItem } from '../src/utils/todo';
import { todoWidget } from '../src/widgets/todo';
import { POLL_INTERVAL_MS } from '../src/viewassist/store';
import { flattenFormSections } from '../src/utils/form-sections';
import { mockEntity, mockHass } from './helpers';

type Updatable = HTMLElement & { updateComplete: Promise<boolean> };

const item = (uid: string, status: TodoItem['status'] = 'needs_action'): TodoItem => ({
  uid,
  summary: `Item ${uid}`,
  status,
});

/** A hass whose `todo/item/subscribe` messages are sent by the test with `send`. */
function todoHass({ features = 15, state = '2', name = 'Shopping list' } = {}) {
  const hass = mockHass([
    mockEntity('todo.shopping', state, { friendly_name: name, supported_features: features }),
  ]);
  const callbacks: ((message: { items: TodoItem[] }) => void)[] = [];
  const unsubscribe = vi.fn();
  const subscribeMessage = vi.fn(
    (callback: (message: { items: TodoItem[] }) => void, _message: unknown) => {
      callbacks.push(callback);
      return Promise.resolve(unsubscribe);
    },
  );
  hass.connection = { subscribeMessage } as unknown as HomeAssistant['connection'];
  const send = (items: TodoItem[]) => callbacks.forEach((callback) => callback({ items }));
  return { hass, subscribeMessage, unsubscribe, send };
}

async function createCard(
  hass: HomeAssistant,
  options: Record<string, unknown> = {},
  { preview = false, list = 'todo.shopping' as string | null } = {},
) {
  // The list comes from the View Assist device status; null: not a View Assist device.
  window.viewassist = list === null ? undefined : { config: { list } };
  const card = document.createElement('view-assist-card') as ViewAssistCard;
  card.setConfig({
    type: 'custom:view-assist-card',
    layout: { type: 'grid', columns: 1, rows: 1 },
    widgets: [{ type: 'todo', ...options }],
  });
  card.hass = hass;
  card.preview = preview;
  document.body.appendChild(card);
  await card.updateComplete;
  const el = card.shadowRoot!.querySelector('va-card-widget-todo') as Updatable;
  await el.updateComplete;
  return { card, el };
}

const settle = async (el: Updatable) => {
  await Promise.resolve();
  await el.updateComplete;
  await el.updateComplete;
};

const summaries = (el: HTMLElement) =>
  [...el.shadowRoot!.querySelectorAll('.item .summary')].map((n) => n.textContent!.trim());
const q = (el: HTMLElement, selector: string) =>
  el.shadowRoot!.querySelector(selector) as HTMLElement | null;

afterEach(() => {
  document.body.innerHTML = '';
  clearTodoCache();
  vi.restoreAllMocks();
  vi.useRealTimers();
  window.viewassist = undefined;
  localStorage.clear();
});

describe('todoPages', () => {
  it('uses one column while the items fit', () => {
    // Rows keep their own height (from the top) until the column is full.
    expect(todoPages(3, 5, 2)).toEqual({ columns: 1, rows: 5, perPage: 5, pages: 1, fill: false });
    expect(todoPages(5, 5, 2)).toMatchObject({ columns: 1, pages: 1, fill: true });
  });

  it('wraps into a second column, then pages, giving only one cell to the controls', () => {
    expect(todoPages(8, 5, 2)).toEqual({ columns: 2, rows: 5, perPage: 10, pages: 1, fill: true });
    // Every row is kept: 5 in the first column, 4 + the controls in the second.
    expect(todoPages(11, 5, 2)).toEqual({ columns: 2, rows: 5, perPage: 9, pages: 2, fill: true });
    expect(todoPages(28, 5, 2)).toMatchObject({ perPage: 9, pages: 4 });
  });

  it('uses only as many of three columns as the items need', () => {
    expect(todoPages(8, 5, 3)).toEqual({ columns: 2, rows: 5, perPage: 10, pages: 1, fill: true });
    expect(todoPages(13, 5, 3)).toEqual({ columns: 3, rows: 5, perPage: 15, pages: 1, fill: true });
    expect(todoPages(16, 5, 3)).toEqual({ columns: 3, rows: 5, perPage: 14, pages: 2, fill: true });
    // Never more than three.
    expect(todoPages(40, 5, 6)).toMatchObject({ columns: 3, perPage: 14 });
  });

  it('pages a single column when two do not fit the width', () => {
    expect(todoPages(8, 5, 1)).toEqual({ columns: 1, rows: 5, perPage: 4, pages: 2, fill: true });
  });

  it('always shows at least one row and one item', () => {
    expect(todoPages(3, 0, 2)).toMatchObject({ rows: 1, perPage: 1, pages: 3 });
    expect(todoPages(3, 0, 1)).toMatchObject({ rows: 1, perPage: 1, pages: 3 });
  });
});

describe('todo widget', () => {
  it("says when the device's list is missing", async () => {
    const { hass } = todoHass();
    const { el } = await createCard(hass, {}, { list: 'todo.missing' });
    expect(q(el, 'ha-alert')!.textContent).toContain('todo.missing');
  });

  describe('reading the device list', () => {
    const jobsHass = () => {
      const setup = todoHass();
      setup.hass.states['todo.jobs'] = mockEntity('todo.jobs', '1', {
        friendly_name: 'Jobs',
        supported_features: 15,
      });
      return setup;
    };

    it('uses the live list on any update, before the shared watcher catches up', async () => {
      vi.useFakeTimers();
      const { hass, subscribeMessage } = jobsHass();
      const { card, el } = await createCard(hass);
      expect(q(el, '.title')!.textContent).toBe('Shopping list');

      // VA has the new list, but the 1 s watcher hasn't run: an unrelated HA update draws it.
      window.viewassist = { config: { list: 'todo.jobs' } };
      card.hass = { ...hass, states: { ...hass.states } };
      await settle(el);
      expect(q(el, '.title')!.textContent).toBe('Jobs');
      expect(subscribeMessage.mock.lastCall![1]).toMatchObject({ entity_id: 'todo.jobs' });
    });

    it('reads the list again when re-attached, before showing it', async () => {
      const { hass, subscribeMessage } = jobsHass();
      const { card, el } = await createCard(hass);
      card.remove();
      window.viewassist = { config: { list: 'todo.jobs' } };
      document.body.appendChild(card);
      await settle(el);
      expect(q(el, '.title')!.textContent).toBe('Jobs');
      // Only the lists actually shown were subscribed: never the previous one again.
      expect(
        subscribeMessage.mock.calls.map((call) => (call[1] as { entity_id: string }).entity_id),
      ).toEqual(['todo.shopping', 'todo.jobs']);
    });

    it('ignores a late message from the list it has left', async () => {
      vi.useFakeTimers();
      const { hass, subscribeMessage } = jobsHass();
      const { el } = await createCard(hass);
      window.viewassist = { config: { list: 'todo.jobs' } };
      vi.advanceTimersByTime(POLL_INTERVAL_MS);
      await settle(el);
      const [[shopping], [jobs]] = subscribeMessage.mock.calls;
      jobs({ items: [item('job')] });
      shopping({ items: [item('milk')] });
      await settle(el);
      expect(summaries(el)).toEqual(['Item job']);
    });
  });

  describe('without a device list', () => {
    /** Shopping list (2 items) plus Jobs (1) and an unavailable Old list. */
    const listsHass = () => {
      const setup = todoHass();
      const states = setup.hass.states;
      states['todo.jobs'] = mockEntity('todo.jobs', '1', {
        friendly_name: 'Jobs',
        supported_features: 15,
      });
      states['todo.old'] = mockEntity('todo.old', 'unavailable', { friendly_name: 'Old list' });
      states['light.kitchen'] = mockEntity('light.kitchen', 'on');
      return setup;
    };
    const choices = (el: HTMLElement) =>
      [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>('.choice')].map((button) => ({
        name: button.querySelector('.summary')!.textContent!.trim(),
        count: button.querySelector('.count')!.textContent!.trim(),
        disabled: button.disabled,
      }));

    for (const [why, list] of [
      ['off-device', null],
      ['before the device has shown a list', ''],
    ] as const) {
      it(`lists the to-do lists to choose from ${why}`, async () => {
        const { hass, subscribeMessage } = listsHass();
        const { el } = await createCard(hass, {}, { list });
        expect(q(el, '.title')!.textContent).toBe('Choose a list');
        expect(choices(el)).toEqual([
          { name: 'Jobs', count: '1', disabled: false },
          { name: 'Old list', count: 'unavailable', disabled: true },
          { name: 'Shopping list', count: '2', disabled: false },
        ]);
        expect(subscribeMessage).not.toHaveBeenCalled();
        expect(q(el, '.change')).toBeNull();
      });
    }

    it('shows the chosen list, remembers it, and can go back to choose another', async () => {
      const { hass, subscribeMessage, unsubscribe, send } = listsHass();
      const { el } = await createCard(hass, {}, { list: null });
      el.shadowRoot!.querySelectorAll<HTMLButtonElement>('.choice')[0].click();
      await settle(el);
      expect(subscribeMessage.mock.calls[0][1]).toMatchObject({ entity_id: 'todo.jobs' });
      send([item('a')]);
      await settle(el);
      expect(q(el, '.title')!.textContent).toBe('Jobs');
      expect(summaries(el)).toEqual(['Item a']);
      expect(localStorage.getItem('view-assist-card:todo-list')).toBe('todo.jobs');

      q(el, '.change')!.click();
      await settle(el);
      expect(unsubscribe).toHaveBeenCalledOnce();
      expect(q(el, '.title')!.textContent).toBe('Choose a list');
      expect(localStorage.getItem('view-assist-card:todo-list')).toBeNull();
    });

    it('opens on the remembered list', async () => {
      localStorage.setItem('view-assist-card:todo-list', 'todo.jobs');
      const { hass, subscribeMessage } = listsHass();
      const { el } = await createCard(hass, {}, { list: null });
      expect(subscribeMessage.mock.calls[0][1]).toMatchObject({ entity_id: 'todo.jobs' });
      expect(q(el, '.title')!.textContent).toBe('Jobs');
    });

    it('lets the device list take priority over the remembered one', async () => {
      localStorage.setItem('view-assist-card:todo-list', 'todo.jobs');
      const { hass, subscribeMessage } = listsHass();
      const { el } = await createCard(hass);
      expect(subscribeMessage.mock.calls[0][1]).toMatchObject({ entity_id: 'todo.shopping' });
      // The device decides, so there is nothing to change here.
      expect(q(el, '.change')).toBeNull();
    });

    it('chooses again when the remembered list is gone', async () => {
      localStorage.setItem('view-assist-card:todo-list', 'todo.deleted');
      const { hass } = listsHass();
      const { el } = await createCard(hass, {}, { list: null });
      expect(q(el, '.title')!.textContent).toBe('Choose a list');
    });

    it('shows the only list straight away, with nothing to choose', async () => {
      const { hass, subscribeMessage, send } = todoHass();
      const { el } = await createCard(hass, {}, { list: null });
      expect(subscribeMessage.mock.calls[0][1]).toMatchObject({ entity_id: 'todo.shopping' });
      send([item('a')]);
      await settle(el);
      expect(q(el, '.title')!.textContent).toBe('Shopping list');
      expect(summaries(el)).toEqual(['Item a']);
      expect(q(el, '.change')).toBeNull();
      // Not remembered as a choice: a list added later brings the picker back.
      expect(localStorage.getItem('view-assist-card:todo-list')).toBeNull();
    });

    it('counts only lists that can be shown', async () => {
      const { hass } = todoHass();
      hass.states['todo.old'] = mockEntity('todo.old', 'unavailable', { friendly_name: 'Old' });
      const { el } = await createCard(hass, {}, { list: '' });
      expect(q(el, '.title')!.textContent).toBe('Shopping list');
    });

    it('says when there are no lists', async () => {
      const { hass } = todoHass();
      delete hass.states['todo.shopping'];
      const { el } = await createCard(hass, {}, { list: null });
      expect(q(el, '.empty-state')!.textContent).toContain('No to-do lists found');
    });
  });

  it("always shows the device's list, ignoring an entity option", async () => {
    const { hass, subscribeMessage } = todoHass();
    await createCard(hass, { entity: 'todo.other' });
    expect(subscribeMessage.mock.calls[0][1]).toMatchObject({ entity_id: 'todo.shopping' });
  });

  it('follows the device when it shows another list', async () => {
    vi.useFakeTimers();
    const { hass, subscribeMessage, unsubscribe, send } = todoHass();
    hass.states['todo.jobs'] = mockEntity('todo.jobs', '1', {
      friendly_name: 'Jobs',
      supported_features: 15,
    });
    const { el } = await createCard(hass);
    send([item('a')]);
    await settle(el);

    window.viewassist = { config: { list: 'todo.jobs' } };
    vi.advanceTimersByTime(POLL_INTERVAL_MS);
    await settle(el);
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(subscribeMessage.mock.calls[1][1]).toMatchObject({ entity_id: 'todo.jobs' });
    expect(q(el, '.title')!.textContent).toBe('Jobs');
    // Nothing from the old list while the new one loads.
    expect(summaries(el)).toEqual([]);
  });

  it('subscribes to the items and lists the active ones under the list name', async () => {
    const { hass, subscribeMessage, send } = todoHass();
    const { el } = await createCard(hass);
    expect(subscribeMessage.mock.calls[0][1]).toEqual({
      type: 'todo/item/subscribe',
      entity_id: 'todo.shopping',
    });
    // Nothing (not even the empty message) until the first items arrive.
    expect(q(el, '.list')).toBeNull();
    expect(q(el, '.empty-state')).toBeNull();

    send([item('a'), item('b', 'completed'), item('c')]);
    await settle(el);
    expect(q(el, '.title')!.textContent).toBe('Shopping list');
    expect(summaries(el)).toEqual(['Item a', 'Item c']);
  });

  it('defaults to the full layout, with a background only when asked', async () => {
    const { hass, send } = todoHass();
    let { el } = await createCard(hass);
    send([item('a')]);
    await settle(el);
    expect(el.dataset.layout).toBe('full');
    expect(q(el, '.todo')!.classList.contains('full')).toBe(true);
    expect(q(el, '.todo')!.classList.contains('surface')).toBe(false);
    expect(q(el, '.todo')!.style.getPropertyValue('--surface-background')).toBe('');
    expect(q(el, '.title')!.textContent).toBe('Shopping list');
    document.body.innerHTML = '';

    ({ el } = await createCard(hass, { show_background: true, transparency: 80 }));
    const todo = q(el, '.todo')!;
    expect(todo.classList.contains('surface')).toBe(true);
    expect(todo.classList.contains('solid')).toBe(false);
    expect(todo.style.getPropertyValue('--surface-background')).toContain(' 20%,');
  });

  it('loads the handwriting font only for the notepaper style', async () => {
    const fonts = await import('../src/utils/fonts');
    const spy = vi.spyOn(fonts, 'ensureHandwritingFont');
    const { hass } = todoHass();
    await createCard(hass);
    expect(spy).not.toHaveBeenCalled();
    document.body.innerHTML = '';
    await createCard(hass, { style: 'notepaper' });
    expect(spy).toHaveBeenCalled();
  });

  it('draws the notepaper style instead of the theme background', async () => {
    const { hass, send } = todoHass();
    for (const layout of ['full', 'panel']) {
      document.body.innerHTML = '';
      const { el } = await createCard(hass, {
        layout,
        style: 'notepaper',
        show_background: true,
      });
      send([item('a'), item('b')]);
      await settle(el);
      const todo = q(el, '.todo')!;
      expect(todo.classList.contains('notepaper')).toBe(true);
      expect(todo.classList.contains('surface')).toBe(false);
      expect(todo.style.getPropertyValue('--surface-background')).toBe('');
      // One ruled line per row, however many rows there are.
      expect(q(el, '.list')!.style.getPropertyValue('--todo-rows')).toBe('2');
      expect(summaries(el)).toEqual(['Item a', 'Item b']);
    }
  });

  it('always has a background in the panel layout', async () => {
    const { hass, send } = todoHass();
    const { el } = await createCard(hass, { layout: 'panel' });
    send([item('a')]);
    await settle(el);
    expect(el.dataset.layout).toBe('panel');
    const todo = q(el, '.todo')!;
    expect(todo.classList.contains('panel')).toBe(true);
    expect(todo.classList.contains('surface')).toBe(true);
    expect(todo.classList.contains('solid')).toBe(true);
    expect(q(el, '.title')!.textContent).toBe('Shopping list');
  });

  it('scales the items', async () => {
    const { hass } = todoHass();
    let { el } = await createCard(hass);
    expect(q(el, '.todo')!.style.getPropertyValue('--todo-scale')).toBe('1');
    document.body.innerHTML = '';
    ({ el } = await createCard(hass, { scale: 150 }));
    expect(q(el, '.todo')!.style.getPropertyValue('--todo-scale')).toBe('1.5');
  });

  it('uses a custom title', async () => {
    const { hass, send } = todoHass();
    const { el } = await createCard(hass, { title: 'Groceries' });
    send([item('a')]);
    await settle(el);
    expect(q(el, '.title')!.textContent).toBe('Groceries');
  });

  it('lists completed items after the active ones when asked', async () => {
    const { hass, send } = todoHass();
    const { el } = await createCard(hass, { show_completed: true });
    send([item('a', 'completed'), item('b'), item('c')]);
    await settle(el);
    expect(summaries(el)).toEqual(['Item b', 'Item c', 'Item a']);
    const done = el.shadowRoot!.querySelectorAll('.item.done');
    expect(done).toHaveLength(1);
    expect(done[0].querySelector('.check')!.getAttribute('aria-checked')).toBe('true');
  });

  it('shows a message for an empty list', async () => {
    const { hass, send } = todoHass();
    const { el } = await createCard(hass);
    send([item('a', 'completed')]);
    await settle(el);
    expect(q(el, '.empty-state')!.textContent).toContain('Nothing to do');
  });

  it('ticks an item off with todo.update_item, until HA drops it', async () => {
    const { hass, send } = todoHass();
    const { card, el } = await createCard(hass);
    const actions: unknown[] = [];
    card.addEventListener('hass-action', (ev) => actions.push((ev as CustomEvent).detail));
    send([item('a'), item('b')]);
    await settle(el);

    q(el, '.item .check')!.click();
    await el.updateComplete;
    expect(actions).toEqual([
      {
        action: 'tap',
        config: {
          tap_action: {
            action: 'perform-action',
            perform_action: 'todo.update_item',
            target: { entity_id: 'todo.shopping' },
            data: { item: 'a', status: 'completed' },
          },
        },
      },
    ]);
    // Shown done (pending) until HA reports it, then gone from the active list.
    const ticked = q(el, '.item')!;
    expect(ticked.classList.contains('done')).toBe(true);
    expect(ticked.classList.contains('pending')).toBe(true);

    send([item('a', 'completed'), item('b')]);
    await settle(el);
    expect(summaries(el)).toEqual(['Item b']);
  });

  it('marks a completed item as not done again', async () => {
    const { hass, send } = todoHass();
    const { card, el } = await createCard(hass, { show_completed: true });
    const actions: { config: { tap_action: { data: unknown } } }[] = [];
    card.addEventListener('hass-action', (ev) => actions.push((ev as CustomEvent).detail));
    send([item('a', 'completed')]);
    await settle(el);
    q(el, '.item .check')!.click();
    expect(actions[0].config.tap_action.data).toEqual({ item: 'a', status: 'needs_action' });
  });

  it('does nothing in the editor preview', async () => {
    const { hass, send } = todoHass();
    const { card, el } = await createCard(hass, undefined, { preview: true });
    const listener = vi.fn();
    card.addEventListener('hass-action', listener);
    send([item('a')]);
    await settle(el);
    q(el, '.item .check')!.click();
    await el.updateComplete;
    expect(listener).not.toHaveBeenCalled();
    expect(q(el, '.item')!.classList.contains('pending')).toBe(false);
  });

  it('has no tick buttons for a list that cannot be edited', async () => {
    const { hass, send } = todoHass({ features: 1 });
    const { el } = await createCard(hass);
    send([item('a')]);
    await settle(el);
    expect(q(el, 'button.check')).toBeNull();
    expect(q(el, 'span.check')).toBeTruthy();
  });

  it('wraps into two columns, then pages with the controls', async () => {
    const { hass, send } = todoHass();
    const { el } = await createCard(hass);
    // 10px text: rows are 23px. 130px fits 5 rows; 300px allows two 110px columns.
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      fontSize: '10px',
    } as CSSStyleDeclaration);
    const area = q(el, '.area')!;
    Object.defineProperty(area, 'clientHeight', { value: 130 });
    Object.defineProperty(area, 'clientWidth', { value: 300 });

    send(Array.from({ length: 8 }, (_, i) => item(String(i))));
    await settle(el);
    let list = q(el, '.list')!;
    expect(list.style.getPropertyValue('grid-template-columns')).toBe('repeat(2, minmax(0, 1fr))');
    // The first column is full, so the rows share the whole height.
    expect(list.style.getPropertyValue('grid-template-rows')).toBe('repeat(5, 1fr)');
    expect(list.classList.contains('fill')).toBe(true);
    expect(summaries(el)).toHaveLength(8);
    expect(q(el, '.pager')).toBeNull();

    send(Array.from({ length: 11 }, (_, i) => item(String(i))));
    await settle(el);
    list = q(el, '.list')!;
    // All 5 rows kept; the controls take the last cell of the second column.
    expect(list.style.getPropertyValue('grid-template-rows')).toBe('repeat(5, 1fr)');
    expect(summaries(el)).toEqual(Array.from({ length: 9 }, (_, i) => `Item ${i}`));
    expect(q(el, '.page')!.textContent!.trim()).toBe('1 / 2');
    const pager = q(el, '.pager')!;
    expect(pager.style.height).toBe('20%');
    expect(pager.style.width).toBe('calc((100% - 1 * var(--todo-column-gap)) / 2)');
    const [back, forward] = el.shadowRoot!.querySelectorAll<HTMLButtonElement>('.pager button');
    expect(back.disabled).toBe(true);

    forward.click();
    await settle(el);
    expect(summaries(el)).toEqual(['Item 9', 'Item 10']);
    expect(q(el, '.page')!.textContent!.trim()).toBe('2 / 2');
    expect(el.shadowRoot!.querySelectorAll<HTMLButtonElement>('.pager button')[1].disabled).toBe(
      true,
    );

    // Items ticked off elsewhere: the page left over is clamped to the last one.
    send(Array.from({ length: 4 }, (_, i) => item(String(i))));
    await settle(el);
    expect(summaries(el)).toHaveLength(4);
    expect(q(el, '.pager')).toBeNull();
    // Not full: rows keep their own height, from the top.
    expect(q(el, '.list')!.style.getPropertyValue('grid-template-rows')).toBe(
      'repeat(5, var(--todo-row-height))',
    );
  });

  it('spreads over three columns in the full layout, two at most in the panel', async () => {
    const run = async (layout: string) => {
      document.body.innerHTML = '';
      const { hass, send } = todoHass();
      const { el } = await createCard(hass, { layout });
      vi.spyOn(window, 'getComputedStyle').mockReturnValue({
        fontSize: '10px',
      } as CSSStyleDeclaration);
      const area = q(el, '.area')!;
      // 5 rows; 400px is wide enough for three 110px columns.
      Object.defineProperty(area, 'clientHeight', { value: 130 });
      Object.defineProperty(area, 'clientWidth', { value: 400 });
      send(Array.from({ length: 13 }, (_, i) => item(String(i))));
      await settle(el);
      return el;
    };
    let el = await run('full');
    expect(q(el, '.list')!.style.getPropertyValue('grid-template-columns')).toBe(
      'repeat(3, minmax(0, 1fr))',
    );
    expect(summaries(el)).toHaveLength(13);
    expect(q(el, '.pager')).toBeNull();

    el = await run('panel');
    expect(q(el, '.list')!.style.getPropertyValue('grid-template-columns')).toBe(
      'repeat(2, minmax(0, 1fr))',
    );
    expect(summaries(el)).toHaveLength(9);
    expect(q(el, '.page')!.textContent!.trim()).toBe('1 / 2');
  });

  it('pages one column on a narrow widget', async () => {
    const { hass, send } = todoHass();
    const { el } = await createCard(hass);
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      fontSize: '10px',
    } as CSSStyleDeclaration);
    const area = q(el, '.area')!;
    Object.defineProperty(area, 'clientHeight', { value: 130 });
    Object.defineProperty(area, 'clientWidth', { value: 200 });
    send(Array.from({ length: 8 }, (_, i) => item(String(i))));
    await settle(el);
    expect(q(el, '.list')!.style.getPropertyValue('grid-template-columns')).toBe(
      'repeat(1, minmax(0, 1fr))',
    );
    expect(summaries(el)).toHaveLength(4);
    expect(q(el, '.page')!.textContent!.trim()).toBe('1 / 2');
  });

  it('renders from the page cache straight away', async () => {
    const first = todoHass();
    const { el } = await createCard(first.hass);
    first.send([item('a')]);
    await settle(el);
    document.body.innerHTML = '';

    // A new card (e.g. after switching view) whose subscription hasn't answered yet.
    const { hass } = todoHass();
    const again = await createCard(hass);
    expect(summaries(again.el)).toEqual(['Item a']);
  });

  it('unsubscribes when removed', async () => {
    const { hass, unsubscribe } = todoHass();
    const { card } = await createCard(hass);
    card.remove();
    await Promise.resolve();
    await Promise.resolve();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it('validates its options', () => {
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    const set = (options: Record<string, unknown>) =>
      card.setConfig({ type: 'x', widgets: [{ type: 'todo', ...options }] });
    expect(() => set({ title: 3 })).toThrow(/title/);
    expect(() => set({ show_completed: 'yes' })).toThrow(/show_completed/);
    expect(() => set({ transparency: 150 })).toThrow(/transparency/);
    expect(() => set({ scale: 300 })).toThrow(/scale/);
    expect(() => set({ scale: '90' })).toThrow(/scale/);
    expect(() => set({ layout: 'list' })).toThrow(/layout/);
    expect(() => set({ style: 'paper' })).toThrow(/style/);
    expect(() => set({ style: 'notepaper' })).not.toThrow();
    expect(() => set({ show_background: 1 })).toThrow(/show_background/);
    expect(() => set({ layout: 'panel', transparency: 30 })).not.toThrow();
    expect(() => set({ title: 'x', show_completed: true })).not.toThrow();
    // An old entity option is ignored, and dropped by the editor.
    expect(() => set({ entity: 'light.kitchen' })).not.toThrow();
    expect(todoWidget.normalize!({ type: 'todo', entity: 'todo.a', title: 'x' })).toEqual({
      type: 'todo',
      title: 'x',
    });
  });

  it("drops options the layout doesn't use", () => {
    const normalize = todoWidget.normalize!;
    // The panel always has a background.
    expect(
      normalize({ type: 'todo', layout: 'panel', show_background: true, transparency: 20 }),
    ).toEqual({ type: 'todo', layout: 'panel', transparency: 20 });
    // Notepaper is its own background, in either layout.
    for (const layout of ['full', 'panel']) {
      expect(
        normalize({
          type: 'todo',
          layout,
          style: 'notepaper',
          show_background: true,
          transparency: 20,
        } as never),
      ).toEqual({ type: 'todo', layout, style: 'notepaper' });
    }
    // Full: transparency only applies with a background.
    expect(normalize({ type: 'todo', transparency: 20 })).toEqual({ type: 'todo' });
    expect(normalize({ type: 'todo', show_background: true, transparency: 20 })).toEqual({
      type: 'todo',
      show_background: true,
      transparency: 20,
    });
  });

  it('shows the layout options that apply in the editor', () => {
    const t = (key: string) => key;
    const names = (config: Record<string, unknown>) =>
      flattenFormSections(todoWidget.schema(t, { type: 'todo', ...config }, t)).flatMap((field) =>
        'schema' in field && field.schema
          ? (field.schema as unknown as { name: string }[]).map((f) => f.name)
          : [field.name],
      );
    // Layout, then Style (style, background, size), then Settings.
    expect(names({})).toEqual([
      'layout',
      'style',
      'show_background',
      'scale',
      'title',
      'show_completed',
    ]);
    // Notepaper is its own background.
    expect(names({ style: 'notepaper', show_background: true })).toEqual([
      'layout',
      'style',
      'scale',
      'title',
      'show_completed',
    ]);
    expect(names({ show_background: true })).toContain('transparency');
    expect(names({ layout: 'panel' })).toEqual([
      'layout',
      'style',
      'transparency',
      'scale',
      'title',
      'show_completed',
    ]);
  });

  it('describes itself by title and layout', () => {
    const t = (key: string) => key;
    expect(todoWidget.describe!(t, { type: 'todo', title: 'Jobs', layout: 'panel' })).toBe(
      'Jobs · options.layout.panel',
    );
    expect(todoWidget.describe!(t, { type: 'todo' })).toBe('device_list · options.layout.full');
  });
});
