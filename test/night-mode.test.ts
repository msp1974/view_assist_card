import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearLoadedBackgrounds } from '../src/background/background';
import type { ViewAssistCardEditor } from '../src/editor/view-assist-card-editor';
import { nightFilter, resolveNightMode } from '../src/night-mode';
import '../src/view-assist-card';
import type { ViewAssistCard } from '../src/view-assist-card';
import type { ViewAssistCardConfig } from '../src/types/config';
import { POLL_INTERVAL_MS } from '../src/viewassist/store';
import type { VAStatus } from '../src/viewassist/types';
import { mockHass } from './helpers';

type Updatable = HTMLElement & { updateComplete: Promise<boolean> };

const VA_BG = '/local/viewassist/backgrounds/one.jpg';

async function createCard(status: VAStatus | undefined, nightMode?: unknown) {
  window.viewassist = status ? { config: status } : undefined;
  const card = document.createElement('view-assist-card') as ViewAssistCard;
  card.setConfig({
    type: 'custom:view-assist-card',
    ...(nightMode === undefined ? {} : { night_mode: nightMode as never }),
  });
  card.hass = mockHass();
  document.body.appendChild(card);
  await card.updateComplete;
  const haCard = card.shadowRoot!.querySelector('ha-card') as HTMLElement;
  const background = card.shadowRoot!.querySelector('va-card-background') as Updatable & {
    url?: string;
  };
  return { card, haCard, background };
}

beforeEach(() => vi.useFakeTimers());

afterEach(() => {
  document.body.innerHTML = '';
  window.viewassist = undefined;
  clearLoadedBackgrounds();
  vi.useRealTimers();
});

describe('resolveNightMode', () => {
  it('follows the device by default', () => {
    expect(resolveNightMode(undefined)).toEqual({ brightness: 10 });
    expect(resolveNightMode({ brightness: 30 })).toEqual({ brightness: 30 });
    // 0 is allowed: a black screen.
    expect(resolveNightMode({ brightness: 0 })).toEqual({ brightness: 0 });
    // The old on/off option is ignored.
    expect(resolveNightMode({ enabled: false, brightness: 30 } as never)).toEqual({
      brightness: 30,
    });
  });

  it('validates', () => {
    expect(() => resolveNightMode('on')).toThrow(/night_mode/);
    expect(() => resolveNightMode({ brightness: -5 })).toThrow(/brightness/);
    expect(() => resolveNightMode({ brightness: 55 })).toThrow(/0 to 50/);
    expect(() => resolveNightMode({ brightness: '30' })).toThrow(/brightness/);
  });

  it('dims and warms', () => {
    expect(nightFilter(35)).toBe('brightness(0.35) sepia(0.4) saturate(1.2)');
  });
});

