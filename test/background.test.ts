import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearLoadedBackgrounds } from '../src/background/background';
import {
  backgroundColor,
  backgroundUrl,
  hexToRgb,
  isDarkColor,
  resolveBackground,
  rgbToHex,
} from '../src/background/config';
import '../src/view-assist-card';
import type { ViewAssistCard } from '../src/view-assist-card';
import type { VAStatus } from '../src/viewassist/types';
import { mockHass } from './helpers';

type Updatable = HTMLElement & { updateComplete: Promise<boolean> };

const VA_BG = '/local/viewassist/backgrounds/one.jpg?v=1';

async function createCard(background: unknown, status?: VAStatus) {
  window.viewassist = status ? { config: status } : undefined;
  const card = document.createElement('view-assist-card') as ViewAssistCard;
  card.setConfig({ type: 'custom:view-assist-card', background: background as never });
  card.hass = mockHass();
  document.body.appendChild(card);
  await card.updateComplete;
  const bg = card.shadowRoot!.querySelector('va-card-background') as Updatable;
  await bg.updateComplete;
  return { card, bg };
}

const images = (bg: HTMLElement) => [...bg.shadowRoot!.querySelectorAll('img')];

beforeEach(() => vi.useFakeTimers());

afterEach(() => {
  document.body.innerHTML = '';
  window.viewassist = undefined;
  clearLoadedBackgrounds();
  vi.useRealTimers();
});

describe('resolveBackground', () => {
  it('defaults to the View Assist background', () => {
    expect(resolveBackground(undefined)).toEqual({ source: 'view_assist', fit: 'cover', dim: 20 });
  });

  it('accepts shorthand strings', () => {
    expect(resolveBackground('none').source).toBe('none');
    expect(resolveBackground('/local/a.jpg')).toMatchObject({
      source: 'image',
      image: '/local/a.jpg',
    });
  });

  it('accepts a colour, also as a hex shorthand', () => {
    expect(resolveBackground('#1e3a5f')).toMatchObject({ source: 'color', color: '#1e3a5f' });
    expect(backgroundColor(resolveBackground({ source: 'color', color: '#fff' }))).toBe('#fff');
    expect(backgroundColor(resolveBackground('none'))).toBeUndefined();
    expect(() => resolveBackground({ source: 'color' })).toThrow(/color must be a hex/);
    expect(() => resolveBackground({ source: 'color', color: 'red; x' })).toThrow(/hex/);
  });

  it('converts colours for the picker and picks the text colour', () => {
    expect(hexToRgb('#1e3a5f')).toEqual([30, 58, 95]);
    expect(hexToRgb('#fa0')).toEqual([255, 170, 0]);
    expect(hexToRgb('nope')).toBeUndefined();
    expect(rgbToHex([30, 58, 95])).toBe('#1e3a5f');
    expect(isDarkColor('#1e3a5f')).toBe(true);
    expect(isDarkColor('#ffeecc')).toBe(false);
  });

  it('validates', () => {
    expect(() => resolveBackground({ source: 'image' })).toThrow(/image is required/);
    expect(() => resolveBackground({ source: 'video' })).toThrow(/source/);
    expect(() => resolveBackground({ fit: 'stretch' })).toThrow(/fit/);
    expect(() => resolveBackground({ dim: 100 })).toThrow(/dim/);
    expect(() => resolveBackground(42)).toThrow(/background/);
  });

  it('picks the URL for the source', () => {
    const va: VAStatus = { background: VA_BG };
    expect(backgroundUrl(resolveBackground(undefined), va)).toBe(VA_BG);
    expect(backgroundUrl(resolveBackground(undefined), undefined)).toBeUndefined();
    expect(backgroundUrl(resolveBackground('/local/a.jpg'), va)).toBe('/local/a.jpg');
    expect(backgroundUrl(resolveBackground('none'), va)).toBeUndefined();
  });
});

