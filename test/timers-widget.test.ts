import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../src/view-assist-card';
import type { ViewAssistCard } from '../src/view-assist-card';
import { timersWidget } from '../src/widgets/timers';
import { listedTimers, timerName } from '../src/viewassist/timers';
import { POLL_INTERVAL_MS } from '../src/viewassist/store';
import type { VATimer } from '../src/viewassist/types';
import { flattenFormSections } from '../src/utils/form-sections';
import { mockHass } from './helpers';

type Updatable = HTMLElement & { updateComplete: Promise<boolean> };

// Wednesday 2 Dec 2026, 14:00:00 UTC; the mock HA uses the server time zone (UTC).
const NOW = new Date('2026-12-02T14:00:00Z');
const at = (ms: number) => new Date(NOW.getTime() + ms).toISOString();

function timer(id: string, partial: Partial<VATimer> & { expiresIn?: number } = {}): VATimer {
  const { expiresIn = 245_000, ...rest } = partial;
  return {
    id,
    timer_class: 'timer',
    timer_type: 'interval',
    status: 'running',
    name: id,
    timer_info: { expires_at: at(expiresIn) },
    ...rest,
  };
}

async function createCard(
  timers: VATimer[] | undefined,
  options: Record<string, unknown> = {},
  { preview = false, language = 'en-GB' } = {},
) {
  window.viewassist = timers ? { config: { timers }, server_time_delta: 0 } : undefined;
  const card = document.createElement('view-assist-card') as ViewAssistCard;
  card.setConfig({
    type: 'custom:view-assist-card',
    layout: { type: 'grid', columns: 1, rows: 1 },
    widgets: [{ type: 'timers', ...options }],
  });
  card.hass = mockHass([], { time_zone: 'server', language });
  card.preview = preview;
  document.body.appendChild(card);
  await card.updateComplete;
  const el = card.shadowRoot!.querySelector('va-card-widget-timers') as Updatable;
  await el.updateComplete;
  return { card, el };
}

const texts = (el: HTMLElement, selector: string) =>
  [...el.shadowRoot!.querySelectorAll(selector)].map((n) =>
    n.textContent!.replace(/\s+/g, ' ').trim(),
  );
const tiles = (el: HTMLElement) => [...el.shadowRoot!.querySelectorAll('.timer')];

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  document.body.innerHTML = '';
  window.viewassist = undefined;
  vi.useRealTimers();
});

describe('timer helpers', () => {
  it('lists active and expired timers, ringing first, then soonest', () => {
    const timers = [
      timer('later', { expiresIn: 600_000 }),
      timer('done', { status: 'inactive' }),
      timer('soon', { expiresIn: 60_000 }),
      timer('ringing', { status: 'sounding', expiresIn: -5_000 }),
      timer('expired', { status: 'expired', expiresIn: -60_000 }),
      timer('snoozed', { status: 'snoozed', expiresIn: 300_000 }),
    ];
    expect(listedTimers(timers).map((t) => t.id)).toEqual([
      'expired',
      'ringing',
      'soon',
      'snoozed',
      'later',
    ]);
  });

  it('names timers like the stock View Assist view', () => {
    expect(timerName(timer('Pasta'))).toBe('Pasta');
    expect(
      timerName(
        timer('x', {
          name: null,
          timer_info: { expires_at: at(1), normalised_sentence: '5 minutes' },
        }),
      ),
    ).toBe('5 minutes');
    expect(timerName(timer('x', { name: '', timer_type: 'time' }))).toBeUndefined();
  });
});

