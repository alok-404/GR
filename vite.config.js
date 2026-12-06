import { defineConfig } from 'vite';
import { SVG_PARTS } from './scripts/svg-gen.mjs';

// Replaces <!--svg:name--> markers in index.html with procedurally generated SVG.
function inlineProceduralSvg() {
  return {
    name: 'grevix-inline-svg',
    transformIndexHtml(html) {
      return html.replace(/<!--svg:([\w-]+)-->/g, (m, name) => (SVG_PARTS[name] ? SVG_PARTS[name]() : m));
    },
  };
}

export default defineConfig({
  plugins: [inlineProceduralSvg()],
  server: { host: true, port: 5173 },
  // /dev-only (reference image) is never imported by production code, and /public holds nothing.
  publicDir: false,
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 800, // three.js chunk is lazy-loaded behind the curtain by design
  },
});
