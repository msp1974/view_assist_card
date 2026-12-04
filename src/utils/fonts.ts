import patrickHand from '../fonts/patrick-hand-latin-400.woff2';

/** Family name of the embedded handwriting font, distinct from any installed "Patrick Hand". */
export const HANDWRITING_FONT = 'VA Patrick Hand';

let added = false;

const unquote = (family: string) => family.replace(/^["']|["']$/g, '');

/**
 * Add the embedded handwriting font (the to-do widget's notepaper style) to the page, once, the
 * first time it is needed. Fonts must be registered on the document: `@font-face` inside a shadow
 * root is ignored. The bundle may be loaded twice, so an existing face is reused.
 */
export function ensureHandwritingFont(): void {
  if (added) return;
  added = true;
  if (typeof FontFace === 'undefined' || !document.fonts) return;
  if ([...document.fonts].some((face) => unquote(face.family) === HANDWRITING_FONT)) return;
  /*! Patrick Hand font: Copyright (c) 2010-2012 Patrick Wagesreiter. SIL Open Font License 1.1 (https://openfontlicense.org) */
  const face = new FontFace(HANDWRITING_FONT, `url(${patrickHand}) format('woff2')`, {
    weight: '400',
    style: 'normal',
    // A data URL loads in a moment, so hide text briefly rather than repaint it in a new font.
    display: 'block',
  });
  document.fonts.add(face);
  face.load().catch(() => {
    // Falls back to the next font in the notepaper stack.
  });
}

/** For tests. */
export function resetHandwritingFont(): void {
  added = false;
}
