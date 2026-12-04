import { readFileSync, rmSync } from 'node:fs';
import json from '@rollup/plugin-json';
import nodeResolve from '@rollup/plugin-node-resolve';
import replace from '@rollup/plugin-replace';
import terser from '@rollup/plugin-terser';
import typescript from '@rollup/plugin-typescript';
import serve from 'rollup-plugin-serve';

/**
 * Embed `.woff2` imports as data URLs: the bundle must stay one self-contained file, and devices
 * may have no internet access for a font CDN.
 */
const inlineFonts = () => ({
  name: 'inline-fonts',
  load(id) {
    if (!id.endsWith('.woff2')) return null;
    const data = readFileSync(id).toString('base64');
    return `export default ${JSON.stringify(`data:font/woff2;base64,${data}`)};`;
  },
});

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const dev = !!process.env.DEV;

// Production builds start from an empty dist/ so no dev sourcemaps leak into a release.
if (!dev) rmSync('dist', { recursive: true, force: true });

/** @type {import('rollup').RollupOptions} */
export default {
  input: 'src/view-assist-card.ts',
  output: {
    // Single self-contained ES module - View Assist serves it from js_modules/.
    file: 'dist/view_assist_card.js',
    format: 'es',
    sourcemap: dev,
    inlineDynamicImports: true,
  },
  plugins: [
    replace({
      preventAssignment: true,
      values: { __CARD_VERSION__: JSON.stringify(pkg.version) },
    }),
    inlineFonts(),
    nodeResolve({ browser: true }),
    json(),
    typescript({ noEmit: false, outDir: 'dist', sourceMap: dev, inlineSources: dev }),
    !dev &&
      terser({
        ecma: 2022,
        module: true,
        compress: { passes: 2 },
        // Only the embedded font's licence notice (the OFL requires it to travel with the font).
        format: { comments: /Open Font License/ },
      }),
    dev &&
      serve({
        contentBase: 'dist',
        host: '0.0.0.0',
        port: 5000,
        headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' },
      }),
  ],
  onwarn(warning, warn) {
    // Lit ships `this` at module top-level in some helpers; harmless.
    if (warning.code === 'THIS_IS_UNDEFINED') return;
    warn(warning);
  },
};
