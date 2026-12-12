import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrateHeader, resolveHeader } from '../src/header/config';
import { migrateConfig } from '../src/migrate';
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
    expect(resolveHeader({ show: false, clock: { show_seconds: true } })).toBeUndefined();
  });

  it('shows the clock, timers, status icons and menu by default, in the fixed order', () => {
    expect(resolveHeader({})).toEqual({
      elements: [
        {
          type: 'clock',
          show: true,
          position: 'left',
          show_seconds: false,
        },
        { type: 'timers', show: true, position: 'center', show_name: false },
        { type: 'status_icons', show: true, position: 'right' },
        { type: 'menu', show: true, position: 'right', transparency: 10 },
      ],
      height: 'default',
      overlay: false,
    });
  });

  it("applies each element's options from its key", () => {
    expect(
      resolveHeader({
        weather: { show: true, position: 'right' },
        clock: { show: false },
        menu: { show: false },
        status_icons: { position: 'left' },
      })!.elements,
    ).toEqual([
      {
        type: 'weather',
        show: true,
        position: 'right',
        unit: 'full',
        icon_size: 0,
        text_size: 0,
      },
      { type: 'timers', show: true, position: 'center', show_name: false },
      { type: 'status_icons', show: true, position: 'left' },
    ]);
  });

  it('validates', () => {
    const resolve = (header: Record<string, unknown>) => () => resolveHeader(header);
    expect(resolve({ clock: 'big' })).toThrow(/header.clock must be a set of options/);
    expect(resolve({ weather: { position: 'top' } })).toThrow(
      /header.weather: position must be one of left, center, right/,
    );
    // An old count is ignored (the pill shows one timer).
    expect(resolve({ timers: { count: 3 } })).not.toThrow();
    // An old time_format is ignored.
    expect(resolve({ clock: { time_format: '36' } })).not.toThrow();
    expect(resolve({ clock: { font_size: 'huge' } })).toThrow(/header.clock: font_size/);
    expect(resolve({ clock: { show: 'no' } })).toThrow(/show must be true or false/);
    expect(resolve({ status_icons: { position: 'top' } })).toThrow(/header.status_icons: position/);
    // An older elements list is checked as written.
    expect(resolve({ elements: {} })).toThrow(/header.elements must be a list/);
    expect(resolve({ elements: [{}] })).toThrow(/header.elements\[0\]: each element needs a type/);
    expect(resolve({ elements: [{ type: 'radio' }] })).toThrow(/unknown element type "radio"/);
    // Custom status icons were removed: old ones load, and are dropped.
    expect(resolve({ elements: [{ type: 'status_icon', icon: 'mdi:x' }] })).not.toThrow();
  });
});

describe('header size and overlay', () => {
  it('defaults to the default size, not overlaid, and validates both', () => {
    const none = Object.fromEntries(
      ['clock', 'weather', 'timers', 'status_icons', 'menu'].map((type) => [type, { show: false }]),
    );
    expect(resolveHeader(none)).toEqual({
      elements: [],
      height: 'default',
      overlay: false,
    });
    expect(resolveHeader({ height: 'large', overlay: true, ...none })).toEqual({
      elements: [],
      height: 'large',
      overlay: true,
    });
    expect(() => resolveHeader({ height: 64 } as never)).toThrow(
      /header: height must be one of small, default, large/,
    );
    expect(() => resolveHeader({ overlay: 'yes' } as never)).toThrow(
      /header: overlay must be true or false/,
    );
  });

  it.each(['small', 'default', 'large', 'x_large'])('sizes the header %s', async (height) => {
    const { header } = await createCard({ height, clock: {} });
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
    const { header } = await createCard({ clock: {} });
    expect(header.classList.contains('overlay')).toBe(false);
  });

  it('overlays the content when set', async () => {
    const { header } = await createCard({ overlay: true, clock: {} });
    expect(header.classList.contains('overlay')).toBe(true);
  });
});

