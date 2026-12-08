import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HomeAssistant } from '../src/types/ha';
import '../src/view-assist-card';
import type { ViewAssistCard } from '../src/view-assist-card';
import type { VAStatus } from '../src/viewassist/types';
import { clearForecastCache, toForecastDays, type ForecastEntry } from '../src/utils/weather';
import { weatherWidget } from '../src/widgets/weather';
import { mockEntity, mockHass } from './helpers';

type Updatable = HTMLElement & { updateComplete: Promise<boolean> };

// Wednesday 2 Dec 2026, 10:00 UTC; the mock HA uses the server time zone (UTC).
const NOW = new Date('2026-12-02T10:00:00Z');

const daily: ForecastEntry[] = [
  { datetime: '2026-12-01T00:00:00Z', condition: 'rainy', temperature: 9, templow: 4 }, // past
  {
    datetime: '2026-12-02T00:00:00Z',
    condition: 'sunny',
    temperature: 12,
    templow: 5,
    precipitation_probability: 0,
  },
  {
    datetime: '2026-12-03T00:00:00Z',
    condition: 'rainy',
    temperature: 10,
    templow: 6,
    precipitation_probability: 80,
  },
  { datetime: '2026-12-04T00:00:00Z', condition: 'cloudy', temperature: 8, templow: 2 },
  { datetime: '2026-12-05T00:00:00Z', condition: 'snowy', temperature: 3, templow: -2 },
  { datetime: '2026-12-06T00:00:00Z', condition: 'partlycloudy', temperature: 7.6, templow: 1 },
  { datetime: '2026-12-07T00:00:00Z', condition: 'sunny', temperature: 11, templow: 3 },
];

// 09:00-20:00 UTC on 2 Dec; 09:00 is already past at NOW.
const hourly: ForecastEntry[] = Array.from({ length: 12 }, (_, i) => ({
  datetime: `2026-12-02T${String(9 + i).padStart(2, '0')}:00:00Z`,
  condition: i < 6 ? 'sunny' : 'rainy',
  temperature: 5 + i,
  precipitation_probability: i < 6 ? 0 : 40,
  is_daytime: i < 7,
}));

function weatherHass(features = 1, language = 'en', time_format = 'language') {
  const unsubscribe = vi.fn();
  const subscribeMessage = vi.fn(
    async (callback: (msg: unknown) => void, msg: { forecast_type: string }) => {
      callback({
        type: msg.forecast_type,
        forecast: msg.forecast_type === 'hourly' ? hourly : daily,
      });
      return unsubscribe;
    },
  );
  const hass = mockHass(
    [
      mockEntity('weather.home', 'partlycloudy', {
        friendly_name: 'Home',
        temperature: 11.4,
        temperature_unit: '°C',
        apparent_temperature: 9.8,
        humidity: 71,
        wind_speed: 14,
        supported_features: features,
      }),
      mockEntity('weather.va', 'rainy', { temperature: 5, supported_features: 1 }),
    ],
    { time_zone: 'server', language, time_format },
  );
  hass.connection = { subscribeMessage } as unknown as HomeAssistant['connection'];
  hass.formatEntityState = (s) => (s.state === 'partlycloudy' ? 'Partly cloudy' : s.state);
  hass.formatEntityAttributeValue = (s, attr) =>
    `${s.attributes[attr]}${attr === 'humidity' ? ' %' : ' km/h'}`;
  return { hass, subscribeMessage, unsubscribe };
}

/** The View Assist device status, which provides the weather entity. */
const DEVICE: VAStatus = { config: { default: { weather_entity: 'weather.home' } } };

async function createCard(
  options: Record<string, unknown>,
  hass: HomeAssistant,
  va: VAStatus | null = DEVICE,
) {
  window.viewassist = va ? { config: va } : undefined;
  const card = document.createElement('view-assist-card') as ViewAssistCard;
  card.setConfig({
    type: 'custom:view-assist-card',
    layout: { type: 'grid', columns: 1, rows: 1 },
    widgets: [{ type: 'weather', ...options }],
  });
  card.hass = hass;
  document.body.appendChild(card);
  await card.updateComplete;
  const el = card.shadowRoot!.querySelector('va-card-widget-weather') as Updatable;
  await el.updateComplete;
  await vi
    .waitFor(() => expect(el.shadowRoot!.querySelectorAll('.day').length).toBeGreaterThan(0), {
      timeout: 500,
    })
    .catch(() => undefined);
  await el.updateComplete;
  return { card, el };
}

