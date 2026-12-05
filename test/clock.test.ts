import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../src/widgets';
import { withoutDayPeriod } from '../src/utils/clock';
import { clockWidget, type ClockWidgetConfig } from '../src/widgets/clock';
import type { HomeAssistant } from '../src/types/ha';
import { flattenFormSections } from '../src/utils/form-sections';
import { mockHass } from './helpers';

type ClockElement = HTMLElement & {
  hass?: HomeAssistant;
  config: ClockWidgetConfig;
  updateComplete: Promise<boolean>;
};

// Wednesday 2 Dec 2026, 14:05:09 UTC. Tests use the "server" time zone (UTC) to be deterministic.
const NOW = new Date('2026-12-02T14:05:09Z');

async function createClock(
  config: Partial<ClockWidgetConfig>,
  locale: Partial<HomeAssistant['locale']> = {},
) {
  const clock = document.createElement('va-card-widget-clock') as ClockElement;
  clock.hass = mockHass([], { time_zone: 'server', ...locale });
  clock.config = {
    type: 'clock',
    show_seconds: false,
    show_date: true,
    date_format: 'full',
    ...config,
  };
  document.body.appendChild(clock);
  await clock.updateComplete;
  return clock;
}

const text = (clock: ClockElement, selector: string) =>
  clock.shadowRoot!.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('clock widget', () => {
  it('renders 24 hour time', async () => {
    const clock = await createClock({}, { time_format: '24' });
    expect(text(clock, '.time')).toBe('14:05');
  });

  it('renders 12 hour time without AM/PM', async () => {
    const clock = await createClock({}, { time_format: '12' });
    expect(text(clock, '.time')).toBe('2:05');
    expect(clock.shadowRoot!.querySelector('.period')).toBeNull();
  });

  it('shows seconds', async () => {
    expect(text(await createClock({ show_seconds: true }, { time_format: '24' }), '.time')).toBe(
      '14:05:09',
    );
    expect(text(await createClock({ show_seconds: true }, { time_format: '12' }), '.time')).toBe(
      '2:05:09',
    );
  });

  it('follows the HA profile time format, then the language', async () => {
    expect(text(await createClock({}, { time_format: '12' }), '.time')).toBe('2:05');
    expect(text(await createClock({}, { time_format: '24', language: 'en' }), '.time')).toBe(
      '14:05',
    );
    expect(text(await createClock({}, { language: 'en-US' }), '.time')).toBe('2:05');
    expect(text(await createClock({}, { language: 'de' }), '.time')).toBe('14:05');
  });

  it('follows the View Assist device time format first', async () => {
    const clock = await createClock({}, { time_format: '24' });
    (clock as ClockElement & { va: unknown }).va = {
      config: { dashboard: { display_settings: { time_format: 'hour_12' } } },
    };
    await clock.updateComplete;
    expect(text(clock, '.time')).toBe('2:05');
  });

  it('ignores an old time_format option, and the editor drops it', async () => {
    const old = { time_format: '24' } as Partial<ClockWidgetConfig>;
    expect(text(await createClock(old, { time_format: '12' }), '.time')).toBe('2:05');
    expect(clockWidget.normalize!({ type: 'clock', ...old })).toEqual({ type: 'clock' });
    expect(() => clockWidget.validate!({ type: 'clock', time_format: 'x' } as never)).not.toThrow();
  });

  it('formats the date in the HA language', async () => {
    expect(text(await createClock({}, { language: 'de' }), '.date')).toBe(
      'Mittwoch, 2. Dezember 2026',
    );
  });

  it('language option overrides the HA language', async () => {
    const clock = await createClock({ language: 'fr' }, { language: 'de' });
    expect(text(clock, '.date')).toBe('mercredi 2 décembre 2026');
  });

  it('falls back gracefully on an invalid language', async () => {
    const clock = await createClock({ language: 'not a language!' }, { language: 'de' });
    expect(text(clock, '.date')).toBe('Mittwoch, 2. Dezember 2026');
  });

  it('hides the date', async () => {
    const clock = await createClock({ show_date: false });
    expect(clock.shadowRoot!.querySelector('.date')).toBeNull();
  });

  it('applies separate time and date font sizes', async () => {
    const clock = await createClock({ time_font_size: 120, date_font_size: '2rem' });
    const style = (selector: string) =>
      (clock.shadowRoot!.querySelector(selector) as HTMLElement).style.fontSize;
    expect(style('.time')).toBe('120px');
    expect(style('.date')).toBe('2rem');
  });

  it('applies separate time and date font weights', async () => {
    const clock = await createClock({ time_font_weight: 'bold', date_font_weight: 'light' });
    const weight = (selector: string) =>
      (clock.shadowRoot!.querySelector(selector) as HTMLElement).style.fontWeight;
    expect(weight('.time')).toBe('700');
    expect(weight('.date')).toBe('300');
  });

  it('sets the space between the time and date', async () => {
    const margin = async (date_spacing?: string | number) => {
      document.body.innerHTML = '';
      const clock = await createClock(date_spacing === undefined ? {} : { date_spacing });
      return (clock.shadowRoot!.querySelector('.date') as HTMLElement).style.marginTop;
    };
    // Unset: none from the option (the stylesheet's 0, themable with --va-clock-date-spacing).
    expect(await margin()).toBe('');
    expect(await margin(16)).toBe('16px');
    expect(await margin('2vh')).toBe('2vh');
    expect(await margin(-8)).toBe('-8px');
    expect(await margin('-0.2em')).toBe('-0.2em');
  });

  it('validates and tidies the date spacing', () => {
    const validate = (date_spacing: unknown) => () =>
      clockWidget.validate!({ type: 'clock', date_spacing } as never);
    expect(validate(0)).not.toThrow();
    expect(validate('-12px')).not.toThrow();
    expect(validate('')).not.toThrow();
    expect(validate('lots')).toThrow(/date_spacing/);
    expect(validate('--1px')).toThrow(/date_spacing/);
    expect(validate(Number.NaN)).toThrow(/date_spacing/);
    // Dropped with the date.
    expect(clockWidget.normalize!({ type: 'clock', show_date: false, date_spacing: 8 })).toEqual({
      type: 'clock',
      show_date: false,
    });
  });

  it('offers the date spacing as a text field', () => {
    const field = (
      clockSchema(
        (k) => k,
        { type: 'clock', show_date: true },
        (k) => k,
      ) as unknown as { name: string; selector?: Record<string, unknown> }[]
    ).find((s) => s.name === 'date_spacing')!;
    expect(field.selector).toEqual({ text: {} });
  });

  it('aligns the time and date left, centre or right', async () => {
    const clockStyle = async (config: Partial<ClockWidgetConfig>) => {
      document.body.innerHTML = '';
      const clock = await createClock(config);
      const el = clock.shadowRoot!.querySelector('.clock') as HTMLElement;
      return [el.style.alignItems, el.style.textAlign];
    };
    expect(await clockStyle({})).toEqual(['center', 'center']);
    expect(await clockStyle({ align: 'left' })).toEqual(['flex-start', 'left']);
    expect(await clockStyle({ align: 'right' })).toEqual(['flex-end', 'right']);
  });

  it('validates the alignment and offers it in the editor', () => {
    expect(() => clockWidget.validate!({ type: 'clock', align: 'right' })).not.toThrow();
    expect(() => clockWidget.validate!({ type: 'clock', align: 'middle' } as never)).toThrow(
      /align must be one of left, center, right/,
    );
    expect(clockWidget.defaults.align).toBe('center');
    const field = (
      clockSchema(
        (k) => k,
        { type: 'clock', show_date: false },
        (k) => k,
      ) as unknown as { name: string; selector?: { select?: { options: { value: string }[] } } }[]
    ).find((f) => f.name === 'align')!;
    expect(field.selector!.select!.options.map((o) => o.value)).toEqual([
      'left',
      'center',
      'right',
    ]);
  });

  it('fits its own box by default: sizes from its width and height', async () => {
    const css = String(
      (customElements.get('va-card-widget-clock') as unknown as { styles: unknown[] }).styles[1],
    );
    expect(css).toContain('container-type: size');
    expect(css).toContain('min(18cqw, 60cqh, 10rem)');
    expect(css).toContain('min(5cqw, var(--va-clock-date-fit, 5cqw), 17cqh, 3rem)');
    // The date is fitted to the width from its own length ("Thursday, 4 June 2026" etc.).
    const clock = await createClock({});
    const date = clock.shadowRoot!.querySelector('.date') as HTMLElement;
    const length = text(clock, '.date')!.length;
    expect(date.style.getPropertyValue('--va-clock-date-fit')).toBe(
      `${(96 / (0.55 * length)).toFixed(2)}cqw`,
    );
  });

  it('gives the time more of the height without a date', async () => {
    const clock = await createClock({ show_date: false });
    expect(clock.shadowRoot!.querySelector('.clock')!.classList.contains('no-date')).toBe(true);
    const css = String(
      (customElements.get('va-card-widget-clock') as unknown as { styles: unknown[] }).styles[1],
    );
    expect(css).toContain('min(18cqw, 85cqh, 10rem)');
  });

  it('leaves sizes automatic when not set', async () => {
    const clock = await createClock({});
    expect((clock.shadowRoot!.querySelector('.time') as HTMLElement).style.fontSize).toBe('');
    expect((clock.shadowRoot!.querySelector('.date') as HTMLElement).style.fontSize).toBe('');
    expect((clock.shadowRoot!.querySelector('.time') as HTMLElement).style.fontWeight).toBe('');
  });

  it('ticks on the minute boundary', async () => {
    const clock = await createClock({}, { time_format: '24' });
    await vi.advanceTimersByTimeAsync(51_000); // 14:06:00
    await clock.updateComplete;
    expect(text(clock, '.time')).toBe('14:06');
  });

  it('stops ticking when removed', async () => {
    const clock = await createClock({});
    clock.remove();
    expect(vi.getTimerCount()).toBe(0);
  });
});