describe('card night mode', () => {
  it('turns the card black and dim while the device is in night mode', async () => {
    const { haCard, background } = await createCard({ night_mode: true, background: VA_BG });
    expect(haCard.classList.contains('night')).toBe(true);
    expect(haCard.style.getPropertyValue('--va-night-filter')).toBe(nightFilter(10));
    // No background image at night (and so no light "over a photo" text either).
    expect(background.url).toBeUndefined();
    expect(haCard.classList.contains('has-background')).toBe(false);
  });

  it('is off when the device is not in night mode, and off-device', async () => {
    const normal = await createCard({ night_mode: false, background: VA_BG });
    expect(normal.haCard.classList.contains('night')).toBe(false);
    expect(normal.haCard.style.getPropertyValue('--va-night-filter')).toBe('');
    expect(normal.background.url).toBe(VA_BG);
    document.body.innerHTML = '';
    const offDevice = await createCard(undefined);
    expect(offDevice.haCard.classList.contains('night')).toBe(false);
    document.body.innerHTML = '';
    // Only the night_mode status counts, not the mode.
    const byMode = await createCard({ mode: 'night' });
    expect(byMode.haCard.classList.contains('night')).toBe(false);
  });

  it('can be set brighter or darker, but not turned off', async () => {
    const brighter = await createCard({ night_mode: true }, { brightness: 40 });
    expect(brighter.haCard.style.getPropertyValue('--va-night-filter')).toBe(nightFilter(40));
    document.body.innerHTML = '';
    // An old `enabled: false` no longer turns it off.
    const old = await createCard({ night_mode: true }, { enabled: false });
    expect(old.haCard.classList.contains('night')).toBe(true);
  });

  it('follows the device as its mode changes', async () => {
    const { card, haCard } = await createCard({ night_mode: false, background: VA_BG });
    window.viewassist = { config: { night_mode: true, background: VA_BG } };
    vi.advanceTimersByTime(POLL_INTERVAL_MS);
    await card.updateComplete;
    expect(haCard.classList.contains('night')).toBe(true);
    window.viewassist = { config: { night_mode: false, background: VA_BG } };
    vi.advanceTimersByTime(POLL_INTERVAL_MS);
    await card.updateComplete;
    expect(haCard.classList.contains('night')).toBe(false);
    expect(haCard.classList.contains('has-background')).toBe(true);
  });

  it('rejects invalid options in setConfig', () => {
    const card = document.createElement('view-assist-card') as ViewAssistCard;
    expect(() => card.setConfig({ type: 'x', night_mode: { brightness: 100 } as never })).toThrow(
      /brightness/,
    );
  });

  it('gives the card a dark palette, then dims it', () => {
    const css = String(
      (customElements.get('view-assist-card') as unknown as { styles: object }).styles,
    );
    expect(css).toContain('filter: var(--va-night-filter)');
    expect(css).toContain('--va-todo-paper-color: var(--va-night-surface-color, #161616)');
  });
});

describe('night mode editor', () => {
  async function nightForm(config: Partial<ViewAssistCardConfig>) {
    const editor = document.createElement('view-assist-card-editor') as ViewAssistCardEditor;
    editor.hass = mockHass();
    editor.setConfig({ type: 'custom:view-assist-card', ...config });
    const changed = vi.fn();
    editor.addEventListener('config-changed', (ev) =>
      changed((ev as CustomEvent<{ config: ViewAssistCardConfig }>).detail.config),
    );
    document.body.appendChild(editor);
    await editor.updateComplete;
    const tabs = editor.shadowRoot!.querySelector('va-card-editor-tabs:not(.configs)') as Updatable;
    await tabs.updateComplete;
    (tabs.shadowRoot!.querySelector('#tab-card') as HTMLElement).click();
    await editor.updateComplete;
    const night = editor.shadowRoot!.querySelector('va-card-night-mode-editor') as Updatable;
    await night.updateComplete;
    const form = night.shadowRoot!.querySelector('ha-form') as HTMLElement & {
      schema: { name: string }[];
      data: Record<string, unknown>;
    };
    const change = (value: unknown) =>
      form.dispatchEvent(new CustomEvent('value-changed', { detail: { value } }));
    return { form, change, changed };
  }

  it('shows the defaults and saves only what differs', async () => {
    const { form, change, changed } = await nightForm({});
    expect(form.data).toEqual({ brightness: 10 });
    expect(form.schema).toEqual([
      expect.objectContaining({
        name: 'brightness',
        selector: { number: expect.objectContaining({ min: 0, max: 50 }) },
      }),
    ]);
    change({ brightness: 25 });
    expect(changed.mock.lastCall![0].night_mode).toEqual({ brightness: 25 });
    change({ brightness: 0 });
    expect(changed.mock.lastCall![0].night_mode).toEqual({ brightness: 0 });
    change({ brightness: 10 });
    expect(changed.mock.lastCall![0]).not.toHaveProperty('night_mode');
  });

  it('drops an old on/off option', async () => {
    const { change, changed } = await nightForm({ night_mode: { enabled: false } as never });
    change({ enabled: false, brightness: 25 });
    expect(changed.mock.lastCall![0].night_mode).toEqual({ brightness: 25 });
  });
});
