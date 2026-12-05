import { afterEach, describe, expect, it } from 'vitest';
import '../src/view-assist-card';
import { ViewAssistCard } from '../src/view-assist-card';
import { mockHass } from './helpers';

async function createCard(config: Record<string, unknown>) {
  const card = document.createElement('view-assist-card') as ViewAssistCard;
  card.setConfig({ type: 'custom:view-assist-card', ...config });
  card.hass = mockHass();
  document.body.appendChild(card);
  await card.updateComplete;
  return card;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('view-assist-card', () => {
  it('registers with the card picker', () => {
    expect(window.customCards?.some((c) => c.type === 'view-assist-card')).toBe(true);
  });

  it('rejects widgets that are not a list', () => {
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    expect(() => card.setConfig({ type: 'x', widgets: {} as never })).toThrow(/list/);
  });

  it('rejects widgets without a type', () => {
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    expect(() => card.setConfig({ type: 'x', widgets: [{} as never] })).toThrow(/Widget 1/);
  });

  it('runs widget validation', () => {
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    expect(() =>
      card.setConfig({ type: 'x', widgets: [{ type: 'clock', date_format: 'tiny' }] }),
    ).toThrow(/date_format/);
  });

  it('rejects invalid clock font sizes', () => {
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    expect(() =>
      card.setConfig({ type: 'x', widgets: [{ type: 'clock', time_font_size: 'huge' }] }),
    ).toThrow(/time_font_size/);
    expect(() =>
      card.setConfig({ type: 'x', widgets: [{ type: 'clock', date_font_size: '3rem' }] }),
    ).not.toThrow();
  });

  it('rejects unknown clock font weights', () => {
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    expect(() =>
      card.setConfig({ type: 'x', widgets: [{ type: 'clock', time_font_weight: 'heavy' }] }),
    ).toThrow(/time_font_weight/);
    expect(() =>
      card.setConfig({ type: 'x', widgets: [{ type: 'clock', date_font_weight: 'semi_bold' }] }),
    ).not.toThrow();
  });

  it('does not need an entity (and ignores a leftover one)', () => {
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    expect(() => card.setConfig({ type: 'custom:view-assist-card' })).not.toThrow();
    expect(() => card.setConfig({ type: 'x', entity: 'light.light' })).not.toThrow();
    expect(Object.keys(ViewAssistCard.getStubConfig())).not.toContain('entity');
  });

  it('defaults to the grid layout and accepts string shorthand', async () => {
    // A missing or old stack layout becomes a grid too (migrate.ts).
    for (const layout of [undefined, 'grid', 'stack']) {
      const card = await createCard({ layout });
      expect(card.shadowRoot!.querySelector('va-card-layout-grid')).not.toBeNull();
    }
  });

  it('renders widgets into the layout slot with defaults applied', async () => {
    const card = await createCard({ widgets: [{ type: 'clock', show_seconds: true }] });
    const clock = card.shadowRoot!.querySelector('va-card-widget-clock') as HTMLElement & {
      config: Record<string, unknown>;
    };
    expect(clock.parentElement?.tagName).toBe('VA-CARD-LAYOUT-GRID');
    expect(clock.getAttribute('slot')).toBe('main');
    expect(clock.config).toMatchObject({
      show_seconds: true,
      show_date: true,
      date_format: 'full',
    });
  });

  it('falls back to the default slot for unknown slots', async () => {
    const card = await createCard({ widgets: [{ type: 'clock', slot: 'nowhere' }] });
    expect(card.shadowRoot!.querySelector('va-card-widget-clock')!.getAttribute('slot')).toBe(
      'main',
    );
  });

  it('warns about unknown widgets and layouts without breaking', async () => {
    let card = await createCard({ widgets: [{ type: 'bogus' }, { type: 'clock' }] });
    expect(card.shadowRoot!.querySelector('ha-alert')?.textContent).toContain('bogus');
    expect(card.shadowRoot!.querySelector('va-card-widget-clock')).not.toBeNull();

    card = await createCard({ layout: 'bogus' });
    expect(card.shadowRoot!.querySelector('ha-alert')?.textContent).toContain('bogus');
  });

  it('takes grid options from the layout', async () => {
    const card = await createCard({});
    expect(card.getGridOptions()).toMatchObject({ columns: 'full' });
  });
});
