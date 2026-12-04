/** Injected at build time by @rollup/plugin-replace (and vitest `define`). */
declare const __CARD_VERSION__: string;

/** Fonts are embedded in the bundle as data URLs (rollup `inlineFonts`; a URL in vitest). */
declare module '*.woff2' {
  const url: string;
  export default url;
}