describe('header migration', () => {
  it('moves an elements list to a key per element, leaving defaults out', () => {
    expect(
      migrateHeader({
        height: 'large',
        elements: [
          { type: 'menu' },
          { type: 'status_icon', icon: 'mdi:x', attribute: 'muted' },
          { type: 'clock', show_seconds: true },
          { type: 'clock' },
          { type: 'weather', unit: 'degree' },
        ],
      }),
    ).toEqual({
      height: 'large',
      clock: { show_seconds: true },
      // Listed, so on (its default is off).
      weather: { show: true, unit: 'degree' },
      // Unlisted timers were off; unlisted status icons on (their default: no key).
      timers: { show: false },
    });
  });

  it('renames the View Assist icons element to status_icons', () => {
    expect(migrateHeader({ elements: [{ type: 'view_assist_icons', position: 'left' }] })).toEqual({
      timers: { show: false },
      status_icons: { position: 'left' },
    });
  });

  it('turns the keys from before the list into the current ones', () => {
    expect(
      migrateHeader({
        // show_menu is gone: VA's menu button is never shown.
        view_assist_icons: { show: true, show_menu: false },
        status_icons: [{ icon: 'mdi:x', attribute: 'muted' }],
        timers: { position: 'right', count: 1 },
        clock: { show: true, time_format: '24' },
        weather: { entity: 'weather.home' },
      }),
    ).toEqual({
      timers: { position: 'right' },
      weather: { entity: 'weather.home' },
    });
    // The View Assist icons were off unless shown.
    expect(migrateHeader({ view_assist_icons: {} })).toEqual({ status_icons: { show: false } });
  });

  it('leaves current headers alone', () => {
    const header = { clock: { show: false }, weather: { show: true }, status_icons: {} };
    expect(migrateHeader(header)).toBe(header);
    expect(migrateHeader({})).toEqual({});
  });

  it('migrates old headers in the card and the editor config', () => {
    expect(
      migrateConfig({
        type: 'custom:view-assist-card',
        header: { elements: [{ type: 'clock' }, { type: 'timers' }] } as never,
      }).header,
    ).toEqual({});
  });
});

describe('header rendering', () => {
  it('places items in their zones', async () => {
    const { header } = await createCard(
      {
        weather: { show: true, entity: 'weather.home', position: 'right' },
        timers: { position: 'left' },
        clock: { position: 'center' },
        menu: { show: false },
      },
      { muted: true, timers: [] },
    );
    expect(zone(header, 'right').querySelector('va-card-header-weather')).not.toBeNull();
    expect(zone(header, 'left').querySelector('va-card-header-timers')).not.toBeNull();
    expect(zone(header, 'center').querySelector('va-card-header-clock')).not.toBeNull();
    expect(header.shadowRoot!.querySelector('.menu-button')).toBeNull();
  });

  async function tapWeather(path: string | null | undefined, tap_action?: unknown) {
    const { card, header } = await createCard(
      { weather: { show: true, entity: 'weather.home', tap_action } },
      { entity_id: 'sensor.kitchen_va', config: { dashboard: { weather: path } } },
    );
    const weather = zone(header, 'left').querySelector('va-card-header-weather')!;
    await (weather as unknown as { updateComplete: Promise<boolean> }).updateComplete;
    const handler = vi.fn();
    card.addEventListener('hass-action', handler);
    const box = weather.shadowRoot!.querySelector('.weather') as HTMLElement;
    box.click();
    return { box, handler };
  }

  it("navigates the device to its weather view with View Assist's service when tapped", async () => {
    // An old tap action is ignored (and dropped by the editor); a missing slash is added.
    const { box, handler } = await tapWeather('view-assist/weather', { action: 'more-info' });
    expect(box.getAttribute('role')).toBe('button');
    expect(handler.mock.calls[0][0].detail).toEqual({
      action: 'tap',
      config: {
        tap_action: {
          action: 'perform-action',
          perform_action: 'view_assist.navigate',
          data: { device: 'sensor.kitchen_va', path: 'view-assist/weather' /* as configured */ },
        },
      },
    });
    const { getHeaderElement } = await import('../src/header/elements');
    const weather = getHeaderElement('weather')!;
    expect(weather.tapAction).toBe(false);
    expect(
      weather.normalize!({ type: 'weather', tap_action: { action: 'more-info' } } as never),
    ).toEqual({ type: 'weather' });
  });

  it('is not tappable without a weather view', async () => {
    const { box, handler } = await tapWeather(null);
    expect(handler).not.toHaveBeenCalled();
    expect(box.hasAttribute('role')).toBe(false);
  });

  it('falls back to the View Assist weather entity', async () => {
    const { header } = await createCard(
      { weather: { show: true } },
      { config: { default: { weather_entity: 'weather.va' } } },
    );
    const weather = zone(header, 'left').querySelector('va-card-header-weather') as HTMLElement & {
      entity?: string;
    };
    expect(weather.entity).toBe('weather.va');
  });

  it('shows temperature with the weather icon', async () => {
    const { header } = await createCard({
      weather: { show: true, entity: 'weather.home' },
    });
    const weather = zone(header, 'left').querySelector('va-card-header-weather')!;
    await (weather as unknown as { updateComplete: Promise<boolean> }).updateComplete;
    expect(weather.shadowRoot!.querySelector('ha-state-icon')).not.toBeNull();
    expect(weather.shadowRoot!.querySelector('.temperature')?.textContent?.trim()).toBe('21 °C');
  });
});

