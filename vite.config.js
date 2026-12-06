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

// Build: preload the two critical UI fonts (Jost 500 for the nav, Cinzel 500 for the wordmark),
// whose hashed file names only exist in the bundle.
function preloadCriticalFonts() {
  const CRITICAL = [/jost-latin-500-normal-[\w-]+\.woff2$/, /cinzel-latin-500-normal-[\w-]+\.woff2$/];
  return {
    name: 'grevix-preload-fonts',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const files = Object.keys(ctx.bundle || {}).filter((f) => CRITICAL.some((re) => re.test(f)));
        const tags = files.map((f) => `    <link rel="preload" href="/${f}" as="font" type="font/woff2" crossorigin>`).join('\n');
        return tags ? html.replace('</head>', `${tags}\n  </head>`) : html;
      },
    },
  };
}

export default defineConfig({
  plugins: [inlineProceduralSvg(), preloadCriticalFonts()],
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
