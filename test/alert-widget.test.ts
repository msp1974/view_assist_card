import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../src/view-assist-card';
import type { ViewAssistCard } from '../src/view-assist-card';
import {
  alertHeader,
  alertLines,
  alertTextHeightEm,
  alertWidget,
  type AlertWidgetConfig,
} from '../src/widgets/alert';
import { POLL_INTERVAL_MS } from '../src/viewassist/store';
import { flattenFormSections } from '../src/utils/form-sections';
import { scopedLocalize } from '../src/localize/localize';
import { mockHass } from './helpers';

type Updatable = HTMLElement & { updateComplete: Promise<boolean>; config: AlertWidgetConfig };

async function createCard(
  options: Record<string, unknown> = {},
  { preview = false, variables }: { preview?: boolean; variables?: Record<string, unknown> } = {},
) {
  const card = document.createElement('view-assist-card') as ViewAssistCard;
  card.setConfig({
    type: 'custom:view-assist-card',
    ...(variables ? { variables } : {}),
    layout: { type: 'grid', columns: 1, rows: 1 },
    widgets: [{ type: 'alert', ...options }],
  } as never);
  card.hass = mockHass([]);
  card.preview = preview;
  document.body.appendChild(card);
  await card.updateComplete;
  const el = card.shadowRoot!.querySelector('va-card-widget-alert') as Updatable;
  await el?.updateComplete;
  return { card, el };
}

const root = (el: HTMLElement) => el.shadowRoot!.querySelector('.alert') as HTMLElement;
const text = (el: HTMLElement, selector: string) =>
  [...el.shadowRoot!.querySelectorAll(selector)].map((n) => n.textContent!.trim());
const iconOf = (el: HTMLElement) =>
  (el.shadowRoot!.querySelector('ha-icon') as (HTMLElement & { icon?: string }) | null)?.icon;

/** happy-dom accepts any colour (and makes a new `CSS` per access): a parser rejecting 'nope'. */
const stubColorParser = () =>
  vi.stubGlobal('CSS', { supports: (_property: string, value?: string) => value !== 'nope' });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});

