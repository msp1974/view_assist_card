import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureHandwritingFont, HANDWRITING_FONT, resetHandwritingFont } from '../src/utils/fonts';

class MockFontFace {
  public constructor(
    public family: string,
    public source: string,
    public descriptors: Record<string, string>,
  ) {}

  public load = vi.fn(() => Promise.resolve(this));
}

let faces: MockFontFace[];

beforeEach(() => {
  faces = [];
  resetHandwritingFont();
  vi.stubGlobal('FontFace', MockFontFace);
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: {
      add: (face: MockFontFace) => faces.push(face),
      [Symbol.iterator]: () => faces[Symbol.iterator](),
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete (document as unknown as { fonts?: unknown }).fonts;
});

describe('handwriting font', () => {
  it('adds the embedded font to the document once', () => {
    ensureHandwritingFont();
    ensureHandwritingFont();
    expect(faces).toHaveLength(1);
    expect(faces[0].family).toBe(HANDWRITING_FONT);
    expect(faces[0].source).toMatch(/^url\(.+\.woff2.*\) format\('woff2'\)$/);
    expect(faces[0].descriptors).toMatchObject({ weight: '400', display: 'block' });
    expect(faces[0].load).toHaveBeenCalledOnce();
  });

  it('reuses a face added by another copy of the bundle', () => {
    faces.push(new MockFontFace(`"${HANDWRITING_FONT}"`, '', {}));
    ensureHandwritingFont();
    expect(faces).toHaveLength(1);
  });

  it('does nothing without the FontFace API', () => {
    vi.stubGlobal('FontFace', undefined);
    expect(() => ensureHandwritingFont()).not.toThrow();
    expect(faces).toHaveLength(0);
  });
});
