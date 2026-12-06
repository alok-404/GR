// GREVIX M6: the intro. The cloud curtain is the loading screen; its ensō ring follows the
// REAL loading work, weighted:
//   stage chunk downloaded (three.js + the world code) · UI fonts · world built and first frame
//   on screen · every world shader compiled · hero (katana + ribbons) built, compiled and
//   pre-warmed · all 10 title masks baked · a few settled frames after all of that.
// The curtain stays at least INTRO.minMs and at most about INTRO.maxMs: if loading is still
// running then, the world steps down to the "medium" quality level and the reveal goes ahead
// (the rest keeps loading behind it). Then the reveal timeline (reveal.js, loaded with GSAP in
// its own chunk) parts the clouds and brings the scene in.
// Repeat visit in the same session: no loader, only a short mist fade once the world is up.
import { createCurtain } from './clouds.js';
import { INTRO } from '../config.js';

const W = { stage: 0.14, fonts: 0.05, world: 0.14, compile: 0.14, hero: 0.2, title: 0.26, frames: 0.07 };

export function createIntro() {
  const html = document.documentElement;
  // ?nointro (QA): no curtain, no reveal; the world starts in its final state
  if (!html.classList.contains('intro')) return { mode: 'none', stageLoaded() {}, attach() {} };
  const repeat = html.classList.contains('intro-repeat');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const curtain = createCurtain();
  const t0 = performance.now();
  const done = { stage: false, fonts: false };
  document.fonts?.ready.then(() => (done.fonts = true));
  let world = null;
  let settledAt = -1;
  let revealing = false;

  function progress() {
    let p = 0;
    if (done.stage) p += W.stage;
    if (done.fonts) p += W.fonts;
    if (!world) return p;
    const L = world.load;
    if (L.frames > 0) p += W.world;
    if (L.compiled) p += W.compile;
    if (L.hero) p += W.hero;
    p += W.title * Math.min(1, (world.title?.bakedCount ?? 0) / 10);
    if (settledAt >= 0) p += W.frames * Math.min(1, (L.frames - settledAt) / INTRO.settleFrames);
    return p;
  }
  function allLoaded() {
    const L = world.load;
    return done.fonts && L.frames > 0 && L.compiled && L.hero && world.title.bakedCount >= 10;
  }

  function tick() {
    if (revealing || !world) {
      if (!revealing) requestAnimationFrame(tick);
      return;
    }
    const t = performance.now() - t0;
    if (repeat) {
      // short path: the world is up and its shaders compiled → mist fade
      if (world.load.frames > 2 && world.load.compiled) return go('repeat');
      if (t > INTRO.maxMs) return go('repeat');
      requestAnimationFrame(tick);
      return;
    }
    if (settledAt < 0 && allLoaded()) settledAt = world.load.frames;
    const p = progress();
    curtain?.setProgress(p);
    const settled = settledAt >= 0 && world.load.frames - settledAt >= INTRO.settleFrames;
    if (settled && t >= INTRO.minMs && (curtain?.state.shown ?? 1) > 0.97) return go('full');
    if (t >= INTRO.maxMs) {
      // slow device: continue at medium quality, the remaining work finishes behind the reveal
      world.degrade?.();
      curtain?.setProgress(1);
      return go('full');
    }
    requestAnimationFrame(tick);
  }

  function go(kind) {
    revealing = true;
    import('./reveal.js').then((m) => m.reveal({ world, curtain, kind, reduced, t0 }));
  }

  return {
    repeat,
    /** the world module has loaded (three.js chunk downloaded and evaluated) */
    stageLoaded() {
      done.stage = true;
      curtain?.setProgress(progress());
    },
    /** startWorld() returned */
    attach(w) {
      world = w;
      requestAnimationFrame(tick);
    },
    get mode() {
      return repeat ? 'repeat' : 'full';
    },
  };
}