/** The clock's fields with its sections opened up, as ha-form sees them. */
const clockSchema = (...args: Parameters<typeof clockWidget.schema>) =>
  flattenFormSections(clockWidget.schema(...args));

describe('clock editor schema', () => {
  type Grid = { name?: string; type?: string; schema?: { name: string }[] };
  const schema = (config: Partial<ClockWidgetConfig>) =>
    clockSchema(
      (k) => k,
      { type: 'clock', show_date: true, ...config },
      (k) => k,
    ) as unknown as Grid[];
  const rows = (config: Partial<ClockWidgetConfig>) =>
    schema(config)
      .filter((s) => s.type === 'grid')
      .map((s) => s.schema!.map((f) => f.name));

  it('puts size and weight side by side, one row each for time and date', () => {
    expect(rows({})).toContainEqual(['time_font_size', 'time_font_weight']);
    expect(rows({})).toContainEqual(['date_font_size', 'date_font_weight']);
  });

  it('hides the date row and spacing when the date is hidden', () => {
    expect(rows({ show_date: false })).not.toContainEqual(['date_font_size', 'date_font_weight']);
    const names = (config: Partial<ClockWidgetConfig>) => schema(config).map((s) => s.name);
    expect(names({})).toContain('date_spacing');
    expect(names({ show_date: false })).not.toContain('date_spacing');
  });

  it('offers named weights as a dropdown', () => {
    const row = schema({}).find((s) => s.schema?.[1]?.name === 'time_font_weight')!;
    const selector = (
      row.schema![1] as unknown as {
        selector: { select: { mode: string; options: { value: string; label: string }[] } };
      }
    ).selector.select;
    expect(selector.mode).toBe('dropdown');
    expect(selector.options.map((o) => o.value)).toEqual([
      'thin',
      'extra_light',
      'light',
      'regular',
      'medium',
      'semi_bold',
      'bold',
      'extra_bold',
      'black',
    ]);
    expect(selector.options[6].label).toBe('font_weights.bold (700)');
  });
});

describe('withoutDayPeriod', () => {
  const parts = (locale: string, hour: number) =>
    new Intl.DateTimeFormat(locale, {
      hour: 'numeric',
      minute: '2-digit',
      hourCycle: 'h12',
      timeZone: 'UTC',
    }).formatToParts(new Date(Date.UTC(2026, 11, 2, hour, 5)));
  const join = (p: Intl.DateTimeFormatPart[]) =>
    withoutDayPeriod(p)
      .map((x) => x.value)
      .join('');

  it('drops the marker and its space wherever the locale puts it', () => {
    expect(join(parts('en-US', 19))).toBe('7:05');
    expect(join(parts('en-US', 7))).toBe('7:05');
    // Korean puts it first ("오후 7:05"), Chinese without a space ("下午7:05").
    expect(join(parts('ko', 19))).toBe('7:05');
    expect(join(parts('zh-CN', 19))).toBe('7:05');
  });
});