afterEach(() => {
  document.body.innerHTML = '';
  window.viewassist = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('alert helpers', () => {
  it('reads lines from a list or a single value', () => {
    expect(alertLines(undefined)).toEqual([]);
    expect(alertLines('')).toEqual([]);
    expect(alertLines(['', 'A', null, 'B', ''])).toEqual(['A', 'B']);
    expect(alertLines('Only')).toEqual(['Only']);
    expect(alertLines(['A', 2, true])).toEqual(['A', '2', 'true']);
  });

  it('reads the header as text, or none when empty', () => {
    expect(alertHeader(undefined)).toBeUndefined();
    expect(alertHeader('  ')).toBeUndefined();
    expect(alertHeader(' Leak ')).toBe('Leak');
    expect(alertHeader(3)).toBe('3');
  });

  it('counts the text height in header em', () => {
    expect(alertTextHeightEm(false, 0)).toBe(1.2);
    expect(alertTextHeightEm(true, 0)).toBe(1.2);
    expect(alertTextHeightEm(true, 2)).toBe(2.95);
    expect(alertTextHeightEm(false, 2)).toBe(1.5);
  });
});

describe('alert widget', () => {
  it('renders the icon, divider, a bold header and the other lines in full mode', async () => {
    const { el } = await createCard({
      icon: 'mdi:fire',
      header: 'Smoke detected',
      lines: ['Kitchen', '12:04'],
    });
    expect(el.dataset.layout).toBe('full');
    expect(root(el).classList.contains('full')).toBe(true);
    expect(iconOf(el)).toBe('mdi:fire');
    expect(el.shadowRoot!.querySelector('.divider')).not.toBeNull();
    expect(text(el, '.header')).toEqual(['Smoke detected']);
    expect(el.shadowRoot!.querySelector('.header')!.getAttribute('role')).toBe('heading');
    expect(text(el, '.line')).toEqual(['Kitchen', '12:04']);
    expect(root(el).style.getPropertyValue('--alert-text-em')).toBe('2.95');
    expect(root(el).style.getPropertyValue('--alert-align')).toBe('flex-start');
  });

  it('shows only the lines without a header, and only the header without lines', async () => {
    const { el: noHeader } = await createCard({ lines: ['Kitchen', '12:04'] });
    expect(noHeader.shadowRoot!.querySelector('.header')).toBeNull();
    expect(text(noHeader, '.line')).toEqual(['Kitchen', '12:04']);
    expect(root(noHeader).style.getPropertyValue('--alert-text-em')).toBe('1.5');
    const { el: onlyHeader } = await createCard({ header: 'Leak' });
    expect(text(onlyHeader, '.header')).toEqual(['Leak']);
    expect(text(onlyHeader, '.line')).toEqual([]);
    expect(root(onlyHeader).style.getPropertyValue('--alert-text-em')).toBe('1.2');
  });

  it('uses the default icon and divider', async () => {
    const { el } = await createCard({ lines: ['Hello'] });
    expect(iconOf(el)).toBe('mdi:alert-circle-outline');
    expect(el.shadowRoot!.querySelector('.divider')).not.toBeNull();
  });

  it('colours the icon with any CSS colour, as written', async () => {
    const iconColor = (el: HTMLElement) => root(el).style.getPropertyValue('--alert-icon-color');
    const { el: none } = await createCard({ lines: ['A'] });
    expect(iconColor(none)).toBe('');
    for (const colour of ['crimson', '#ff0000', 'rgb(255, 0, 0)', 'var(--primary-color)']) {
      const { el } = await createCard({ icon_color: colour, lines: ['A'] });
      expect(iconColor(el)).toBe(colour);
    }
  });

  it('ignores a View Assist icon colour the browser rejects', async () => {
    stubColorParser();
    window.viewassist = { config: { alert: { colour: 'nope' } }, server_time_delta: 0 } as never;
    const { el } = await createCard({ icon_color: '{va:alert.colour}', lines: ['A'] });
    expect(root(el).style.getPropertyValue('--alert-icon-color')).toBe('');
  });

  it('fills the icon colour from card variables and View Assist values', async () => {
    const iconColor = (el: HTMLElement) => root(el).style.getPropertyValue('--alert-icon-color');
    const { el: fromVar } = await createCard(
      { icon_color: '{var:colour}', lines: ['A'] },
      { variables: { colour: 'red' } },
    );
    expect(iconColor(fromVar)).toBe('red');
    window.viewassist = { config: { alert: { colour: 'amber' } }, server_time_delta: 0 } as never;
    const { el: fromVa } = await createCard({ icon_color: '{va:alert.colour}', lines: ['A'] });
    expect(iconColor(fromVa)).toBe('amber');
  });

  it('colours the header and the lines, as the icon', async () => {
    const vars = (el: HTMLElement) =>
      ['--alert-header-color', '--alert-lines-color'].map((name) =>
        root(el).style.getPropertyValue(name),
      );
    const { el: none } = await createCard({ header: 'H', lines: ['A'] });
    expect(vars(none)).toEqual(['', '']);
    const { el } = await createCard({
      header: 'H',
      header_color: '#ff0000',
      lines: ['A'],
      lines_color: 'var(--primary-color)',
    });
    expect(vars(el)).toEqual(['#ff0000', 'var(--primary-color)']);
    // From card variables and View Assist values; an invalid View Assist value is ignored.
    window.viewassist = {
      config: { alert: { header: 'amber', lines: 'nope' } },
      server_time_delta: 0,
    } as never;
    stubColorParser();
    const { el: filled } = await createCard(
      {
        header: 'H',
        header_color: '{va:alert.header}',
        lines: ['A'],
        lines_color: '{var:colour}',
      },
      { variables: { colour: 'blue' } },
    );
    expect(vars(filled)).toEqual(['amber', 'blue']);
    const { el: invalid } = await createCard({ lines: ['A'], lines_color: '{va:alert.lines}' });
    expect(vars(invalid)).toEqual(['', '']);
  });

  it('hides the divider when turned off, and has none without an icon', async () => {
    const { el } = await createCard({ show_divider: false, lines: ['A'] });
    expect(el.shadowRoot!.querySelector('.divider')).toBeNull();
    expect(el.shadowRoot!.querySelector('.icon')).not.toBeNull();
    const { el: noIcon } = await createCard({ icon: '', lines: ['A'] });
    expect(noIcon.shadowRoot!.querySelector('.icon')).toBeNull();
    expect(noIcon.shadowRoot!.querySelector('.divider')).toBeNull();
  });

  it('stacks in panel mode, centred by default', async () => {
    const { el } = await createCard({ layout: 'panel', lines: ['A', 'B'] });
    expect(el.dataset.layout).toBe('panel');
    expect(root(el).classList.contains('panel')).toBe(true);
    expect(root(el).style.getPropertyValue('--alert-align')).toBe('center');
    expect(root(el).style.getPropertyValue('--alert-text-align')).toBe('center');
  });

  it("is on the theme's card background, solid by default", async () => {
    const { el } = await createCard({ lines: ['A'] });
    expect(root(el).classList.contains('surface')).toBe(true);
    expect(root(el).classList.contains('solid')).toBe(true);
    expect(root(el).style.getPropertyValue('--surface-background')).toBe(
      'var(--va-card-base-background)',
    );
    // Over half see-through, the card's light text over the background image is kept.
    const { el: clear } = await createCard({ lines: ['A'], transparency: 80 });
    expect(root(clear).classList.contains('solid')).toBe(false);
  });

  it('applies alignment, transparency, sizes and weights', async () => {
    const { el } = await createCard({
      lines: ['A'],
      align: 'right',
      transparency: 30,
      header_font_size: 40,
      header_font_weight: 'black',
      text_font_size: '2rem',
      text_font_weight: 'light',
    });
    const style = root(el).style;
    expect(style.getPropertyValue('--alert-align')).toBe('flex-end');
    // 30% transparency: the theme's card background mixed with transparent, still solid text.
    expect(style.getPropertyValue('--surface-background')).toBe(
      'color-mix(in srgb, var(--va-card-base-background) 70%, transparent)',
    );
    expect(root(el).classList.contains('solid')).toBe(true);
    expect(style.getPropertyValue('--alert-header-size')).toBe('40px');
    expect(style.getPropertyValue('--alert-text-size')).toBe('2rem');
    expect(style.getPropertyValue('--alert-header-weight')).toBe('900');
    expect(style.getPropertyValue('--alert-text-weight')).toBe('300');
  });

  it('shows a hint without text only in the preview', async () => {
    const { el } = await createCard();
    expect(text(el, '.text')).toEqual(['']);
    const { el: preview } = await createCard({}, { preview: true });
    expect(text(preview, '.hint')).toEqual(["Add the alert's text in Settings."]);
  });

  it('fills card variables in the icon and lines, including a whole list', async () => {
    const { el } = await createCard(
      { icon: '{var:icon}', header: '{var:title}', lines: ['In the {var:room}'] },
      { variables: { icon: 'mdi:water', title: 'Leak', room: 'garage' } },
    );
    expect(iconOf(el)).toBe('mdi:water');
    expect(text(el, '.header')).toEqual(['Leak']);
    expect(text(el, '.line')).toEqual(['In the garage']);

    const { el: list } = await createCard(
      { lines: '{var:lines}' },
      { variables: { lines: '{va:alert_lines}' } },
    );
    // Off-device the View Assist value is missing: no lines.
    expect(text(list, '.line')).toEqual([]);
  });

  it('fills View Assist values in the icon and lines, following the device', async () => {
    window.viewassist = {
      config: { alert: { icon: 'mdi:bell', title: 'Doorbell', where: 'Front door' } },
      server_time_delta: 0,
    } as never;
    const { el } = await createCard({
      icon: '{va:alert.icon}',
      header: '{va:alert.title}',
      lines: ['At the {va:alert.where}'],
    });
    expect(iconOf(el)).toBe('mdi:bell');
    expect(text(el, '.header')).toEqual(['Doorbell']);
    expect(text(el, '.line')).toEqual(['At the Front door']);

    window.viewassist = {
      config: { alert: { title: 'Parcel' } },
      server_time_delta: 0,
    } as never;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    await el.updateComplete;
    // A missing whole icon falls back to the default; a missing value in text is empty.
    expect(iconOf(el)).toBe('mdi:alert-circle-outline');
    expect(text(el, '.header')).toEqual(['Parcel']);
    expect(text(el, '.line')).toEqual(['At the']);

    window.viewassist = { config: { alert: {} }, server_time_delta: 0 } as never;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    await el.updateComplete;
    // A missing whole header: no header row.
    expect(el.shadowRoot!.querySelector('.header')).toBeNull();
  });
});

describe('alert definition', () => {
  it('validates options', () => {
    const ok = (config: Partial<AlertWidgetConfig>) => () =>
      alertWidget.validate!({ type: 'alert', ...config });
    expect(ok({ lines: ['A', 1], icon: 'mdi:x', layout: 'panel', transparency: 50 })).not.toThrow();
    expect(ok({ lines: 'Just one', header: 'Leak' })).not.toThrow();
    expect(ok({ header: ['A'] as never })).toThrow('alert: header must be text');
    expect(ok({ layout: 'big' as never })).toThrow('alert: layout must be one of full, panel');
    expect(ok({ icon: 3 as never })).toThrow('alert: icon must be text');
    expect(ok({ icon_color: '#ff0000' })).not.toThrow();
    expect(ok({ icon_color: '{va:alert.colour}' })).not.toThrow();
    expect(ok({ icon_color: 3 as never })).toThrow('alert: icon_color must be a CSS colour');
    // happy-dom accepts any colour; the browser's parser decides.
    stubColorParser();
    expect(ok({ icon_color: 'nope' })).toThrow('alert: icon_color must be a CSS colour');
    expect(ok({ icon_color: 'rgb(255 0 0)' })).not.toThrow();
    expect(ok({ header_color: 'teal', lines_color: '{var:c}' })).not.toThrow();
    expect(ok({ header_color: 'nope' })).toThrow('alert: header_color must be a CSS colour');
    expect(ok({ lines_color: 'nope' })).toThrow('alert: lines_color must be a CSS colour');
    expect(ok({ show_divider: 'yes' as never })).toThrow(
      'alert: show_divider must be true or false',
    );
    expect(ok({ lines: [{ a: 1 }] })).toThrow('alert: lines must be a list of text');
    expect(ok({ transparency: 120 })).toThrow('alert: transparency must be');
    expect(ok({ align: 'up' as never })).toThrow('alert: align must be one of');
    expect(ok({ header_font_size: 'huge' })).toThrow('alert: header_font_size must be');
    expect(ok({ text_font_weight: 'heavy' as never })).toThrow('alert: text_font_weight must be');
  });

  it('shows a bad variable value as a warning in the card', async () => {
    const { card, el } = await createCard(
      { show_divider: '{var:divider}', lines: ['A'] },
      { variables: { divider: 'sometimes' } },
    );
    expect(el).toBeNull();
    expect(card.shadowRoot!.querySelector('ha-alert')!.textContent).toContain(
      'show_divider must be true or false',
    );
  });

  it("normalizes: drops the mode's own alignment and an empty list, keeps empty rows", () => {
    expect(alertWidget.normalize!({ type: 'alert', align: 'left' })).toEqual({ type: 'alert' });
    expect(alertWidget.normalize!({ type: 'alert', layout: 'panel', align: 'center' })).toEqual({
      type: 'alert',
      layout: 'panel',
    });
    expect(alertWidget.normalize!({ type: 'alert', layout: 'panel', align: 'left' })).toEqual({
      type: 'alert',
      layout: 'panel',
      align: 'left',
    });
    // HA's list editor adds a row as ''; dropping it would make "Add" do nothing.
    expect(alertWidget.normalize!({ type: 'alert', lines: [''] }).lines).toEqual(['']);
    expect(alertWidget.normalize!({ type: 'alert', lines: ['A', ''] }).lines).toEqual(['A', '']);
    expect(alertWidget.normalize!({ type: 'alert', lines: [] })).toEqual({ type: 'alert' });
    // The default icon is the unset one.
    expect(alertWidget.normalize!({ type: 'alert', icon: 'mdi:alert-circle-outline' })).toEqual({
      type: 'alert',
    });
  });

  it("edits the icon with HA's choose selector, the way matching the saved icon", () => {
    const t = scopedLocalize(undefined, 'widgets.alert');
    const common = scopedLocalize(undefined, 'common');
    const hass = { ...mockHass([]), config: { version: '2026.1.0' } } as never;
    const icon = (config: Record<string, unknown>, withHass: unknown = hass) =>
      flattenFormSections(
        alertWidget.schema(t, { type: 'alert', ...config }, common, withHass as never),
      ).find((s) => s.name === 'icon') as unknown as Record<string, unknown>;
    const picker = { icon: { placeholder: 'mdi:alert-circle-outline' } };

    expect(icon({}).selector).toEqual({
      choose: {
        choices: { builtin: { selector: picker }, placeholder: { selector: { text: {} } } },
        translation_key: 'selector.icon',
      },
    });
    // Unset or an mdi icon: built in; a placeholder of either kind: placeholder.
    expect(icon({}).choose_active).toBe('builtin');
    expect(icon({ icon: 'mdi:fire' }).choose_active).toBe('builtin');
    for (const value of ['{var:alert_icon}', '{va:alert.icon}', 'mdi:{var:name}']) {
      expect(icon({ icon: value }).choose_active).toBe('placeholder');
    }
    // HA before 2026.1 (or no version): the picker alone, which also takes typed text.
    expect(icon({}, { ...mockHass([]), config: { version: '2025.12.4' } }).selector).toEqual(
      picker,
    );
    expect(icon({}, null).selector).toEqual(picker);
  });

  it('puts its fields in the layout, style and settings panels', () => {
    const t = scopedLocalize(undefined, 'widgets.alert');
    const common = scopedLocalize(undefined, 'common');
    const schema = alertWidget.schema(t, { type: 'alert' }, common);
    expect(schema.map((s) => s.name)).toEqual(['layout', 'style', 'settings']);
    const names = flattenFormSections(schema)
      .flatMap((s) => ('schema' in s && s.type === 'grid' ? s.schema : [s]))
      .map((s) => s.name);
    expect(names).toEqual([
      'align',
      'layout',
      'transparency',
      'header_font_size',
      'header_font_weight',
      'text_font_size',
      'text_font_weight',
      'icon',
      'icon_color',
      'show_divider',
      'header',
      'header_color',
      'lines',
      'lines_color',
    ]);
    const align = flattenFormSections(schema).find((s) => s.name === 'align') as {
      default?: string;
    };
    expect(align.default).toBe('left');
    const panelAlign = flattenFormSections(
      alertWidget.schema(t, { type: 'alert', layout: 'panel' }, common),
    ).find((s) => s.name === 'align') as { default?: string };
    expect(panelAlign.default).toBe('center');
  });

  it('describes itself by its header and mode', () => {
    const t = scopedLocalize(undefined, 'widgets.alert');
    expect(alertWidget.describe!(t, { type: 'alert', header: 'Leak', lines: ['Garage'] })).toBe(
      'Leak · Full page',
    );
    // Without a header, the first line.
    expect(alertWidget.describe!(t, { type: 'alert', lines: ['Garage'] })).toBe(
      'Garage · Full page',
    );
    expect(alertWidget.describe!(t, { type: 'alert', layout: 'panel' })).toBe('Alert · Panel');
  });
});
