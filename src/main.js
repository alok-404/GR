import './styles/main.css';
import { initNav } from './ui/nav.js';
import { createIntro } from './intro/intro.js';
import { initCursor } from './ui/cursor.js';

// HTML/CSS UI is already painted; wire small behaviours synchronously (tiny).
initNav();

// Dev-only tooling. `import.meta.env.DEV` is statically false in production, so
// Rollup drops this branch and the overlay module + reference image never ship.
if (import.meta.env.DEV) {
  import('./dev/onion.js').then((m) => m.initOnion());
}

// Custom ink cursor (fine pointers only) and, lazily, the site layer: section reveals, Lenis,
// cloud-wipe jumps (it shares the GSAP chunk with the intro's reveal).
initCursor();
import('./ui/site.js').then((m) => m.initSite());

// The cloud curtain (loading screen) starts at once: CSS clouds are already on screen, the
// tiny WebGL cloud shader takes over, and the loader follows the real loading progress.
const intro = createIntro();

// WebGL world: lazy-load Three.js after first paint so the UI paints instantly.
const boot = () =>
  import('./world/stage.js').then((m) => {
    intro.stageLoaded();
    intro.attach(m.startWorld(document.getElementById('world'), { intro: intro.mode }));
  });
if (document.readyState === 'complete') requestAnimationFrame(boot);
else addEventListener('load', () => requestAnimationFrame(boot), { once: true });