describe('card background', () => {
  it('shows the View Assist background by default with light text', async () => {
    const { card, bg } = await createCard(undefined, { background: VA_BG });
    expect(images(bg).map((img) => img.getAttribute('src'))).toEqual([VA_BG]);
    expect(card.shadowRoot!.querySelector('ha-card')!.classList.contains('has-background')).toBe(
      true,
    );
  });

  it('uses a custom image instead of the View Assist one', async () => {
    const { bg } = await createCard(
      { image: '/local/mine.jpg', source: 'image' },
      {
        background: VA_BG,
      },
    );
    expect(images(bg).map((img) => img.getAttribute('src'))).toEqual(['/local/mine.jpg']);
  });

  it('renders no image for source none or off-device', async () => {
    const none = await createCard('none', { background: VA_BG });
    expect(images(none.bg)).toHaveLength(0);
    expect(none.card.shadowRoot!.querySelector('ha-card.has-background')).toBeNull();

    document.body.innerHTML = '';
    const offDevice = await createCard(undefined);
    expect(images(offDevice.bg)).toHaveLength(0);
  });

  it('fills the card with a colour, with light text when it is dark', async () => {
    const dark = await createCard({ source: 'color', color: '#1e3a5f' }, { background: VA_BG });
    expect(images(dark.bg)).toHaveLength(0);
    const layer = dark.bg.shadowRoot!.querySelector('.color') as HTMLElement;
    expect(layer.style.background).toMatch(/#1e3a5f|rgb\(30, 58, 95\)/);
    const haCard = dark.card.shadowRoot!.querySelector('ha-card')!;
    expect(haCard.classList.contains('dark-color')).toBe(true);
    expect(haCard.classList.contains('has-background')).toBe(false);

    document.body.innerHTML = '';
    const light = await createCard('#ffeecc');
    expect(light.card.shadowRoot!.querySelector('ha-card.dark-color')).toBeNull();
    expect(light.bg.shadowRoot!.querySelector('.color')).not.toBeNull();
  });

  it('cross-fades to a rotated View Assist background once loaded', async () => {
    const { card, bg } = await createCard(undefined, { background: VA_BG });
    images(bg)[0].dispatchEvent(new Event('load'));
    await bg.updateComplete;
    expect(images(bg)[0].classList.contains('visible')).toBe(true);

    const next = '/local/viewassist/backgrounds/two.jpg?v=2';
    window.viewassist = { config: { background: next } };
    await vi.advanceTimersByTimeAsync(1000);
    await card.updateComplete;
    await bg.updateComplete;

    const bySrc = (src: string) => images(bg).find((img) => img.getAttribute('src') === src)!;
    expect(images(bg)).toHaveLength(2);
    // Old image stays visible until the new one has loaded.
    expect(bySrc(VA_BG).classList.contains('visible')).toBe(true);
    expect(bySrc(next).classList.contains('visible')).toBe(false);
    bySrc(next).dispatchEvent(new Event('load'));
    await bg.updateComplete;
    expect(bySrc(next).classList.contains('visible')).toBe(true);
    expect(bySrc(VA_BG).classList.contains('visible')).toBe(false);
  });

  it('shows an already loaded image at once in a new card', async () => {
    const first = await createCard(undefined, { background: VA_BG });
    expect(images(first.bg)[0].classList.contains('visible')).toBe(false);
    images(first.bg)[0].dispatchEvent(new Event('load'));
    document.body.innerHTML = '';

    const { bg } = await createCard(undefined, { background: VA_BG });
    const [img] = images(bg);
    expect(img.classList.contains('visible')).toBe(true);
    expect(img.classList.contains('instant')).toBe(true);
    img.dispatchEvent(new Event('load'));
    await bg.updateComplete;
    // Later rotations cross-fade again.
    expect(images(bg)[0].classList.contains('instant')).toBe(false);
  });

  it('applies fit and dim', async () => {
    const { bg } = await createCard({ fit: 'contain', dim: 50 }, { background: VA_BG });
    expect(images(bg)[0].style.objectFit).toBe('contain');
    expect((bg.shadowRoot!.querySelector('.dim') as HTMLElement).style.opacity).toBe('0.5');
  });
});