const texts = (el: HTMLElement, selector: string) =>
  [...el.shadowRoot!.querySelectorAll(selector)].map((n) =>
    n.textContent!.replace(/\s+/g, ' ').trim(),
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  document.body.innerHTML = '';
  window.viewassist = undefined;
  clearForecastCache();
  vi.useRealTimers();
});

describe('weather widget', () => {
  it('subscribes to the daily forecast', async () => {
    const { hass, subscribeMessage } = weatherHass();
    await createCard({}, hass);
    expect(subscribeMessage).toHaveBeenCalledOnce();
    expect(subscribeMessage.mock.calls[0][1]).toEqual({
      type: 'weather/subscribe_forecast',
      forecast_type: 'daily',
      entity_id: 'weather.home',
    });
  });

  it('shows current conditions', async () => {
    const { hass } = weatherHass();
    const { el } = await createCard({}, hass);
    expect(texts(el, '.temperature')).toEqual(['11°C']);
    expect(texts(el, '.condition')).toEqual(['Partly cloudy']);
    expect(texts(el, '.hilo')).toEqual(['H 12° · L 5°']);
    expect(texts(el, '.detail')).toEqual(['10°', '71 %', '14 km/h']);
  });

  it('puts the icon and temperature above the condition and details', async () => {
    const { hass } = weatherHass();
    const { el } = await createCard({}, hass);
    const current = el.shadowRoot!.querySelector('.current')!;
    expect([...current.children].map((c) => c.className)).toEqual(['hero', 'hero-text']);
    expect(current.querySelector('.hero .hero-icon')).not.toBeNull();
    expect(current.querySelector('.hero .temperature')).not.toBeNull();
    expect(current.querySelector('.hero-text .condition')).not.toBeNull();
  });

  it('shows the next 5 days after today with short day names, highs and lows', async () => {
    const { hass } = weatherHass();
    const { el } = await createCard({}, hass);
    // Today is only shown with the current conditions (its high and low too).
    expect(texts(el, '.day-name')).toEqual(['Thu', 'Fri', 'Sat', 'Sun', 'Mon']);
    expect(texts(el, '.high')).toEqual(['10°', '8°', '3°', '8°', '11°']);
    expect(texts(el, '.low')).toEqual(['6°', '2°', '-2°', '1°', '3°']);
    expect(texts(el, '.hilo')).toEqual(['H 12° · L 5°']);
    const icons = [...el.shadowRoot!.querySelectorAll('.day-icon')].map((i) =>
      i.getAttribute('class'),
    );
    expect(icons[0]).toContain('cond-rainy');
    expect(texts(el, '.precip:not(.hidden)')).toEqual(['80%']);
  });

  it('localises day names', async () => {
    const { hass } = weatherHass(1, 'de');
    const { el } = await createCard({ days: 3 }, hass);
    const names = texts(el, '.day-name');
    // ICU versions differ on the trailing period for German short weekdays.
    expect(names).toEqual([
      expect.stringMatching(/^Do\.?$/),
      expect.stringMatching(/^Fr\.?$/),
      expect.stringMatching(/^Sa\.?$/),
    ]);
  });

  it('shows the high larger than the low, without a range bar', async () => {
    const { hass } = weatherHass();
    const { el } = await createCard({}, hass);
    const temps = el.shadowRoot!.querySelector('.day .temps')!;
    expect([...temps.children].map((c) => c.className)).toEqual(['high', 'low']);
    expect(el.shadowRoot!.querySelector('.range, .range-fill')).toBeNull();
  });

  it("uses the View Assist device's weather entity", async () => {
    const { hass, subscribeMessage } = weatherHass();
    const { el } = await createCard({}, hass, {
      config: { default: { weather_entity: 'weather.va' } },
    });
    expect(subscribeMessage.mock.calls[0][1]).toMatchObject({ entity_id: 'weather.va' });
    expect(el.shadowRoot!.querySelector('.hero-icon')!.getAttribute('class')).toContain(
      'cond-rainy',
    );
  });

  it('falls back to twice-daily forecasts merged into days', () => {
    const days = toForecastDays(
      [
        {
          datetime: '2026-12-03T06:00:00Z',
          condition: 'rainy',
          temperature: 9,
          is_daytime: true,
          precipitation_probability: 60,
        },
        {
          datetime: '2026-12-03T18:00:00Z',
          condition: 'cloudy',
          temperature: 3,
          is_daytime: false,
        },
      ],
      'twice_daily',
      'UTC',
    );
    expect(days).toEqual([
      expect.objectContaining({
        key: '2026-12-03',
        condition: 'rainy',
        high: 9,
        low: 3,
        precipitation: 60,
      }),
    ]);
  });

  it('picks twice_daily when daily is not supported', async () => {
    const { hass, subscribeMessage } = weatherHass(4);
    await createCard({}, hass);
    expect(subscribeMessage.mock.calls[0][1]).toMatchObject({ forecast_type: 'twice_daily' });
  });

  it('warns when the device has no weather entity, or there is no device', async () => {
    const { hass } = weatherHass();
    const { el } = await createCard({}, hass, { config: { default: {} } });
    expect(texts(el, 'ha-alert')[0]).toContain('No weather entity');
    document.body.innerHTML = '';
    const offDevice = await createCard({}, hass, null);
    expect(texts(offDevice.el, 'ha-alert')[0]).toContain('No weather entity');
  });

  it('ignores an entity option left in older configs, and drops it on the next edit', async () => {
    const { hass, subscribeMessage } = weatherHass();
    await createCard({ entity: 'weather.va' }, hass);
    expect(subscribeMessage.mock.calls[0][1]).toMatchObject({ entity_id: 'weather.home' });
    expect(weatherWidget.normalize!({ type: 'weather', entity: 'weather.va' })).toEqual({
      type: 'weather',
    });
    expect(
      JSON.stringify(
        weatherWidget.schema(
          (k) => k,
          { type: 'weather' },
          (k) => k,
        ),
      ),
    ).not.toContain('"entity"');
  });

  it('unsubscribes when removed', async () => {
    const { hass, unsubscribe } = weatherHass();
    await createCard({}, hass);
    document.body.innerHTML = '';
    await Promise.resolve();
    await Promise.resolve();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it('only re-renders for its own entity', async () => {
    const { hass } = weatherHass();
    const { card, el } = await createCard({}, hass);
    const render = vi.spyOn(el as unknown as { render: () => unknown }, 'render');
    card.hass = { ...hass, states: { ...hass.states, 'light.x': mockEntity('light.x', 'on') } };
    await card.updateComplete;
    await el.updateComplete;
    expect(render).not.toHaveBeenCalled();
  });

  it('lists in the editor by its layout', () => {
    const t = (key: string) => key;
    expect(weatherWidget.describe!(t, { type: 'weather' })).toBe('options.layout.full');
    expect(weatherWidget.describe!(t, { type: 'weather', layout: 'panel' })).toBe(
      'options.layout.panel',
    );
  });
});

describe('weather widget layouts', () => {
  it('uses the full layout by default', async () => {
    const { hass } = weatherHass();
    const { el } = await createCard({}, hass);
    expect(el.dataset.layout).toBe('full');
    expect(el.shadowRoot!.querySelector('.forecast')).not.toBeNull();
    expect(el.shadowRoot!.querySelector('.day-list')).toBeNull();
  });

  it('shows the current weather on top and the days listed below it as a panel', async () => {
    const { hass } = weatherHass();
    const { el } = await createCard({ layout: 'panel' }, hass);
    expect(el.dataset.layout).toBe('panel');
    const weather = el.shadowRoot!.querySelector('.weather')!;
    expect(weather.classList.contains('panel')).toBe(true);
    expect([...weather.children].map((c) => c.className.trim())).toEqual(['current', 'day-list']);
    expect(el.shadowRoot!.querySelector('.forecast')).toBeNull();
    const rows = [...el.shadowRoot!.querySelectorAll('.day-row')];
    expect(rows).toHaveLength(5);
    expect(texts(el, '.day-row .day-name')).toEqual(['Thu', 'Fri', 'Sat', 'Sun', 'Mon']);
    expect(texts(el, '.day-row .high')).toEqual(['10°', '8°', '3°', '8°', '11°']);
    expect(texts(el, '.day-row .low')).toEqual(['6°', '2°', '-2°', '1°', '3°']);
    expect(rows[0].querySelector('.temps')).not.toBeNull();
    expect(rows[0].querySelector('.range')).toBeNull();
    expect(texts(el, '.day-row .precip:not(.hidden)')).toEqual(['80%']);
  });

  it('honours the number of days in the panel', async () => {
    const { hass } = weatherHass();
    const { el } = await createCard({ layout: 'panel', days: 3 }, hass);
    expect(el.shadowRoot!.querySelectorAll('.day-row')).toHaveLength(3);
  });

  it('shows no hourly forecast in the panel, and does not fetch it', async () => {
    const { hass, subscribeMessage } = weatherHass(3);
    const { el } = await createCard({ layout: 'panel', show_hourly: true }, hass);
    expect(el.shadowRoot!.querySelector('.hourly')).toBeNull();
    expect(subscribeMessage.mock.calls.map((c) => c[1].forecast_type)).toEqual(['daily']);
  });

  it('holds the panel space with empty rows until data arrives', async () => {
    const { hass } = weatherHass();
    hass.connection = {
      subscribeMessage: vi.fn(() => new Promise(() => undefined)),
    } as unknown as HomeAssistant['connection'];
    const { el } = await createCard({ layout: 'panel' }, hass);
    const list = el.shadowRoot!.querySelector('.day-list')!;
    expect(list.classList.contains('placeholder')).toBe(true);
    expect(list.querySelectorAll('.day-row')).toHaveLength(5);
  });
});

describe('weather widget element mode', () => {
  const element = (el: HTMLElement) =>
    el.shadowRoot!.querySelector('va-card-header-weather') as
      (Updatable & { entity: string; config: Record<string, unknown> }) | null;

  it('shows the header weather element for the device entity, without a forecast', async () => {
    const { hass, subscribeMessage } = weatherHass(3);
    hass.formatEntityAttributeValue = (s, attr) => `${s.attributes[attr]} °C`;
    const { el } = await createCard(
      {
        layout: 'element',
        unit: 'degree',
        icon_font_size: 120,
        temperature_font_size: '5rem',
        temperature_font_weight: 'bold',
      },
      hass,
    );
    expect(el.dataset.layout).toBe('element');
    expect(el.shadowRoot!.querySelector('.weather')!.classList.contains('element')).toBe(true);
    expect(el.shadowRoot!.querySelector('.forecast, .day-list, .current')).toBeNull();
    expect(subscribeMessage).not.toHaveBeenCalled();
    const header = element(el)!;
    await header.updateComplete;
    expect(header.entity).toBe('weather.home');
    // No size changes: the sizes are set on the box around it.
    expect(header.config).toEqual({ type: 'weather', unit: 'degree' });
    const box = el.shadowRoot!.querySelector('.weather') as HTMLElement;
    expect(box.style.getPropertyValue('--va-header-icon-size')).toBe('120px');
    expect(box.style.fontSize).toBe('5rem');
    expect(box.style.fontWeight).toBe('700');
    expect(header.shadowRoot!.querySelector('.temperature')!.textContent!.trim()).toBe('11.4°');
    expect(header.shadowRoot!.querySelector('[role="button"]')).toBeNull();
    expect(
      (header.shadowRoot!.querySelector('.weather') as HTMLElement).style.getPropertyValue(
        '--va-header-weather-icon-scale',
      ),
    ).toBe('');
  });

  it('sizes the element from the card width by default, not the box', async () => {
    const { hass } = weatherHass();
    const { el } = await createCard({ layout: 'element' }, hass);
    const box = el.shadowRoot!.querySelector('.weather') as HTMLElement;
    expect(box.style.fontSize).toBe('');
    expect(box.style.getPropertyValue('--va-header-icon-size')).toBe('');
    const css = (
      customElements.get('va-card-widget-weather') as unknown as { styles: unknown[] }
    ).styles
      .map(String)
      .join('\n');
    expect(css).toContain('--va-header-icon-size: var(--va-weather-element-icon-size, 10cqi);');
    expect(css).toContain('font-size: var(--va-weather-element-font-size, 7cqi);');
    expect(css).toMatch(/:host\(\[data-layout='element'\]\) \{[^}]*container-type: normal;/);
  });

  it('shows the background around the element when set', async () => {
    const { hass } = weatherHass();
    const { el } = await createCard({ layout: 'element', show_background: true }, hass);
    expect(el.shadowRoot!.querySelector('.weather')!.classList.contains('surface')).toBe(true);
  });

  it('offers the unit tiles, sizes and temperature weight, and no forecast options', () => {
    const fields = JSON.stringify(
      weatherWidget.schema(
        (k) => k,
        { type: 'weather', layout: 'element' },
        (k) => k,
      ),
    );
    for (const name of [
      '"unit"',
      '"icon_font_size"',
      '"temperature_font_size"',
      '"temperature_font_weight"',
      'show_background',
    ]) {
      expect(fields).toContain(name);
    }
    for (const name of ['"days"', 'show_details', 'show_hourly', '"icon_size"', '"text_size"']) {
      expect(fields).not.toContain(name);
    }
    expect(
      JSON.stringify(
        weatherWidget.schema(
          (k) => k,
          { type: 'weather' },
          (k) => k,
        ),
      ),
    ).not.toContain('"unit"');
  });

  it('validates and keeps only the options that apply', () => {
    const validate = (config: Record<string, unknown>) => () =>
      weatherWidget.validate!({ type: 'weather', layout: 'element', ...config });
    expect(
      validate({
        unit: 'none',
        icon_font_size: 96,
        temperature_font_size: '10vh',
        temperature_font_weight: 'light',
      }),
    ).not.toThrow();
    // Old size changes are no error (dropped by normalize).
    expect(validate({ icon_size: 20, text_size: -10 })).not.toThrow();
    expect(validate({ unit: 'kelvin' })).toThrow(/weather: unit must be one of none, degree, full/);
    expect(validate({ icon_font_size: 'huge' })).toThrow(
      /weather: icon_font_size must be a number \(px\) or a size/,
    );
    expect(validate({ temperature_font_weight: 900 })).toThrow(
      /weather: temperature_font_weight must be one of/,
    );
    expect(
      weatherWidget.normalize!({
        type: 'weather',
        layout: 'element',
        unit: 'none',
        days: 3,
        show_details: true,
        show_hourly: true,
        hours: 8,
        icon_size: 10,
        text_size: 10,
        icon_font_size: 96,
      }),
    ).toEqual({ type: 'weather', layout: 'element', unit: 'none', icon_font_size: 96 });
    expect(
      weatherWidget.normalize!({
        type: 'weather',
        layout: 'panel',
        unit: 'none',
        icon_font_size: 96,
        temperature_font_size: 40,
        temperature_font_weight: 'bold',
      }),
    ).toEqual({ type: 'weather', layout: 'panel' });
  });
});

describe('weather widget horizontal alignment', () => {
  const root = (el: HTMLElement) => el.shadowRoot!.querySelector('.weather') as HTMLElement;

  it.each([
    ['full', 'left', 'flex-start'],
    ['panel', 'right', 'flex-end'],
    ['element', 'left', 'flex-start'],
  ])('moves the current weather across the box in the %s mode', async (layout, align, flex) => {
    const { hass } = weatherHass();
    const { el } = await createCard({ layout, align }, hass);
    expect(root(el).style.getPropertyValue('--weather-align')).toBe(flex);
    expect(root(el).style.getPropertyValue('--weather-text-align')).toBe(align);
  });

  it("keeps the mode's own alignment when unset", async () => {
    const { hass } = weatherHass();
    const { el } = await createCard({ layout: 'panel' }, hass);
    expect(root(el).style.getPropertyValue('--weather-align')).toBe('');
  });

  it('is offered in Layout and Positioning, showing the mode default, and validated', () => {
    const layoutPanel = (config: Record<string, unknown>) =>
      (
        weatherWidget.schema(
          (k) => k,
          { type: 'weather', ...config },
          (k) => k,
        )[0] as unknown as { name: string; schema: { name: string; default: string }[] }
      ).schema[0];
    expect(layoutPanel({}).name).toBe('align');
    expect(layoutPanel({}).default).toBe('left');
    expect(layoutPanel({ layout: 'panel' }).default).toBe('center');
    expect(layoutPanel({ layout: 'element' }).default).toBe('center');
    expect(() => weatherWidget.validate!({ type: 'weather', align: 'middle' as never })).toThrow(
      /weather: align must be one of left, center, right/,
    );
    // The mode's own alignment isn't saved, so it follows the mode.
    expect(weatherWidget.normalize!({ type: 'weather', layout: 'panel', align: 'center' })).toEqual(
      {
        type: 'weather',
        layout: 'panel',
      },
    );
    expect(weatherWidget.normalize!({ type: 'weather', align: 'center' })).toEqual({
      type: 'weather',
      align: 'center',
    });
  });
});

describe('weather widget background', () => {
  it('pads the content only on the background surface, with lines only their font tall', () => {
    const css = (
      customElements.get('va-card-widget-weather') as unknown as { styles: unknown[] }
    ).styles
      .map(String)
      .join('\n');
    const rule = (selector: string) =>
      css.match(new RegExp(`\\n\\s*${selector.replace(/\./g, '\\.')} \\{([^}]*)\\}`))?.[1] ?? '';
    expect(rule('.weather')).not.toMatch(/padding[a-z-]*:/);
    expect(rule('.weather')).toContain('line-height: 1;');
    expect(rule('.weather.surface')).toContain('padding-block');
    expect(rule('.weather.surface')).toContain('padding-inline');
    expect(css).not.toContain('line-height: 1.2');
  });

  it('keeps the element icon close to the temperature', () => {
    const css = (
      customElements.get('va-card-widget-weather') as unknown as { styles: unknown[] }
    ).styles
      .map(String)
      .join('\n');
    expect(css).toContain('--va-header-weather-gap: var(--va-weather-element-gap, 0.08em);');
    const header = String(
      (customElements.get('va-card-header-weather') as unknown as { styles: unknown }).styles,
    );
    expect(header).toContain('gap: var(--va-header-weather-gap, 0.3em);');
  });

  const weather = (el: HTMLElement) => el.shadowRoot!.querySelector('.weather') as HTMLElement;

  it('has no background by default', async () => {
    const { hass } = weatherHass();
    const { el } = await createCard({}, hass);
    expect(weather(el).classList.contains('surface')).toBe(false);
    expect(weather(el).style.getPropertyValue('--surface-background')).toBe('');
  });

  it.each(['full', 'panel'])('shows the theme card background in the %s layout', async (layout) => {
    const { hass } = weatherHass();
    const { el } = await createCard({ layout, show_background: true }, hass);
    expect(weather(el).classList.contains('surface')).toBe(true);
    expect(weather(el).classList.contains('solid')).toBe(true);
    expect(weather(el).style.getPropertyValue('--surface-background')).toBe(
      'var(--va-card-base-background)',
    );
  });

  it('mixes the background for transparency, using light text once mostly see-through', async () => {
    const { hass } = weatherHass();
    const { el } = await createCard({ show_background: true, transparency: 70 }, hass);
    expect(weather(el).style.getPropertyValue('--surface-background')).toBe(
      'color-mix(in srgb, var(--va-card-base-background) 30%, transparent)',
    );
    expect(weather(el).classList.contains('solid')).toBe(false);
  });

  it('ignores transparency without a background', async () => {
    const { hass } = weatherHass();
    const { el } = await createCard({ transparency: 40 }, hass);
    expect(weather(el).style.getPropertyValue('--surface-background')).toBe('');
  });
});

describe('weather widget config', () => {
  it('validates layout and transparency', () => {
    const validate = (config: Record<string, unknown>) => () =>
      weatherWidget.validate!({ type: 'weather', ...config });
    expect(validate({ layout: 'panel', transparency: 50 })).not.toThrow();
    expect(validate({ layout: 'side' })).toThrow(
      /weather: layout must be one of full, panel, element/,
    );
    expect(validate({ transparency: 120 })).toThrow(/weather: transparency must be a number/);
    expect(validate({ transparency: '50' })).toThrow(/transparency/);
  });

  it('offers hourly only in the full layout, and transparency only with a background', () => {
    const names = (config: Record<string, unknown>) =>
      JSON.stringify(
        weatherWidget.schema(
          (k) => k,
          { type: 'weather', ...config },
          (k) => k,
        ),
      );
    expect(names({})).toContain('"layout"');
    expect(names({})).toContain('show_hourly');
    expect(names({ layout: 'panel' })).not.toContain('show_hourly');
    expect(names({})).toContain('show_background');
    expect(names({})).not.toContain('transparency');
    expect(names({ show_background: true })).toContain('transparency');
  });

  it('drops options that no longer apply', () => {
    expect(
      weatherWidget.normalize!({
        type: 'weather',
        layout: 'panel',
        show_hourly: true,
        hours: 8,
        show_background: false,
        transparency: 30,
      }),
    ).toEqual({ type: 'weather', layout: 'panel', show_background: false });
    const full = {
      type: 'weather' as const,
      show_hourly: true,
      show_background: true,
      transparency: 30,
    };
    expect(weatherWidget.normalize!(full)).toEqual(full);
  });
});

describe('weather widget hourly forecast', () => {
  const forecastTypes = (mock: ReturnType<typeof weatherHass>['subscribeMessage']) =>
    mock.mock.calls.map((call) => call[1].forecast_type);

  it('is off by default', async () => {
    const { hass, subscribeMessage } = weatherHass(3);
    const { el } = await createCard({}, hass);
    expect(forecastTypes(subscribeMessage)).toEqual(['daily']);
    expect(el.shadowRoot!.querySelector('.hourly')).toBeNull();
  });

  it('subscribes to hourly data alongside the daily forecast', async () => {
    const { hass, subscribeMessage } = weatherHass(3);
    await createCard({ show_hourly: true }, hass);
    expect(forecastTypes(subscribeMessage)).toEqual(['daily', 'hourly']);
  });

  it('shows the next hours from the current hour beside the current conditions', async () => {
    const { hass } = weatherHass(3, 'en-GB');
    const { el } = await createCard({ show_hourly: true }, hass);
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.hourly')).not.toBeNull());
    expect(el.shadowRoot!.querySelector('.now .hourly')).not.toBeNull();
    expect(el.shadowRoot!.querySelector('.weather')!.classList.contains('with-hourly')).toBe(true);
    expect(texts(el, '.hour-time')).toEqual(['10:00', '11:00', '12:00', '13:00', '14:00', '15:00']);
    expect(texts(el, '.hour-temp')).toEqual(['6°', '7°', '8°', '9°', '10°', '11°']);
    expect(texts(el, '.hour .precip:not(.hidden)')).toEqual(['40%']);
  });

  it.each([
    [6, '1', '6'],
    [7, '2', '4'],
    [12, '2', '6'],
  ])('lays %i hours out in %s column(s) of %s rows', async (hours, columns, rows) => {
    const { hass } = weatherHass(3);
    const { el } = await createCard({ show_hourly: true, hours }, hass);
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.hourly')).not.toBeNull());
    const hourlyEl = el.shadowRoot!.querySelector('.hourly') as HTMLElement;
    expect(hourlyEl.style.getPropertyValue('--columns')).toBe(columns);
    expect(hourlyEl.style.getPropertyValue('--rows')).toBe(rows);
  });

  it('honours the number of hours, 12 hour time and night icons', async () => {
    const { hass } = weatherHass(3, 'en', '12');
    const { el } = await createCard({ show_hourly: true, hours: 8 }, hass);
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.hourly')).not.toBeNull());
    expect(texts(el, '.hour-time')).toHaveLength(8);
    expect(texts(el, '.hour-time')[0]).toBe('10 AM');
    const night = el.shadowRoot!.querySelectorAll('.hour-icon')[7] as HTMLElement & {
      path: string;
    };
    expect(night.path).not.toBe(
      (el.shadowRoot!.querySelectorAll('.hour-icon')[0] as HTMLElement & { path: string }).path,
    );
  });

  it('uses a single subscription for entities with only hourly data', async () => {
    const { hass, subscribeMessage } = weatherHass(2);
    const { el } = await createCard({ show_hourly: true }, hass);
    expect(forecastTypes(subscribeMessage)).toEqual(['hourly']);
    await vi.waitFor(() => expect(texts(el, '.hour-time')).toHaveLength(6));
  });

  it('shows nothing extra when the entity has no hourly data', async () => {
    const { hass, subscribeMessage } = weatherHass(1);
    const { el } = await createCard({ show_hourly: true }, hass);
    expect(forecastTypes(subscribeMessage)).toEqual(['daily']);
    expect(el.shadowRoot!.querySelector('.hourly')).toBeNull();
  });

  it('resubscribes when the option is turned off', async () => {
    const { hass, subscribeMessage, unsubscribe } = weatherHass(3);
    const { card, el } = await createCard({ show_hourly: true }, hass);
    card.setConfig({
      type: 'custom:view-assist-card',
      layout: { type: 'grid', columns: 1, rows: 1 },
      widgets: [{ type: 'weather' }],
    });
    await card.updateComplete;
    await el.updateComplete;
    await vi.waitFor(() => expect(unsubscribe).toHaveBeenCalledTimes(2));
    expect(forecastTypes(subscribeMessage)).toEqual(['daily', 'hourly', 'daily']);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector('.hourly')).toBeNull();
  });

  it('adds the hours field to the editor only when enabled', () => {
    const names = (config: Record<string, unknown>) =>
      JSON.stringify(
        weatherWidget.schema(
          (k) => k,
          { type: 'weather', ...config },
          (k) => k,
        ),
      );
    expect(names({})).toContain('show_hourly');
    expect(names({})).not.toContain('"hours"');
    expect(names({ show_hourly: true })).toContain('"hours"');
  });
});

describe('weather widget first paint', () => {
  /** A connection whose subscriptions never deliver, like a slow device right after a switch. */
  function silent(hass: HomeAssistant) {
    const subscribeMessage = vi.fn(async () => vi.fn());
    return {
      ...hass,
      connection: { subscribeMessage } as unknown as HomeAssistant['connection'],
    } as HomeAssistant;
  }

  async function firstPaint(options: Record<string, unknown>, hass: HomeAssistant) {
    window.viewassist = { config: DEVICE };
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    card.setConfig({
      type: 'custom:view-assist-card',
      layout: { type: 'grid', columns: 1, rows: 1 },
      widgets: [{ type: 'weather', ...options }],
    });
    card.hass = hass;
    document.body.appendChild(card);
    await card.updateComplete;
    const el = card.shadowRoot!.querySelector('va-card-widget-weather') as Updatable;
    await el.updateComplete;
    return el;
  }

  it('holds the forecast space with empty tiles until data arrives', async () => {
    const { hass } = weatherHass(3);
    const el = await firstPaint({ days: 4, show_hourly: true, hours: 8 }, silent(hass));
    expect(el.shadowRoot!.querySelectorAll('.forecast.placeholder .day')).toHaveLength(4);
    expect(el.shadowRoot!.querySelectorAll('.hourly.placeholder .hour')).toHaveLength(8);
    expect(el.shadowRoot!.querySelector('.weather')!.classList.contains('with-hourly')).toBe(true);
  });

  it('renders a re-created card from the last forecast straight away', async () => {
    const { hass } = weatherHass(3);
    await createCard({ show_hourly: true }, hass);
    await vi.waitFor(() => expect(document.body.querySelector('view-assist-card')).not.toBeNull());
    document.body.innerHTML = '';

    const el = await firstPaint({ show_hourly: true }, silent(hass));
    expect(el.shadowRoot!.querySelector('.placeholder')).toBeNull();
    expect(texts(el, '.day-name')).toEqual(['Thu', 'Fri', 'Sat', 'Sun', 'Mon']);
    expect(texts(el, '.hour-time')).toHaveLength(6);
  });

  it('keeps its forecast when re-attached', async () => {
    const { hass } = weatherHass();
    const { card, el } = await createCard({}, hass);
    card.remove();
    document.body.appendChild(card);
    await card.updateComplete;
    await el.updateComplete;
    expect(texts(el, '.day-name')).toHaveLength(5);
  });
});
