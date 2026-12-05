import { describe, expect, it } from 'vitest';
import { localize } from '../src/localize/localize';
import { mockHass } from './helpers';

describe('localize', () => {
  it('substitutes placeholders', () => {
    expect(localize(mockHass(), 'card.unknown_widget', { type: 'x.y' })).toBe(
      'Unknown widget: x.y',
    );
  });

  it('falls back to English for unknown languages', () => {
    const hass = mockHass();
    hass.locale = { ...hass.locale, language: 'xx-YY' };
    expect(localize(hass, 'editor.groups.layout.title')).toBe('Layout');
  });

  it('returns the key when missing', () => {
    expect(localize(mockHass(), 'nope.missing')).toBe('nope.missing');
  });
});
