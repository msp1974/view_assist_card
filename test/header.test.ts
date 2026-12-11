import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrateHeader, resolveHeader } from '../src/header/config';
import { migrateConfig } from '../src/migrate';
import { isStatusIconVisible } from '../src/header/status-icons';
import { weatherUnitExample } from '../src/header/elements';
import { formatTemperature, sizeScale } from '../src/header/weather';
import '../src/view-assist-card';
import type { ViewAssistCard } from '../src/view-assist-card';
import type { VAStatus, VATimer } from '../src/viewassist/types';
import { mockEntity, mockHass } from './helpers';

const NOW = new Date('2026-12-02T14:00:00Z');

const timer = (overrides: Partial<VATimer> & { expires: string }): VATimer => ({
  id: overrides.expires,
  timer_class: 'timer',
  status: 'running',
  ...overrides,
  timer_info: { expires_at: overrides.expires },
});

function setStatus(status: VAStatus | undefined, delta = 0) {
  window.viewassist = status ? { config: status, server_time_delta: delta } : undefined;
}

async function createCard(header: unknown, status?: VAStatus) {
  setStatus(status);
  const card = document.createElement('view-assist-card') as ViewAssistCard;
  card.setConfig({ type: 'custom:view-assist-card', header: header as never });
  card.hass = mockHass(
    [mockEntity('weather.home', 'sunny', { temperature: 21 }), mockEntity('weather.va', 'rainy')],
    { time_zone: 'server', time_format: '24' },
  );
  card.hass.formatEntityAttributeValue = (_s, _a) => '21 °C';
  document.body.appendChild(card);
  await card.updateComplete;
  const el = card.shadowRoot!.querySelector('va-card-header') as HTMLElement & {
    updateComplete: Promise<boolean>;
  };
  await el?.updateComplete;
  return { card, header: el };
}

const zone = (header: HTMLElement, pos: string) =>
  header.shadowRoot!.querySelector(`.zone.${pos}`)!;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  document.body.innerHTML = '';
  setStatus(undefined);
  vi.useRealTimers();
});

describe('resolveHeader', () => {
  it('is off unless configured, and honours show: false', () => {
    expect(resolveHeader(undefined)).toBeUndefined();
    expect(resolveHeader({ show: false, elements: [{ type: 'clock' }] })).toBeUndefined();
  });

  it('applies each element type its defaults, keeping list order', () => {
    expect(
      resolveHeader({
        elements: [
          { type: 'timers' },
          { type: 'clock' },
          { type: 'weather', position: 'right' },
          { type: 'status_icon', icon: 'mdi:x', attribute: 'muted' },
          { type: 'view_assist_icons' },
        ],
      }),
    ).toEqual({
      elements: [
        { type: 'timers', position: 'center', show_name: false },
        {
          type: 'clock',
          position: 'center',
          show_seconds: false,
          tap_action: { action: 'none' },
        },
        {
          type: 'weather',
          position: 'right',
          tap_action: { action: 'more-info' },
          unit: 'full',
          icon_size: 0,
          text_size: 0,
        },
        {
          type: 'status_icon',
          icon: 'mdi:x',
          attribute: 'muted',
          position: 'right',
          tap_action: { action: 'none' },
        },
        { type: 'view_assist_icons', position: 'right', show_menu: true },
      ],
      height: 'default',
      overlay: false,
    });
  });

  it('validates', () => {
    const resolve = (element: Record<string, unknown>) => () =>
      resolveHeader({ elements: [element] });
    expect(() => resolveHeader({ elements: {} })).toThrow(/header.elements must be a list/);
    expect(resolve({})).toThrow(/header.elements\[0\]: each element needs a type/);
    expect(resolve({ type: 'radio' })).toThrow(/unknown element type "radio"/);
    expect(resolve({ type: 'weather', position: 'top' })).toThrow(
      /header.elements\[0\] \(weather\): position must be one of left, center, right/,
    );
    // An old count is ignored (the pill shows one timer).
    expect(resolve({ type: 'timers', count: 3 })).not.toThrow();
    // An old time_format is ignored.
    expect(resolve({ type: 'clock', time_format: '36' })).not.toThrow();
    expect(resolve({ type: 'clock', font_size: 'huge' })).toThrow(/font_size/);
    expect(resolve({ type: 'status_icon', icon: 'mdi:x' })).toThrow(/attribute/);
    expect(resolve({ type: 'view_assist_icons', position: 'top' })).toThrow(/position/);
  });
});

