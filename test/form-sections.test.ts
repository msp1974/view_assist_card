import { describe, expect, it } from 'vitest';
import type { HaFormSchema } from '../src/types/ha';
import { clockWidget } from '../src/widgets/clock';
import { timersWidget } from '../src/widgets/timers';
import { todoWidget } from '../src/widgets/todo';
import type { WidgetDefinition } from '../src/widgets/types';
import { weatherWidget } from '../src/widgets/weather';
import {
  chooseActiveOf,
  chooseField,
  flattenFormSections,
  hasChooseSelector,
  formSection,
  iconChoice,
  iconChoiceOf,
  splitFormSections,
} from '../src/utils/form-sections';

const field = (name: string): HaFormSchema => ({ name, selector: { boolean: {} } });
const grid = (...schema: HaFormSchema[]): HaFormSchema => ({ name: '', type: 'grid', schema });

describe('form sections', () => {
  it('is a flattened HA expandable, so the data stays flat', () => {
    expect(formSection('a', [field('x')])).toEqual({
      type: 'expandable',
      name: 'a',
      flatten: true,
      schema: [field('x')],
    });
  });

  it('splits a schema into its sections, gathering loose fields where they appear', () => {
    const groups = splitFormSections([
      field('slot'),
      formSection('one', [field('a'), grid(field('b'), field('c'))]),
      field('loose'),
      formSection('two', [field('d')]),
    ]);
    expect(groups.map((g) => [g.name, g.schema.length])).toEqual([
      [undefined, 1],
      ['one', 2],
      [undefined, 1],
      ['two', 1],
    ]);
  });

  it('drops sections that show nothing (e.g. a grid whose fields are all hidden)', () => {
    expect(
      splitFormSections([formSection('empty', [grid()]), formSection('x', [field('a')])]),
    ).toHaveLength(1);
  });

  it('flattens sections for code that wants the plain fields', () => {
    const flat = flattenFormSections([
      field('a'),
      formSection('s', [field('b'), grid(field('c'))]),
    ]);
    expect(flat.map((f) => f.name)).toEqual(['a', 'b', '']);
  });
});

describe('widget panels', () => {
  /** Each section's field names (grids opened up), for a widget's default config. */
  const panelFields = (definition: WidgetDefinition, config: Record<string, unknown> = {}) =>
    Object.fromEntries(
      splitFormSections(
        definition.schema(
          (k) => k,
          { ...definition.defaults, type: definition.type, ...config },
          (k) => k,
        ),
      ).map((group) => [
        group.name,
        flattenFormSections(group.schema).flatMap((field) =>
          'schema' in field && field.schema
            ? (field.schema as unknown as { name: string }[]).map((f) => f.name)
            : [field.name],
        ),
      ]),
    );

  it('puts background, size, font weight and spacing in Style, the rest in Settings', () => {
    // The horizontal alignment goes in Layout and Positioning; language is YAML only.
    expect(panelFields(clockWidget)).toEqual({
      layout: ['align'],
      // Auto size by default: the date ratio instead of the font sizes and weights.
      style: ['size_mode', 'date_ratio', 'date_spacing'],
      settings: ['show_seconds', 'show_date', 'time_format', 'time_style', 'date_format'],
    });
    // The full/panel `layout` heads Style (shown as "Mode").
    expect(panelFields(weatherWidget, { show_background: true, show_hourly: true })).toEqual({
      layout: ['align'],
      style: ['layout', 'show_background', 'transparency'],
      settings: ['days', 'show_details', 'show_hourly', 'hours'],
    });
    expect(panelFields(timersWidget, { layout: 'panel' })).toEqual({
      style: ['layout', 'transparency'],
      settings: ['title', 'confirm_cancel'],
    });
    expect(panelFields(todoWidget)).toEqual({
      style: ['layout', 'style', 'show_background', 'scale'],
      settings: ['title', 'show_completed'],
    });
  });
});

describe('icon choices', () => {
  it('is a plain select for ha-form, keeping the typed values for the tiles', () => {
    const field = iconChoice('show_seconds', [
      { value: false, label: 'No', icon: 'M0' },
      { value: true, label: 'Yes', icon: 'M1' },
    ]);
    expect(field.selector).toEqual({
      select: {
        mode: 'list',
        options: [
          { value: 'false', label: 'No' },
          { value: 'true', label: 'Yes' },
        ],
      },
    });
    expect(iconChoiceOf(field)!.map((o) => o.value)).toEqual([false, true]);
    expect(iconChoiceOf({ name: 'x', selector: { text: {} } })).toBeUndefined();
  });
});

describe('widget setting lines', () => {
  it('puts the weather forecast days and show details on their own lines', () => {
    const settings = splitFormSections(
      weatherWidget.schema(
        (k) => k,
        { ...weatherWidget.defaults, type: 'weather' },
        (k) => k,
      ),
    ).find((group) => group.name === 'settings')!.schema;
    // Top-level fields, not a shared grid row.
    expect(settings.slice(0, 2).map((field) => field.name)).toEqual(['days', 'show_details']);
  });
});

describe('clock helpers', () => {
  it('explains show seconds and show date under the switches', async () => {
    const { localize } = await import('../src/localize/localize');
    const { mockHass } = await import('./helpers');
    const hass = mockHass();
    expect(localize(hass, 'widgets.clock.helpers.show_seconds')).toBe(
      'Adds the seconds to the time (e.g. 10:42:07), updating every second.',
    );
    expect(localize(hass, 'widgets.clock.helpers.show_date')).toBe(
      'Shows the date under the time, in the date format chosen below.',
    );
  });
});

describe('chooseField', () => {
  it("is HA's choose selector, with the way matching the saved value", () => {
    const field = chooseField(
      'icon',
      { builtin: { icon: {} }, placeholder: { text: {} } },
      { active: 'placeholder', translationKey: 'selector.icon' },
    );
    expect(field.selector).toEqual({
      choose: {
        choices: { builtin: { selector: { icon: {} } }, placeholder: { selector: { text: {} } } },
        translation_key: 'selector.icon',
      },
    });
    expect(chooseActiveOf(field)).toBe('placeholder');
    expect(chooseActiveOf(iconChoice('x', []))).toBeUndefined();
  });

  it('knows which HA versions have the choose selector', () => {
    const hass = (version?: string) => ({ config: { version } }) as never;
    expect(hasChooseSelector(hass('2026.1.0'))).toBe(true);
    expect(hasChooseSelector(hass('2026.12.0.dev20261201'))).toBe(true);
    expect(hasChooseSelector(hass('2027.1.0'))).toBe(true);
    expect(hasChooseSelector(hass('2025.12.4'))).toBe(false);
    expect(hasChooseSelector(hass(undefined))).toBe(false);
    expect(hasChooseSelector(undefined)).toBe(false);
  });
});
