import './styles/main.css';
import { initNav } from './ui/nav.js';

// HTML/CSS UI is already painted; wire small behaviours synchronously (tiny).
initNav();

// Dev-only tooling. `import.meta.env.DEV` is statically false in production, so
// Rollup drops this branch and the overlay module + reference image never ship.
if (import.meta.env.DEV) {
  import('./dev/onion.js').then((m) => m.initOnion());
}

// WebGL world: lazy-load Three.js after first paint so the UI paints instantly.
const boot = () => import('./world/stage.js').then((m) => m.startWorld(document.getElementById('world')));
if (document.readyState === 'complete') requestAnimationFrame(boot);
else addEventListener('load', () => requestAnimationFrame(boot), { once: true });