describe('header size and overlay', () => {
  it('defaults to the default size, not overlaid, and validates both', () => {
    expect(resolveHeader({ elements: [] })).toEqual({
      elements: [],
      height: 'default',
      overlay: false,
    });
    expect(resolveHeader({ height: 'large', overlay: true, elements: [] })).toEqual({
      elements: [],
      height: 'large',
      overlay: true,
    });
    expect(() => resolveHeader({ height: 64, elements: [] } as never)).toThrow(
      /header: height must be one of small, default, large/,
    );
    expect(() => resolveHeader({ overlay: 'yes', elements: [] } as never)).toThrow(
      /header: overlay must be true or false/,
    );
  });

  it.each(['small', 'default', 'large', 'x_large'])('sizes the header %s', async (height) => {
    const { header } = await createCard({ height, elements: [{ type: 'clock' }] });
    const bar = header.shadowRoot!.querySelector('.header')!;
    expect(bar.classList.contains(`size-${height}`)).toBe(true);
  });

  it('is a fixed height for its size, whatever it shows', () => {
    const css = String(
      (customElements.get('va-card-header') as unknown as { styles: unknown }).styles,
    );
    const rule = css.match(/\n\s*\.header \{([^}]*)\}/)![1];
    expect(rule).toContain('height: var(--va-header-height, var(--va-header-icon-size));');
    expect(rule).toContain('box-sizing: content-box;');
    expect(rule).not.toContain('min-height');
  });

  it('draws the timers pill over other items that run into it', () => {
    const css = String(
      (customElements.get('va-card-header') as unknown as { styles: unknown }).styles,
    );
    const rule = css.match(/\n\s*va-card-header-timers \{([^}]*)\}/)![1];
    expect(rule).toContain('position: relative;');
    expect(rule).toContain('z-index: 1;');
    expect(css).toContain('grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);');
  });

  it('keeps status icons within the header height (no text line around them)', () => {
    const css = String(
      (customElements.get('va-card-header') as unknown as { styles: unknown }).styles,
    );
    const rule = css.match(/\n\s*\.status-icon \{([^}]*)\}/)![1];
    expect(rule).toMatch(/--mdc-icon-size:\s*min\(\s*var\(--va-header-icon-size\),/);
    expect(rule).toContain('display: flex;');
    expect(rule).toContain('max-height: 100%;');
  });

  it('sits in the flow by default, so the content starts below it', async () => {
    const { header } = await createCard({ elements: [{ type: 'clock' }] });
    expect(header.classList.contains('overlay')).toBe(false);
  });

  it('overlays the content when set', async () => {
    const { header } = await createCard({ overlay: true, elements: [{ type: 'clock' }] });
    expect(header.classList.contains('overlay')).toBe(true);
  });
});

describe('header migration', () => {
  it('turns the old fixed keys into elements, in the order they used to draw', () => {
    expect(
      migrateHeader({
        view_assist_icons: { show: true, show_menu: false },
        status_icons: [{ icon: 'mdi:x', attribute: 'muted' }],
        timers: { position: 'right', count: 1 },
        clock: { show: true, time_format: '24' },
        weather: { entity: 'weather.home' },
      }),
    ).toEqual({
      elements: [
        { type: 'weather', entity: 'weather.home' },
        { type: 'clock', time_format: '24' },
        { type: 'timers', position: 'right', count: 1 },
        { type: 'status_icon', icon: 'mdi:x', attribute: 'muted' },
        { type: 'view_assist_icons', show_menu: false },
      ],
    });
  });

  it('keeps the old defaults: weather and timers unless hidden, the rest only when shown', () => {
    expect(migrateHeader({})).toEqual({ elements: [{ type: 'weather' }, { type: 'timers' }] });
    expect(
      migrateHeader({ show: false, weather: { show: false }, clock: { time_format: '12' } }),
    ).toEqual({ show: false, elements: [{ type: 'timers' }] });
  });

  it('leaves new headers alone', () => {
    const header = { elements: [{ type: 'clock' }] };
    expect(migrateHeader(header)).toBe(header);
  });

  it('migrates old headers in the card and the editor config', () => {
    expect(
      migrateConfig({ type: 'custom:view-assist-card', header: { clock: { show: true } } as never })
        .header,
    ).toEqual({ elements: [{ type: 'weather' }, { type: 'clock' }, { type: 'timers' }] });
  });
});

