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
    expect(resolveNightMode(undefined)).toEqual({ enabled: true, brightness: 35 });
    expect(resolveNightMode({ brightness: 20 })).toEqual({ enabled: true, brightness: 20 });
  });

  it('validates', () => {
    expect(() => resolveNightMode('on')).toThrow(/night_mode/);
    expect(() => resolveNightMode({ enabled: 'yes' })).toThrow(/enabled/);
    expect(() => resolveNightMode({ brightness: 5 })).toThrow(/brightness/);
    expect(() => resolveNightMode({ brightness: 90 })).toThrow(/brightness/);
    expect(() => resolveNightMode({ brightness: '30' })).toThrow(/brightness/);
  });

  it('dims and warms', () => {
    expect(nightFilter(35)).toBe('brightness(0.35) sepia(0.4) saturate(1.2)');
  });
});

describe('card night mode', () => {
  it('turns the card black and dim while the device is in night mode', async () => {
    const { haCard, background } = await createCard({ mode: 'night', background: VA_BG });
    expect(haCard.classList.contains('night')).toBe(true);
    expect(haCard.style.getPropertyValue('--va-night-filter')).toBe(nightFilter(35));
    // No background image at night (and so no light "over a photo" text either).
    expect(background.url).toBeUndefined();
    expect(haCard.classList.contains('has-background')).toBe(false);
  });

  it('is off in other modes and off-device', async () => {
    const normal = await createCard({ mode: 'normal', background: VA_BG });
    expect(normal.haCard.classList.contains('night')).toBe(false);
    expect(normal.haCard.style.getPropertyValue('--va-night-filter')).toBe('');
    expect(normal.background.url).toBe(VA_BG);
    document.body.innerHTML = '';
    const offDevice = await createCard(undefined);
    expect(offDevice.haCard.classList.contains('night')).toBe(false);
  });

  it('can be turned off, or set brighter or darker', async () => {
    let { haCard } = await createCard({ mode: 'night' }, { enabled: false });
    expect(haCard.classList.contains('night')).toBe(false);
    document.body.innerHTML = '';
    ({ haCard } = await createCard({ mode: 'night' }, { brightness: 20 }));
    expect(haCard.style.getPropertyValue('--va-night-filter')).toBe(nightFilter(20));
  });

  it('follows the device as its mode changes', async () => {
    const { card, haCard } = await createCard({ mode: 'normal', background: VA_BG });
    window.viewassist = { config: { mode: 'night', background: VA_BG } };
    vi.advanceTimersByTime(POLL_INTERVAL_MS);
    await card.updateComplete;
    expect(haCard.classList.contains('night')).toBe(true);
    window.viewassist = { config: { mode: 'normal', background: VA_BG } };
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
    const tabs = editor.shadowRoot!.querySelector('va-card-editor-tabs') as Updatable;
    await tabs.updateComplete;
    (tabs.shadowRoot!.querySelector('#tab-background') as HTMLElement).click();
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
    expect(form.data).toEqual({ enabled: true, brightness: 35 });
    expect(form.schema.map((s) => s.name)).toEqual(['enabled', 'brightness']);
    change({ enabled: true, brightness: 25 });
    expect(changed.mock.lastCall![0].night_mode).toEqual({ brightness: 25 });
    change({ enabled: true, brightness: 35 });
    expect(changed.mock.lastCall![0]).not.toHaveProperty('night_mode');
  });

  it('drops the brightness when turned off', async () => {
    const { form, change, changed } = await nightForm({ night_mode: { enabled: false } });
    expect(form.schema.map((s) => s.name)).toEqual(['enabled']);
    change({ enabled: false, brightness: 25 });
    expect(changed.mock.lastCall![0].night_mode).toEqual({ enabled: false });
  });
});