describe('timers widget', () => {
  it('says when there are no timers, also off-device', async () => {
    expect(texts((await createCard([])).el, '.empty-state')).toEqual(['No timers set']);
    document.body.innerHTML = '';
    expect(texts((await createCard(undefined)).el, '.empty-state')).toEqual(['No timers set']);
  });

  it('shows every timer, alarm, reminder and delayed command, with the kind as an icon', async () => {
    const { el } = await createCard([
      timer('Pasta'),
      timer('Wake up', { timer_class: 'alarm', timer_type: 'time', expiresIn: 3_600_000 }),
      timer('Bins', { timer_class: 'reminder', timer_type: 'time', expiresIn: 7_200_000 }),
      timer('', {
        name: null,
        timer_class: 'command',
        expiresIn: 30_000,
        timer_info: { expires_at: at(30_000) },
      }),
    ]);
    expect(texts(el, '.name')).toEqual(['Delayed command', 'Pasta', 'Wake up', 'Bins']);
    // The kind is not written out, only given to assistive technology on the icon.
    expect(texts(el, '.info').join(' ')).not.toMatch(/\b(Timer|Alarm|Reminder)\b/);
    expect(
      [...el.shadowRoot!.querySelectorAll('.badge')].map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Delayed command', 'Timer', 'Alarm', 'Reminder']);
  });

  it('counts down every second', async () => {
    const { el } = await createCard([timer('Pasta')]);
    expect(texts(el, '.main')).toEqual(['4:05']);
    await vi.advanceTimersByTimeAsync(1000);
    await el.updateComplete;
    expect(texts(el, '.main')).toEqual(['4:04']);
  });

  it('shows only the name and countdown for interval timers, with days when long', async () => {
    const { el } = await createCard([
      timer('Soon', { expiresIn: 600_000 }),
      timer('Bread', { expiresIn: 2 * 86_400_000 + 3_723_000 }),
    ]);
    expect(texts(el, '.name')).toEqual(['Soon', 'Bread']);
    expect(texts(el, '.main')).toEqual(['10:00', '2d 1:02:03']);
    expect(el.shadowRoot!.querySelector('.sub')).toBeNull();
  });

  it('names unnamed interval timers by their request, then their duration', async () => {
    const { el } = await createCard([
      timer('a', {
        name: null,
        timer_info: { expires_at: at(60_000), normalised_sentence: '10 minutes' },
      }),
      timer('b', {
        name: null,
        expiresIn: 120_000,
        timer_info: { expires_at: at(120_000), hours: 1, minutes: 30 },
      }),
    ]);
    expect(texts(el, '.name')).toEqual(['10 minutes', '1 hour 30 minutes']);
  });

  it('shows the name if set, the time and the day for alarms and reminders', async () => {
    const { el } = await createCard([
      timer('Wake', { timer_class: 'alarm', timer_type: 'time', expiresIn: 3_600_000 }),
      timer('', { name: null, timer_class: 'reminder', timer_type: 'time', expiresIn: 86_400_000 }),
      timer('Trip', { timer_class: 'alarm', timer_type: 'time', expiresIn: 3 * 86_400_000 }),
      timer('Party', { timer_class: 'reminder', timer_type: 'time', expiresIn: 10 * 86_400_000 }),
    ]);
    expect(texts(el, '.name')).toEqual(['Wake', 'Trip', 'Party']);
    expect(texts(el, '.main')).toEqual(['15:00', '14:00', '14:00', '14:00']);
    expect(texts(el, '.sub')).toEqual(['Today', 'Tomorrow', 'Saturday', 'Sat 12 Dec']);
    expect(el.shadowRoot!.querySelector('[role="timer"]')).toBeNull();
    // Unnamed: the button is still labelled for screen readers.
    expect(tiles(el)[1].querySelector('button')!.getAttribute('aria-label')).toBe(
      'Cancel: Reminder 14:00',
    );
  });

  it('falls back to the timer class when VA gives no timer type', async () => {
    const { el } = await createCard([
      timer('Wake', { timer_class: 'alarm', timer_type: undefined, expiresIn: 3_600_000 }),
      timer('Pasta', { timer_type: undefined }),
    ]);
    expect(texts(el, '.main')).toEqual(['4:05', '15:00']);
  });

  it('ticks once a minute when only alarms are listed', async () => {
    await createCard([timer('Wake', { timer_class: 'alarm', timer_type: 'time' })]);
    // VA poll + the minute ticker.
    expect(vi.getTimerCount()).toBe(2);
  });

  it('marks a sounding timer and offers to dismiss it', async () => {
    const { el } = await createCard([
      timer('Pasta', { status: 'sounding', expiresIn: -3_000 }),
      timer('Eggs'),
    ]);
    const [ringing, other] = tiles(el);
    expect(ringing.classList.contains('ringing')).toBe(true);
    expect(ringing.querySelector('.main')!.textContent).toBe('Sounding');
    expect(ringing.querySelector('button')!.getAttribute('aria-label')).toBe('Dismiss: Pasta');
    expect(other.classList.contains('ringing')).toBe(false);
    expect(other.querySelector('button')!.getAttribute('aria-label')).toBe('Cancel: Eggs');
  });

  it('marks snoozed timers', async () => {
    const { el } = await createCard([timer('Wake', { timer_class: 'alarm', status: 'snoozed' })]);
    expect(texts(el, '.chip')).toEqual(['Snoozed']);
  });

  it('cancels through the View Assist service and dims the timer until it is gone', async () => {
    const { card, el } = await createCard([timer('Pasta'), timer('Eggs', { expiresIn: 500_000 })]);
    const actions: unknown[] = [];
    card.addEventListener('hass-action', (ev) => actions.push((ev as CustomEvent).detail));
    tiles(el)[0].querySelector('button')!.click();
    await el.updateComplete;
    expect(actions).toEqual([
      {
        action: 'tap',
        config: {
          tap_action: {
            action: 'perform-action',
            perform_action: 'view_assist.cancel_timer',
            data: { timer_id: 'Pasta' },
          },
        },
      },
    ]);
    expect(tiles(el)[0].classList.contains('cancelling')).toBe(true);
    expect(tiles(el)[0].querySelector('button')!.disabled).toBe(true);

    window.viewassist = { config: { timers: [timer('Eggs', { expiresIn: 500_000 })] } };
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    await card.updateComplete;
    await el.updateComplete;
    expect(texts(el, '.name')).toEqual(['Eggs']);
    expect(el.shadowRoot!.querySelector('.cancelling')).toBeNull();
  });

  it('asks for confirmation when configured', async () => {
    const { card, el } = await createCard([timer('Pasta')], { confirm_cancel: true });
    const actions: { config: { tap_action: { confirmation?: boolean } } }[] = [];
    card.addEventListener('hass-action', (ev) => actions.push((ev as CustomEvent).detail));
    tiles(el)[0].querySelector('button')!.click();
    await el.updateComplete;
    expect(actions[0].config.tap_action.confirmation).toBe(true);
    // The user may still back out, so the timer isn't dimmed.
    expect(tiles(el)[0].classList.contains('cancelling')).toBe(false);
  });

  it('does nothing when cancelling in the editor preview', async () => {
    const { card, el } = await createCard([timer('Pasta')], {}, { preview: true });
    const listener = vi.fn();
    card.addEventListener('hass-action', listener);
    tiles(el)[0].querySelector('button')!.click();
    expect(listener).not.toHaveBeenCalled();
  });

  it('uses the full layout by default: no title or background', async () => {
    const { el } = await createCard([timer('Pasta')]);
    expect(el.dataset.layout).toBe('full');
    const root = el.shadowRoot!.querySelector('.timers')!;
    expect(root.classList.contains('full')).toBe(true);
    expect(root.classList.contains('surface')).toBe(false);
    expect(el.shadowRoot!.querySelector('.title')).toBeNull();
  });

  it('shows a single timer on its own as a larger tile', async () => {
    const { el } = await createCard([timer('Pasta')]);
    expect(el.shadowRoot!.querySelector('.list')!.classList.contains('single')).toBe(true);
    document.body.innerHTML = '';
    const two = await createCard([timer('Pasta'), timer('Eggs', { expiresIn: 500_000 })]);
    expect(two.el.shadowRoot!.querySelector('.list')!.classList.contains('single')).toBe(false);
  });

  it('lists timers two wide without filling the page', async () => {
    const { el } = await createCard(
      Array.from({ length: 5 }, (_, i) => timer(`t${i}`, { expiresIn: 60_000 * (i + 1) })),
    );
    expect(el.shadowRoot!.querySelector('.list')!.classList.contains('single')).toBe(false);
    expect(tiles(el)).toHaveLength(5);
  });

  it('puts the full layout on a background when asked, ignoring a title', async () => {
    const { el } = await createCard([timer('Pasta')], {
      show_background: true,
      transparency: 80,
      title: 'Kitchen',
    });
    const root = el.shadowRoot!.querySelector('.timers') as HTMLElement;
    expect(root.classList.contains('surface')).toBe(true);
    expect(root.style.getPropertyValue('--surface-background')).toBe(
      'color-mix(in srgb, var(--va-card-base-background) 20%, transparent)',
    );
    expect(el.shadowRoot!.querySelector('.title')).toBeNull();
  });

  it('stacks every timer vertically under the title in the panel layout', async () => {
    const { el } = await createCard(
      Array.from({ length: 5 }, (_, i) => timer(`t${i}`, { expiresIn: 60_000 * (i + 1) })),
      { layout: 'panel' },
    );
    expect(el.dataset.layout).toBe('panel');
    const panel = el.shadowRoot!.querySelector('.panel')!;
    expect([...panel.children].map((c) => c.className)).toEqual(['title', 'scroller']);
    const list = panel.querySelector('.scroller > .list')!;
    expect(list.classList.contains('single')).toBe(false);
    expect(list.querySelectorAll(':scope > .timer')).toHaveLength(5);
    expect(texts(el, '.name')).toEqual(['t0', 't1', 't2', 't3', 't4']);
  });

  it('keeps a single timer a normal row in the panel', async () => {
    const { el } = await createCard([timer('Pasta')], { layout: 'panel' });
    expect(el.shadowRoot!.querySelector('.list')!.classList.contains('single')).toBe(false);
  });

  it('titles the panel "Timers" unless a title is set', async () => {
    expect(texts((await createCard([], { layout: 'panel' })).el, '.title')).toEqual(['Timers']);
    document.body.innerHTML = '';
    const { el } = await createCard([timer('Pasta')], { layout: 'panel', title: 'Kitchen' });
    expect(texts(el, '.title')).toEqual(['Kitchen']);
    expect(el.shadowRoot!.querySelector('.list')!.getAttribute('aria-label')).toBe('Kitchen');
  });

  it("always puts the panel on the theme's card background, solid by default", async () => {
    const { el } = await createCard([timer('Pasta')], { layout: 'panel' });
    const panel = el.shadowRoot!.querySelector('.panel') as HTMLElement;
    expect(panel.classList.contains('surface')).toBe(true);
    expect(panel.classList.contains('solid')).toBe(true);
    expect(panel.style.getPropertyValue('--surface-background')).toBe(
      'var(--va-card-base-background)',
    );
  });

  it('makes the panel background see-through with transparency', async () => {
    const { el } = await createCard([timer('Pasta')], { layout: 'panel', transparency: 80 });
    const panel = el.shadowRoot!.querySelector('.panel') as HTMLElement;
    expect(panel.style.getPropertyValue('--surface-background')).toBe(
      'color-mix(in srgb, var(--va-card-base-background) 20%, transparent)',
    );
    expect(panel.classList.contains('solid')).toBe(false);
  });

  it('validates layout, title and transparency', () => {
    const validate = (config: Record<string, unknown>) => () =>
      timersWidget.validate!({ type: 'timers', ...config });
    expect(validate({ layout: 'panel', title: 'Kitchen', transparency: 30 })).not.toThrow();
    expect(validate({ layout: 'grid' })).toThrow(/timers: layout must be one of full, panel/);
    expect(validate({ title: 5 })).toThrow(/timers: title must be text/);
    expect(validate({ transparency: -1 })).toThrow(/timers: transparency must be a number/);
  });

  it('lists in the editor by its layout, and title for panels', () => {
    const t = (key: string) => key;
    expect(timersWidget.describe!(t, { type: 'timers' })).toBe('options.layout.full');
    expect(timersWidget.describe!(t, { type: 'timers', layout: 'panel' })).toBe(
      'title · options.layout.panel',
    );
    expect(timersWidget.describe!(t, { type: 'timers', layout: 'panel', title: 'Kitchen' })).toBe(
      'Kitchen · options.layout.panel',
    );
  });

  it('drops options that no longer apply', () => {
    expect(
      timersWidget.normalize!({
        type: 'timers',
        layout: 'panel',
        title: 'Kitchen',
        show_background: false,
        transparency: 30,
      }),
    ).toEqual({ type: 'timers', layout: 'panel', title: 'Kitchen', transparency: 30 });
    expect(
      timersWidget.normalize!({
        type: 'timers',
        layout: 'full',
        title: 'Kitchen',
        transparency: 30,
      }),
    ).toEqual({ type: 'timers', layout: 'full' });
  });

  it('picks up new timers from View Assist', async () => {
    const { card, el } = await createCard([]);
    window.viewassist = { config: { timers: [timer('Pasta')] } };
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    await card.updateComplete;
    await el.updateComplete;
    expect(texts(el, '.name')).toEqual(['Pasta']);
  });

  it('only ticks while something counts down', async () => {
    await createCard([]);
    expect(vi.getTimerCount()).toBe(1); // the shared View Assist poll
    document.body.innerHTML = '';
    await createCard([timer('Pasta', { status: 'sounding', expiresIn: -1 })]);
    expect(vi.getTimerCount()).toBe(1);
    document.body.innerHTML = '';
    expect(vi.getTimerCount()).toBe(0);
  });

  it('offers each layout its own options in the editor', () => {
    const names = (config: Record<string, unknown>) =>
      JSON.stringify(
        // The fields themselves (a section's own name isn't a field).
        flattenFormSections(
          timersWidget.schema(
            (k) => k,
            { type: 'timers', ...config },
            (k) => k,
          ),
        ),
      );
    const full = names({ layout: 'full' });
    expect(full).toContain('"layout"');
    expect(full).toContain('show_background');
    expect(full).not.toContain('"title"');
    expect(full).not.toContain('transparency');
    expect(names({ layout: 'full', show_background: true })).toContain('transparency');
    const panel = names({ layout: 'panel' });
    expect(panel).toContain('"title"');
    expect(panel).toContain('transparency');
    expect(panel).not.toContain('show_background');
    expect(panel).toContain('confirm_cancel');
  });
});