describe('isStatusIconVisible', () => {
  const status: VAStatus = { muted: true, mode: 'hold', status_icons: ['mic', 'dnd'], dnd: false };

  it('defaults to truthy, with lists non-empty', () => {
    expect(isStatusIconVisible({ attribute: 'muted' }, status)).toBe(true);
    expect(isStatusIconVisible({ attribute: 'dnd' }, status)).toBe(false);
    expect(isStatusIconVisible({ attribute: 'missing' }, status)).toBe(false);
    expect(isStatusIconVisible({ attribute: 'status_icons' }, status)).toBe(true);
  });

  it('supports state, state lists and state_not', () => {
    expect(isStatusIconVisible({ attribute: 'mode', state: 'hold' }, status)).toBe(true);
    expect(isStatusIconVisible({ attribute: 'mode', state: ['normal', 'cycle'] }, status)).toBe(
      false,
    );
    expect(isStatusIconVisible({ attribute: 'mode', state_not: 'hold' }, status)).toBe(false);
    expect(isStatusIconVisible({ attribute: 'muted', state: 'true' }, status)).toBe(true);
  });

  it('matches list membership and nested paths', () => {
    expect(isStatusIconVisible({ attribute: 'status_icons', state: 'dnd' }, status)).toBe(true);
    const nested: VAStatus = { config: { default: { weather_entity: 'weather.va' } } };
    expect(isStatusIconVisible({ attribute: 'config.default.weather_entity' }, nested)).toBe(true);
  });

  it('is hidden without View Assist', () => {
    expect(isStatusIconVisible({ attribute: 'muted' }, undefined)).toBe(false);
  });
});

describe('header rendering', () => {
  it('places items in their zones', async () => {
    const { header } = await createCard(
      {
        elements: [
          { type: 'weather', entity: 'weather.home', position: 'right' },
          { type: 'timers', position: 'left' },
          {
            type: 'status_icon',
            icon: 'mdi:microphone-off',
            attribute: 'muted',
            position: 'center',
          },
        ],
      },
      { muted: true, timers: [] },
    );
    expect(zone(header, 'right').querySelector('va-card-header-weather')).not.toBeNull();
    expect(zone(header, 'left').querySelector('va-card-header-timers')).not.toBeNull();
    expect(zone(header, 'center').querySelector('.status-icon')).not.toBeNull();
  });

  it('falls back to the View Assist weather entity', async () => {
    const { header } = await createCard(
      { elements: [{ type: 'weather' }] },
      { config: { default: { weather_entity: 'weather.va' } } },
    );
    const weather = zone(header, 'left').querySelector('va-card-header-weather') as HTMLElement & {
      entity?: string;
    };
    expect(weather.entity).toBe('weather.va');
  });

  it('shows temperature with the weather icon', async () => {
    const { header } = await createCard({
      elements: [{ type: 'weather', entity: 'weather.home' }],
    });
    const weather = zone(header, 'left').querySelector('va-card-header-weather')!;
    await (weather as unknown as { updateComplete: Promise<boolean> }).updateComplete;
    expect(weather.shadowRoot!.querySelector('ha-state-icon')).not.toBeNull();
    expect(weather.shadowRoot!.querySelector('.temperature')?.textContent?.trim()).toBe('21 °C');
  });

  it('updates status icons when View Assist status changes', async () => {
    const { card, header } = await createCard(
      { elements: [{ type: 'status_icon', icon: 'mdi:microphone-off', attribute: 'muted' }] },
      { muted: false },
    );
    expect(header.shadowRoot!.querySelector('.status-icon')).toBeNull();

    setStatus({ muted: true });
    await vi.advanceTimersByTimeAsync(1000);
    await card.updateComplete;
    await header.updateComplete;
    expect(header.shadowRoot!.querySelector('.status-icon')).not.toBeNull();
  });

  it('fires the status icon tap action', async () => {
    const tap_action = { action: 'perform-action', perform_action: 'switch.turn_on' };
    const { card, header } = await createCard(
      {
        elements: [
          { type: 'status_icon', icon: 'mdi:microphone-off', attribute: 'muted', tap_action },
        ],
      },
      { muted: true },
    );
    const handler = vi.fn();
    card.addEventListener('hass-action', handler);
    (header.shadowRoot!.querySelector('.status-icon') as HTMLElement).click();
    expect(handler.mock.calls[0][0].detail).toEqual({ config: { tap_action }, action: 'tap' });
  });
});