describe('timers pill', () => {
  async function pill(timers: VATimer[], config: Record<string, unknown> = {}, delta = 0) {
    const { header } = await createCard({ timers: { ...config } }, { timers });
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
      { timers: { ...config } },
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

  it('passes the path exactly as configured, without adding a leading slash', async () => {
    const { handler } = await tapPill({}, 'view-assist/alarm');
    expect(handler.mock.calls[0][0].detail.config.tap_action.data.path).toBe('view-assist/alarm');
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
    const { card, header } = await createCard({ clock: { ...clock } }, status);
    const el = header.shadowRoot!.querySelector('va-card-header-clock') as HTMLElement & {
      updateComplete: Promise<boolean>;
    };
    await el?.updateComplete;
    return { card, header, el };
  }
  const text = (el: HTMLElement) =>
    el.shadowRoot!.querySelector('.clock')!.textContent!.replace(/\s+/g, ' ').trim();

  it('is on unless turned off', async () => {
    let { header } = await createCard({ weather: { show: true } });
    expect(header.shadowRoot!.querySelector('va-card-header-clock')).not.toBeNull();
    document.body.innerHTML = '';
    ({ header } = await createCard({ clock: { show: false } }));
    expect(header.shadowRoot!.querySelector('va-card-header-clock')).toBeNull();
  });

  it('shows the time only, on the left by default', async () => {
    const { header, el } = await headerClock({});
    expect(zone(header, 'left').contains(el)).toBe(true);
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

  it('renders the elements of a zone in the fixed order, whatever the key order', async () => {
    const { header } = await createCard(
      {
        timers: {},
        weather: { show: true, entity: 'weather.home', position: 'center' },
        clock: { position: 'center' },
      },
      { timers: [] },
    );
    const tags = [...zone(header, 'center').children].map((c) => c.tagName.toLowerCase());
    expect(tags).toEqual([
      'va-card-header-clock',
      'va-card-header-weather',
      'va-card-header-timers',
    ]);
  });

  it("navigates the device to its home view with View Assist's service when tapped", async () => {
    // An old tap action is ignored (and dropped by the editor); a missing slash is added.
    const { card, el } = await headerClock(
      { tap_action: { action: 'navigate', navigation_path: '/elsewhere' } },
      { entity_id: 'sensor.kitchen_va', config: { dashboard: { home: 'view-assist/clock' } } },
    );
    const handler = vi.fn();
    card.addEventListener('hass-action', handler);
    const box = el.shadowRoot!.querySelector('.clock') as HTMLElement;
    expect(box.getAttribute('role')).toBe('button');
    box.click();
    expect(handler.mock.calls[0][0].detail).toEqual({
      action: 'tap',
      config: {
        tap_action: {
          action: 'perform-action',
          perform_action: 'view_assist.navigate',
          data: { device: 'sensor.kitchen_va', path: 'view-assist/clock' /* as configured */ },
        },
      },
    });
    const { getHeaderElement } = await import('../src/header/elements');
    const clock = getHeaderElement('clock')!;
    expect(clock.tapAction).toBe(false);
    expect(clock.normalize!({ type: 'clock', tap_action: { action: 'none' } } as never)).toEqual({
      type: 'clock',
    });
  });

  it('is not tappable without a home view or off-device', async () => {
    const { card, el } = await headerClock({});
    const handler = vi.fn();
    card.addEventListener('hass-action', handler);
    const box = el.shadowRoot!.querySelector('.clock') as HTMLElement;
    box.click();
    expect(handler).not.toHaveBeenCalled();
    expect(box.hasAttribute('role')).toBe(false);
  });
});

describe('View Assist status icons in the header', () => {
  const va: VAStatus = { entity_id: 'sensor.va', status_icons: ['dnd', 'view:music|music'] };

  it('are on unless turned off', async () => {
    let { header } = await createCard({ weather: { show: true } }, va);
    expect(header.shadowRoot!.querySelector('.va-icon')).not.toBeNull();
    document.body.innerHTML = '';
    ({ header } = await createCard({ status_icons: { show: false } }, va));
    expect(header.shadowRoot!.querySelector('.va-icon')).toBeNull();
  });

  it('render the device status items in the chosen zone, in order', async () => {
    const { header } = await createCard({ status_icons: { position: 'left' } }, va);
    const icons = [...zone(header, 'left').querySelectorAll('ha-icon')] as (HTMLElement & {
      icon: string;
    })[];
    expect(icons.map((i) => i.icon)).toEqual(['mdi:minus-circle', 'mdi:music']);
  });

  it('update as View Assist changes its status icons', async () => {
    const { card, header } = await createCard({ status_icons: {} }, va);
    expect(header.shadowRoot!.querySelectorAll('.va-icon')).toHaveLength(2);

    setStatus({ ...va, status_icons: ['mic'] });
    await vi.advanceTimersByTimeAsync(1000);
    await card.updateComplete;
    await header.updateComplete;
    const icons = header.shadowRoot!.querySelectorAll('.va-icon');
    expect([...icons].map((i) => i.getAttribute('data-item'))).toEqual(['mic']);
  });

  it('group together, spaced by a fraction of the icon size', async () => {
    const { card, header } = await createCard({ status_icons: {} }, va);
    const group = header.shadowRoot!.querySelector('.zone.right > .status-icons')!;
    expect(group.querySelectorAll('.va-icon')).toHaveLength(2);
    const css = String(
      (customElements.get('va-card-header') as unknown as { styles: unknown }).styles,
    );
    const rule = css.match(/\n\s*\.status-icons \{([^}]*)\}/)![1];
    expect(rule).toMatch(/gap: var\(\s*--va-header-status-icon-gap,\s*calc\(\s*0\.15 \*/);
    // No icons: no empty group adding a gap to its zone.
    setStatus({ ...va, status_icons: [] });
    await vi.advanceTimersByTimeAsync(1000);
    await card.updateComplete;
    await header.updateComplete;
    expect(header.shadowRoot!.querySelector('.status-icons')).toBeNull();
  });

  it('fire the View Assist action on tap', async () => {
    const { card, header } = await createCard({ status_icons: {} }, va);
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
      weather: { show: true, entity: 'weather.home', ...element },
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
      resolveHeader({ weather: { show: true, ...element } as never });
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
