import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../src/widgets';
import { withoutDayPeriod } from '../src/utils/clock';
import {
  autoFontSizes,
  clockSizeMode,
  clockWidget,
  dateFormatExample,
  textWidthEm,
  formatClockDate,
  defaultTimeStyle,
  splitDayPeriod,
  timeLineHeight,
  timeWidthEm,
  timeStyleExample,
  type ClockWidgetConfig,
} from '../src/widgets/clock';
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

  it('sets 12/24 hour, over the device and the HA profile', async () => {
    const clock = await createClock({ time_format: '24' }, { time_format: '12' });
    (clock as ClockElement & { va: unknown }).va = {
      config: { dashboard: { display_settings: { time_format: 'hour_12' } } },
    };
    await clock.updateComplete;
    expect(text(clock, '.time')).toBe('14:05');
    expect(text(await createClock({ time_format: '12' }, { time_format: '24' }), '.time')).toBe(
      '2:05',
    );
    // YAML may give a number.
    expect(text(await createClock({ time_format: 12 as never }), '.time')).toBe('2:05');
  });

  it('writes the time with or without a leading zero and AM/PM', async () => {
    vi.setSystemTime(new Date('2026-12-02T09:05:00Z'));
    const time = async (config: Partial<ClockWidgetConfig>) => {
      document.body.innerHTML = '';
      return text(await createClock(config), '.time');
    };
    // Unset: as HA writes times.
    expect(await time({ time_format: '24' })).toBe('09:05');
    expect(await time({ time_format: '12' })).toBe('9:05');
    expect(await time({ time_format: '24', time_style: 'h:mm' })).toBe('9:05');
    expect(await time({ time_format: '12', time_style: 'hh:mm' })).toBe('09:05');
    // AM/PM is its own smaller span, close beside the time (no space).
    expect(await time({ time_format: '12', time_style: 'h:mm a' })).toBe('9:05AM');
    expect(await time({ time_format: '12', time_style: 'hh:mm a' })).toBe('09:05AM');
    const el = await createClock({ time_format: '12', time_style: 'h:mm a' });
    expect(text(el, '.time .period')).toBe('AM');
    document.body.innerHTML = '';
    expect(
      (await createClock({ time_format: '12' })).shadowRoot!.querySelector('.period'),
    ).toBeNull();
    // No AM/PM in 24 hour time.
    expect(await time({ time_format: '24', time_style: 'h:mm a' })).toBe('9:05');
  });

  it('validates the time options and tidies AM/PM in 24 hour', () => {
    const validate = (config: Record<string, unknown>) => () =>
      clockWidget.validate!({ type: 'clock', ...config } as never);
    expect(validate({ time_format: 'auto', time_style: 'hh:mm a' })).not.toThrow();
    expect(validate({ time_format: 24 })).not.toThrow();
    expect(validate({ time_format: 'x' })).toThrow(/time_format must be one of auto, 12, 24/);
    expect(validate({ time_style: 'HH' })).toThrow(/time_style must be one of/);
    expect(
      clockWidget.normalize!({ type: 'clock', time_format: '24', time_style: 'hh:mm a' }),
    ).toEqual({ type: 'clock', time_format: '24', time_style: 'hh:mm' });
    expect(clockWidget.normalize!({ type: 'clock', time_format: 12 as never })).toEqual({
      type: 'clock',
      time_format: '12',
    });
  });

  it('offers 12/24 hour and the time styles for it as tiles', () => {
    const hass = mockHass();
    const field = (config: Partial<ClockWidgetConfig>, name: string) =>
      (
        clockSchema(
          (k) => k,
          { type: 'clock', show_date: true, ...config },
          (k) => k,
          hass,
        ) as unknown as {
          name: string;
          default?: string;
          icon_choice?: { value: string; label: string }[];
        }[]
      ).find((f) => f.name === name)!;
    expect(field({}, 'time_format').icon_choice!.map((o) => [o.value, o.label])).toEqual([
      ['auto', 'options.time_format.auto'],
      ['12', 'options.time_format.12'],
      ['24', 'options.time_format.24'],
    ]);
    const styles = (config: Partial<ClockWidgetConfig>) => {
      const f = field(config, 'time_style');
      return [f.default, f.icon_choice!.map((o) => `${o.value}=${o.label.replace(/\s/g, ' ')}`)];
    };
    expect(styles({ time_format: '12' })).toEqual([
      'h:mm',
      ['h:mm=9:05', 'hh:mm=09:05', 'h:mm a=9:05 AM', 'hh:mm a=09:05 AM'],
    ]);
    expect(styles({ time_format: '24' })).toEqual(['hh:mm', ['h:mm=9:05', 'hh:mm=09:05']]);
    // Following View Assist: all four, unset shown as the editor's own cycle (mock: English, 12h).
    expect(styles({})[1]).toHaveLength(4);
    expect(timeStyleExample('hh:mm a', 'de').replace(/\s/g, ' ')).toBe('09:05 AM');
    expect(defaultTimeStyle('h23')).toBe('hh:mm');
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

  it('sets the space between the time and date as a margin, lines only their font tall', async () => {
    const margin = async (date_spacing?: number, show_date = true) => {
      document.body.innerHTML = '';
      const clock = await createClock(
        date_spacing === undefined ? { show_date } : { date_spacing, show_date },
      );
      const time = clock.shadowRoot!.querySelector('.time') as HTMLElement;
      expect(time.style.lineHeight).toBe('');
      return time.style.marginBottom;
    };
    // timeLineHeight() - 1 em of the time: -0.2em to 0.3em in 0.1em steps, the default 2 none.
    expect(await margin()).toBe('0em');
    expect(await margin(0)).toBe('-0.2em');
    expect(await margin(3)).toBe('0.1em');
    expect(await margin(5)).toBe('0.3em');
    // No date: nothing.
    expect(await margin(5, false)).toBe('');
    const css = String(
      (customElements.get('va-card-widget-clock') as unknown as { styles: unknown[] }).styles[1],
    );
    expect(css.match(/line-height: 1;/g)).toHaveLength(2);
    expect(timeLineHeight('2vh')).toBe(1);
    expect(clockWidget.defaults.date_spacing).toBe(2);
  });

  it('validates and tidies the date spacing', () => {
    const validate = (date_spacing: unknown) => () =>
      clockWidget.validate!({ type: 'clock', date_spacing } as never);
    expect(validate(0)).not.toThrow();
    expect(validate(5)).not.toThrow();
    // An old CSS size is ignored, then dropped.
    expect(validate('2vh')).not.toThrow();
    expect(clockWidget.normalize!({ type: 'clock', date_spacing: '2vh' } as never)).toEqual({
      type: 'clock',
    });
    expect(validate(6)).toThrow(/date_spacing must be a number from 0 to 5/);
    expect(validate(-1)).toThrow(/date_spacing/);
    expect(validate(Number.NaN)).toThrow(/date_spacing/);
    // Dropped with the date.
    expect(clockWidget.normalize!({ type: 'clock', show_date: false, date_spacing: 4 })).toEqual({
      type: 'clock',
      show_date: false,
    });
  });

  it("writes every date format in the locale's own order", () => {
    const now = new Date('2026-12-06T09:00:00Z');
    expect(formatClockDate(now, 'short', 'en', 'UTC')).toBe('Sun, Dec 6');
    expect(formatClockDate(now, 'short', 'en-GB', 'UTC')).toBe('Sun 6 Dec');
    expect(formatClockDate(now, 'short', 'de', 'UTC')).toBe('So., 6. Dez.');
    expect(formatClockDate(now, 'short', 'ja', 'UTC')).toBe('12月6日(日)');
    expect(formatClockDate(now, 'medium', 'en-GB', 'UTC')).toBe('6 Dec 2026');
    expect(formatClockDate(now, 'long', 'en', 'UTC')).toBe('December 6, 2026');
    expect(formatClockDate(now, 'full', 'en-GB', 'UTC')).toBe('Sunday, 6 December 2026');
    // The day follows the time zone.
    expect(formatClockDate(new Date('2026-12-06T23:30:00Z'), 'short', 'en', 'Asia/Tokyo')).toBe(
      'Mon, Dec 7',
    );
  });

  it('labels the date formats with today in each format', () => {
    const hass = mockHass();
    const now = new Date('2026-06-04T12:00:00Z');
    expect(dateFormatExample('short', {}, hass, now)).toBe('Thu, Jun 4');
    expect(dateFormatExample('medium', {}, hass, now)).toBe(
      new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(now),
    );
    expect(dateFormatExample('full', { language: 'fr' }, hass, now)).toBe('jeudi 4 juin 2026');
    expect(dateFormatExample('full', {}, undefined, now)).toBeUndefined();
    // The schema's tiles use them, falling back to the format names without hass.
    const labels = (h?: typeof hass) =>
      (
        clockSchema(
          (k) => k,
          { type: 'clock', show_date: true },
          (k) => k,
          h,
        ) as unknown as { name: string; icon_choice?: { label: string }[] }[]
      )
        .find((f) => f.name === 'date_format')!
        .icon_choice!.map((o) => o.label);
    expect(labels()).toEqual([
      'options.date_format.short',
      'options.date_format.medium',
      'options.date_format.long',
      'options.date_format.full',
    ]);
    expect(labels(hass)).toEqual(
      (['short', 'medium', 'long', 'full'] as const).map((f) => dateFormatExample(f, {}, hass)),
    );
  });

  it('offers the date spacing as a 0-5 slider', () => {
    const field = (
      clockSchema(
        (k) => k,
        { type: 'clock', show_date: true },
        (k) => k,
      ) as unknown as { name: string; selector?: Record<string, unknown> }[]
    ).find((s) => s.name === 'date_spacing')!;
    expect(field.selector).toEqual({ number: { min: 0, max: 5, step: 1, mode: 'slider' } });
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

  it('defaults to 40vh for the time and 10vh for the date', () => {
    const css = String(
      (customElements.get('va-card-widget-clock') as unknown as { styles: unknown[] }).styles[1],
    );
    expect(css).toContain('font-size: var(--va-clock-time-font-size, 40vh)');
    expect(css).toContain('font-size: var(--va-clock-date-font-size, 10vh)');
  });

  it('leaves sizes to the stylesheet in manual mode when not set', async () => {
    const clock = await createClock({ size_mode: 'manual' });
    expect(clock.shadowRoot!.querySelector('.clock')!.classList.contains('auto')).toBe(false);
    expect((clock.shadowRoot!.querySelector('.time') as HTMLElement).style.fontSize).toBe('');
    expect((clock.shadowRoot!.querySelector('.date') as HTMLElement).style.fontSize).toBe('');
    expect((clock.shadowRoot!.querySelector('.time') as HTMLElement).style.fontWeight).toBe('');
  });

  it('fits the time and date to the box by default, the date at its ratio', async () => {
    const clock = await createClock({}, { time_format: '24' });
    const root = clock.shadowRoot!.querySelector('.clock') as HTMLElement;
    expect(root.classList.contains('auto')).toBe(true);
    // The full date is wider (at 25%) than 14:05: it sets the width; the height is the time's
    // line (1) plus the date's (0.25), each only its font tall.
    const sizes = autoFontSizes('14:05', 'Wednesday, December 2, 2026', 25, 1);
    expect(root.style.getPropertyValue('--clock-auto-time-size')).toBe(sizes.time);
    expect(root.style.getPropertyValue('--clock-auto-date-size')).toBe(sizes.date);
    expect(sizes.time).toMatch(/^min\([\d.]+cqw, 75\.2cqh\)$/);
    // No inline sizes or weights: the auto sizes come from the stylesheet.
    expect((clock.shadowRoot!.querySelector('.time') as HTMLElement).style.fontSize).toBe('');
    const css = String(
      (customElements.get('va-card-widget-clock') as unknown as { styles: unknown[] }).styles[1],
    );
    expect(css).toContain('font-size: var(--clock-auto-time-size)');
  });

  it('sizes for the wider line, and keeps the time size as the hour gains a digit', () => {
    // Without a date only the time counts, its full height.
    expect(autoFontSizes('14:05', undefined, 25, 1)).toEqual({
      time: 'min(36.86cqw, 94cqh)',
      date: 'min(9.22cqw, 23.5cqh)',
    });
    expect(textWidthEm('9:05')).toBe(textWidthEm('10:05'));
    expect(textWidthEm('Wednesday')).toBeGreaterThan(textWidthEm('Friday'));
    // A bigger date ratio makes the date line the wider one sooner, and takes more height.
    // AM/PM counts at its smaller size, plus the small gap.
    expect(timeWidthEm('9:05', 'PM')).toBeCloseTo(
      textWidthEm('9:05') + textWidthEm('PM') * 0.6 + 0.06,
    );
    expect(autoFontSizes('9:05', undefined, 25, 1, 'PM').time).not.toBe(
      autoFontSizes('9:05', undefined, 25, 1).time,
    );
    // Split from the parts: the space goes, and a marker before the time (e.g. Korean) is kept first.
    expect(
      splitDayPeriod([
        { type: 'hour', value: '9' },
        { type: 'literal', value: ':' },
        { type: 'minute', value: '05' },
        { type: 'literal', value: '\u202f' },
        { type: 'dayPeriod', value: 'PM' },
      ]),
    ).toEqual({ time: '9:05', period: 'PM', periodFirst: false });
    expect(
      splitDayPeriod([
        { type: 'dayPeriod', value: '오후' },
        { type: 'literal', value: ' ' },
        { type: 'hour', value: '9' },
        { type: 'literal', value: ':' },
        { type: 'minute', value: '05' },
      ]),
    ).toEqual({ time: '9:05', period: '오후', periodFirst: true });
    const small = autoFontSizes('14:05', 'Wed, Dec 2', 25, 1).time;
    const big = autoFontSizes('14:05', 'Wed, Dec 2', 60, 1).time;
    expect(small).not.toBe(big);
  });

  it('keeps the font size options for configs from before the size mode', async () => {
    expect(clockSizeMode({ type: 'clock' })).toBe('auto');
    expect(clockSizeMode({ type: 'clock', time_font_size: 120 })).toBe('manual');
    expect(clockSizeMode({ type: 'clock', date_font_weight: 'bold' })).toBe('manual');
    expect(clockSizeMode({ type: 'clock', size_mode: 'auto', time_font_size: 120 })).toBe('auto');
    const clock = await createClock({ size_mode: 'auto', time_font_size: 120 });
    expect((clock.shadowRoot!.querySelector('.time') as HTMLElement).style.fontSize).toBe('');
  });

  it('validates and tidies the size options', () => {
    const validate = (config: Partial<ClockWidgetConfig>) => () =>
      clockWidget.validate!({ type: 'clock', ...config });
    expect(validate({ size_mode: 'manual', date_ratio: 50 })).not.toThrow();
    expect(validate({ size_mode: 'big' as never })).toThrow(
      /clock: size_mode must be one of auto, manual/,
    );
    expect(validate({ date_ratio: 5 })).toThrow(
      /clock: date_ratio must be a number from 10 to 100/,
    );
    const normalize = (config: Partial<ClockWidgetConfig>) =>
      clockWidget.normalize!({ type: 'clock', ...config });
    // Auto drops the manual sizes and needs no key; manual drops the ratio and keeps its key.
    expect(
      normalize({
        size_mode: 'auto',
        time_font_size: 120,
        date_font_weight: 'bold',
        date_ratio: 40,
      }),
    ).toEqual({ type: 'clock', date_ratio: 40 });
    expect(normalize({ size_mode: 'manual', date_ratio: 40 })).toEqual({
      type: 'clock',
      size_mode: 'manual',
    });
    expect(normalize({ time_font_size: 120 })).toEqual({ type: 'clock', time_font_size: 120 });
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

  it('puts size and weight side by side, one row each for time and date, in manual', () => {
    expect(rows({ size_mode: 'manual' })).toContainEqual(['time_font_size', 'time_font_weight']);
    expect(rows({ size_mode: 'manual' })).toContainEqual(['date_font_size', 'date_font_weight']);
  });

  it('offers the size mode, with the date ratio in auto and the font options in manual', () => {
    const names = (config: Partial<ClockWidgetConfig>) => schema(config).map((s) => s.name);
    const mode = schema({}).find((s) => s.name === 'size_mode') as unknown as { default: string };
    expect(mode.default).toBe('auto');
    expect(names({})).toContain('date_ratio');
    expect(rows({})).toEqual([['show_seconds', 'show_date']]);
    expect(names({ show_date: false })).not.toContain('date_ratio');
    expect(names({ size_mode: 'manual' })).not.toContain('date_ratio');
    // Old configs with sizes show as manual.
    const legacy = schema({ time_font_size: 90 }).find(
      (s) => s.name === 'size_mode',
    ) as unknown as {
      default: string;
    };
    expect(legacy.default).toBe('manual');
  });

  it('hides the date row and spacing when the date is hidden', () => {
    expect(rows({ show_date: false, size_mode: 'manual' })).not.toContainEqual([
      'date_font_size',
      'date_font_weight',
    ]);
    const names = (config: Partial<ClockWidgetConfig>) => schema(config).map((s) => s.name);
    expect(names({})).toContain('date_spacing');
    expect(names({ show_date: false })).not.toContain('date_spacing');
  });

  it('offers named weights as a dropdown', () => {
    const row = schema({ size_mode: 'manual' }).find(
      (s) => s.schema?.[1]?.name === 'time_font_weight',
    )!;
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