describe('timers pill', () => {
  async function pill(timers: VATimer[], config: Record<string, unknown> = {}, delta = 0) {
    const { header } = await createCard({ elements: [{ type: 'timers', ...config }] }, { timers });
    window.viewassist!.server_time_delta = delta;
    const el = zone(header, 'center').querySelector('va-card-header-timers') as HTMLElement & {
      updateComplete: Promise<boolean>;
      requestUpdate: () => void;
    };
    el.requestUpdate();
    await el.updateComplete;
    return el;
  }
  const values = (el: HTMLElement) =>
    [...el.shadowRoot!.querySelectorAll('.value')].map((v) => v.textContent);

  async function tapPill(config: Record<string, unknown>, timersPath?: string | null) {
    const running = [timer({ expires: '2026-12-02T14:05:00Z' })];
    const { card, header } = await createCard(
      { elements: [{ type: 'timers', ...config }] },
      {
        entity_id: 'sensor.kitchen_va',
        timers: running,
        config: { dashboard: { timers: timersPath } },
      },
    );
    const el = zone(header, 'center').querySelector('va-card-header-timers') as HTMLElement & {
      updateComplete: Promise<boolean>;
    };
    await el.updateComplete;
    const handler = vi.fn();
    card.addEventListener('hass-action', handler);
    const pillEl = el.shadowRoot!.querySelector('.pill') as HTMLElement;
    pillEl.click();
    return { pillEl, handler };
  }

  it('draws the timers pill smaller, on the theme card background with theme text', () => {
    const css = String(
      (customElements.get('va-card-header-timers') as unknown as { styles: unknown }).styles,
    );
    const rule = css.match(/\n\s*\.pill \{([^}]*)\}/)![1];
    expect(rule).toContain('font-size: var(--va-header-pill-font-size, 0.85em);');
    expect(rule).toMatch(
      /background: var\(\s*--va-header-pill-background,\s*color-mix\(\s*in srgb,\s*var\(\s*--va-card-base-background[\s\S]*75%,\s*transparent/,
    );
    expect(rule).toContain('color: var(--va-theme-primary-text-color, var(--primary-text-color));');
  });

  it("navigates the device to its timers view with View Assist's service when tapped", async () => {
    const { pillEl, handler } = await tapPill({}, '/view-assist/alarm');
    expect(pillEl.getAttribute('role')).toBe('button');
    expect(handler.mock.calls[0][0].detail).toEqual({
      action: 'tap',
      config: {
        tap_action: {
          action: 'perform-action',
          perform_action: 'view_assist.navigate',
          data: { device: 'sensor.kitchen_va', path: '/view-assist/alarm' },
        },
      },
    });
  });

  it('adds the leading slash View Assist allows to be left out', async () => {
    const { handler } = await tapPill({}, 'view-assist/alarm');
    expect(handler.mock.calls[0][0].detail.config.tap_action.data.path).toBe('/view-assist/alarm');
  });

  it('ignores an old tap action, which the editor drops', async () => {
    const tap_action = { action: 'navigate', navigation_path: '/lovelace/timers' };
    const { handler } = await tapPill({ tap_action }, '/view-assist/alarm');
    expect(handler.mock.calls[0][0].detail.config.tap_action.perform_action).toBe(
      'view_assist.navigate',
    );
    const { getHeaderElement } = await import('../src/header/elements');
    const timers = getHeaderElement('timers')!;
    expect(timers.tapAction).toBe(false);
    expect(timers.normalize!({ type: 'timers', tap_action } as never)).toEqual({ type: 'timers' });
  });

  it('is not tappable without a timers view', async () => {
    const { pillEl, handler } = await tapPill({}, null);
    expect(handler).not.toHaveBeenCalled();
    expect(pillEl.hasAttribute('role')).toBe(false);
  });

  it('shows nothing without active timers', async () => {
    const el = await pill([timer({ expires: '2026-12-02T14:05:00Z', status: 'expired' })]);
    expect(el.shadowRoot!.querySelector('.pill')).toBeNull();
  });

  const badge = (el: HTMLElement) => el.shadowRoot!.querySelector('.badge');

  it('shows only the interval timer due first, before any alarm or reminder', async () => {
    const el = await pill([
      timer({ expires: '2026-12-02T14:01:00Z', timer_class: 'alarm' }),
      timer({ expires: '2026-12-02T15:00:00Z' }),
      timer({ expires: '2026-12-02T14:04:30Z' }),
      timer({ expires: '2026-12-02T14:10:00Z', timer_class: 'reminder' }),
    ]);
    expect(values(el)).toEqual(['4:30']);
    expect(el.shadowRoot!.querySelectorAll('.timer')).toHaveLength(1);
  });

  it('shows a sounding interval timer, since it expired first', async () => {
    const el = await pill([
      timer({ expires: '2026-12-02T14:04:30Z' }),
      timer({ expires: '2026-12-02T13:59:00Z', status: 'sounding' }),
    ]);
    expect(values(el)).toEqual(['0:00']);
    expect(el.shadowRoot!.querySelector('.sounding')).not.toBeNull();
  });

  it('badges the number of active timers when two or more are running', async () => {
    const el = await pill([
      timer({ expires: '2026-12-02T14:04:30Z' }),
      timer({ expires: '2026-12-02T15:00:00Z' }),
      timer({ expires: '2026-12-02T18:30:00Z', timer_class: 'alarm' }),
      timer({ expires: '2026-12-02T13:00:00Z', status: 'expired' }),
    ]);
    expect(badge(el)?.textContent).toBe('3');
    expect(el.shadowRoot!.querySelector('.pill')!.getAttribute('aria-label')).toBe(
      '3 timers running',
    );
  });

  it('has no badge for a single timer', async () => {
    const el = await pill([timer({ expires: '2026-12-02T14:04:30Z' })]);
    expect(badge(el)).toBeNull();
    expect(el.shadowRoot!.querySelector('.pill')!.hasAttribute('aria-label')).toBe(false);
  });

  it('shows the name when set', async () => {
    const el = await pill([timer({ expires: '2026-12-02T15:01:05Z', name: 'Pasta' })], {
      show_name: true,
    });
    expect(values(el)).toEqual(['1:01:05']);
    expect(el.shadowRoot!.querySelector('.name')?.textContent).toBe('Pasta');
  });

  it('ignores an old count, which the editor drops', async () => {
    const el = await pill(
      [timer({ expires: '2026-12-02T14:04:30Z' }), timer({ expires: '2026-12-02T15:00:00Z' })],
      { count: 2 },
    );
    expect(values(el)).toEqual(['4:30']);
    const { getHeaderElement } = await import('../src/header/elements');
    expect(getHeaderElement('timers')!.normalize!({ type: 'timers', count: 2 } as never)).toEqual({
      type: 'timers',
    });
  });

  it('shows the next alarm when no interval timer runs: time of day, or weekday', async () => {
    let el = await pill([
      timer({ expires: '2026-12-04T07:00:00Z', timer_class: 'reminder' }),
      timer({ expires: '2026-12-02T18:30:00Z', timer_class: 'alarm' }),
    ]);
    expect(values(el)).toEqual(['18:30']);
    document.body.innerHTML = '';
    el = await pill([timer({ expires: '2026-12-04T07:00:00Z', timer_class: 'reminder' })]);
    expect(values(el)).toEqual(['Fri 07:00']);
  });

  it('counts down each second using the server time delta', async () => {
    const el = await pill([timer({ expires: '2026-12-02T14:01:00Z' })], {}, 10_000);
    expect(values(el)).toEqual(['0:50']);
    await vi.advanceTimersByTimeAsync(1000);
    await el.updateComplete;
    expect(values(el)).toEqual(['0:49']);
  });
});

describe('header clock', () => {
  async function headerClock(clock: Record<string, unknown>, status?: VAStatus) {
    vi.setSystemTime(new Date('2026-12-02T14:05:09Z'));
    const { card, header } = await createCard({ elements: [{ type: 'clock', ...clock }] }, status);
    const el = header.shadowRoot!.querySelector('va-card-header-clock') as HTMLElement & {
      updateComplete: Promise<boolean>;
    };
    await el?.updateComplete;
    return { card, header, el };
  }
  const text = (el: HTMLElement) =>
    el.shadowRoot!.querySelector('.clock')!.textContent!.replace(/\s+/g, ' ').trim();

  it('is only shown when added', async () => {
    const { header } = await createCard({ elements: [{ type: 'weather' }] });
    expect(header.shadowRoot!.querySelector('va-card-header-clock')).toBeNull();
  });

  it('shows the time only, in the middle by default', async () => {
    const { header, el } = await headerClock({});
    expect(zone(header, 'center').contains(el)).toBe(true);
    expect(text(el)).toBe('14:05'); // mock profile is 24h
    expect(el.shadowRoot!.querySelector('.date')).toBeNull();
  });

  it('supports seconds and font size', async () => {
    const { el } = await headerClock({ show_seconds: true, font_size: '2rem' });
    expect(text(el)).toBe('14:05:09');
    expect((el.shadowRoot!.querySelector('.clock') as HTMLElement).style.fontSize).toBe('2rem');
  });

  it('follows the View Assist device time format, with no AM/PM in 12h', async () => {
    const { el } = await headerClock(
      { show_seconds: true },
      { config: { dashboard: { display_settings: { time_format: 'hour_12' } } } },
    );
    expect(text(el)).toBe('2:05:09');
    expect(el.shadowRoot!.querySelector('.period')).toBeNull();
  });

  it('ignores an old time_format option', async () => {
    const { el } = await headerClock({ time_format: '12' } as never);
    expect(text(el)).toBe('14:05'); // mock profile is 24h
  });

  it('renders the elements of a zone in list order', async () => {
    const { header } = await createCard(
      {
        elements: [
          { type: 'timers' },
          { type: 'weather', entity: 'weather.home', position: 'center' },
          { type: 'clock' },
        ],
      },
      { timers: [] },
    );
    const tags = [...zone(header, 'center').children].map((c) => c.tagName.toLowerCase());
    expect(tags).toEqual([
      'va-card-header-timers',
      'va-card-header-weather',
      'va-card-header-clock',
    ]);
  });

  it('fires its tap action', async () => {
    const tap_action = { action: 'navigate', navigation_path: '/view-assist/clock' };
    const { card, el } = await headerClock({ tap_action });
    const handler = vi.fn();
    card.addEventListener('hass-action', handler);
    (el.shadowRoot!.querySelector('.clock') as HTMLElement).click();
    expect(handler.mock.calls[0][0].detail.config).toEqual({ tap_action });
  });
});

describe('View Assist status icons in the header', () => {
  const va: VAStatus = { entity_id: 'sensor.va', status_icons: ['dnd', 'view:music|music'] };

  it('are only shown when added', async () => {
    const { header } = await createCard({ elements: [{ type: 'weather' }] }, va);
    expect(header.shadowRoot!.querySelector('.va-icon')).toBeNull();
  });

  it('render the device status items in the chosen zone, in list order', async () => {
    const { header } = await createCard(
      {
        elements: [
          { type: 'status_icon', icon: 'mdi:star', attribute: 'entity_id', position: 'left' },
          { type: 'view_assist_icons', position: 'left' },
        ],
      },
      va,
    );
    const icons = [...zone(header, 'left').querySelectorAll('ha-icon')] as (HTMLElement & {
      icon: string;
    })[];
    expect(icons.map((i) => i.icon)).toEqual(['mdi:star', 'mdi:minus-circle', 'mdi:music']);
  });

  it('update as View Assist changes its status icons', async () => {
    const { card, header } = await createCard({ elements: [{ type: 'view_assist_icons' }] }, va);
    expect(header.shadowRoot!.querySelectorAll('.va-icon')).toHaveLength(2);

    setStatus({ ...va, status_icons: ['mic'] });
    await vi.advanceTimersByTimeAsync(1000);
    await card.updateComplete;
    await header.updateComplete;
    const icons = header.shadowRoot!.querySelectorAll('.va-icon');
    expect([...icons].map((i) => i.getAttribute('data-item'))).toEqual(['mic']);
  });

  it('fire the View Assist action on tap', async () => {
    const { card, header } = await createCard({ elements: [{ type: 'view_assist_icons' }] }, va);
    const handler = vi.fn();
    card.addEventListener('hass-action', handler);
    (header.shadowRoot!.querySelector('[data-item=dnd]') as HTMLElement).click();
    expect(handler.mock.calls[0][0].detail.config.tap_action).toEqual({
      action: 'perform-action',
      perform_action: 'view_assist.set_state',
      data: { entity_id: 'sensor.va', do_not_disturb: false },
    });
  });
});

describe('header weather alignment', () => {
  it('sizes the icon and temperature boxes to their content so they centre together', async () => {
    await import('../src/header/weather');
    const css = String(
      (customElements.get('va-card-header-weather') as unknown as { styles: unknown }).styles,
    );
    expect(css).toMatch(/\.weather \{[^}]*align-items: center/);
    expect(css).toMatch(/ha-state-icon \{[^}]*--ha-icon-display: block;[^}]*line-height: 0;/);
    expect(css).toMatch(/\.temperature \{[^}]*line-height: 1;/);
  });
});

describe('header weather style', () => {
  const weatherEl = async (element: Record<string, unknown>) => {
    document.body.innerHTML = '';
    const { header } = await createCard({
      elements: [{ type: 'weather', entity: 'weather.home', ...element }],
    });
    const weather = header.shadowRoot!.querySelector('va-card-header-weather') as HTMLElement & {
      updateComplete: Promise<boolean>;
    };
    await weather.updateComplete;
    return weather;
  };
  const temperature = async (element: Record<string, unknown>) =>
    (await weatherEl(element)).shadowRoot!.querySelector('.temperature')!.textContent!.trim();

  it('writes the temperature with no unit, the degree symbol or the full unit', async () => {
    expect(await temperature({})).toBe('21 °C');
    expect(await temperature({ unit: 'full' })).toBe('21 °C');
    expect(await temperature({ unit: 'degree' })).toBe('21°');
    expect(await temperature({ unit: 'none' })).toBe('21');
    expect(formatTemperature('70.5 °F', 'degree')).toBe('70.5°');
    expect(formatTemperature('21,5\u00a0°C', 'none')).toBe('21,5');
    expect(formatTemperature('280 K', 'none')).toBe('280');
  });

  it('scales the icon and text by up to 50% either way', async () => {
    const style = (el: HTMLElement) => {
      const box = el.shadowRoot!.querySelector('.weather') as HTMLElement;
      return [
        box.style.getPropertyValue('--va-header-weather-icon-scale'),
        box.style.getPropertyValue('--va-header-weather-text-scale'),
      ];
    };
    expect(style(await weatherEl({}))).toEqual(['', '']);
    expect(style(await weatherEl({ icon_size: 50, text_size: -10 }))).toEqual(['1.5', '0.9']);
    expect(sizeScale(-50)).toBe('0.5');
    expect(sizeScale(60)).toBe('1.5');
  });

  it('validates the style options', () => {
    const resolve = (element: Record<string, unknown>) => () =>
      resolveHeader({ elements: [{ type: 'weather', ...element } as never] });
    expect(resolve({ unit: 'degree', icon_size: -50, text_size: 50 })).not.toThrow();
    expect(resolve({ unit: 'kelvin' })).toThrow(/unit must be one of none, degree, full/);
    expect(resolve({ icon_size: 60 })).toThrow(/icon_size must be a number from -50 to 50/);
    expect(resolve({ text_size: 'big' })).toThrow(/text_size must be a number/);
  });

  it('labels the unit tiles with an example in the HA temperature unit', () => {
    const hass = mockHass();
    expect(weatherUnitExample('full', hass)).toBe('21 °C');
    expect(weatherUnitExample('degree', hass)).toBe('21°');
    expect(weatherUnitExample('none', hass)).toBe('21');
    const fahrenheit = {
      ...hass,
      config: { ...hass.config, unit_system: { temperature: '°F' } },
    } as typeof hass;
    expect(weatherUnitExample('full', fahrenheit)).toBe('70 °F');
    expect(weatherUnitExample('full', undefined)).toBeUndefined();
  });
});
