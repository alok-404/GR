import * as THREE from 'three';
import { CAMERA, QUALITY, CLIFF_PINES, KATANA, REF, PAGODA } from '../config.js';
import { createSky } from './sky.js';
import { createMountains } from './mountains.js';
import { createFog } from './fog.js';
import { createTreeMarks, createPines } from './trees.js';
import { createPagoda } from './pagoda.js';
import { createEnso } from './enso.js';
import { createPost } from './post.js';
import { createKatana } from '../katana/katana.js';
import { createRibbons } from '../katana/ribbons.js';
import { createBlossom } from '../blossom/index.js';
import { createTitle } from '../title/title.js';
import { A0, TAN } from './space.js';

// intro: how far the camera starts pulled back / raised (world units), and the katana's drop (ref px)
const INTRO_PULL = 26;
const INTRO_RISE = 3;
const INTRO_DROP_PX = 70;

function pickQuality() {
  const q = new URLSearchParams(location.search).get('quality');
  if (q && QUALITY.levels[q]) return q;
  if (matchMedia('(max-width: 820px)').matches || (navigator.hardwareConcurrency || 8) <= 2) return 'low';
  if (matchMedia('(pointer: coarse)').matches) return 'medium';
  return QUALITY.default;
}

// The single fixed WebGL world. Later milestones attach more layers via world.add().
/**
 * @param canvas
 * @param o.intro 'full' (the cloud-curtain reveal drives world.intro from 0 to 1), 'repeat' or
 *                'none' (everything in its final state at once)
 */
export function startWorld(canvas, { intro: introMode = 'none' } = {}) {
  const quality = pickQuality();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const noAdapt = new URLSearchParams(location.search).has('noadapt'); // QA screenshots
  // Intro (M6): 0..1 values the reveal timeline (src/intro/reveal.js) tweens; 1 = final state.
  //   cam camera pull-back · mtn layers fade in far → near · enso draw cue · kat katana floats
  //   down · blos branch sways in · pet petals fade in · title language loop cue
  const held = introMode === 'full' ? 0 : 1;
  const intro = { cam: held, mtn: held, enso: held, kat: held, blos: held, pet: held, title: held };
  // loading status the curtain's progress reads
  const load = { compiled: false, hero: false, frames: 0 };
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false, // MSAA happens in the composer
    alpha: false,
    stencil: false,
    powerPreference: 'high-performance',
  });
  renderer.setClearColor(0xf3f5f8, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  // ONE viewport size for everything drawn in the canvas: renderer, composer, camera aspect,
  // katana layout and the ribbon pointer mapping. #world is 100vw wide (CSS), the same box the
  // UI's --u unit is measured in, so the 3D katana stays aligned with the HTML slot even when a
  // classic scrollbar is showing (innerWidth includes it, the ICB does not).
  let W = canvas.clientWidth || innerWidth;
  let H = canvas.clientHeight || innerHeight;
  const camera = new THREE.PerspectiveCamera(CAMERA.fov, W / H, 1, 3000);

  // ---- world content -------------------------------------------------------
  const sky = createSky();
  scene.add(sky.mesh);

  const enso = createEnso();
  scene.add(enso.mesh);

  const mountains = createMountains(quality);
  scene.add(mountains.group);

  const treeMarks = [];
  mountains.layers.forEach((l, i) => {
    const tm = createTreeMarks(l, 2000 + i * 17);
    if (tm) {
      scene.add(tm.mesh);
      treeMarks.push(tm);
    }
  });

  const cliffPines = createPines(CLIFF_PINES, 70, 300, { fogY: [0.86, 1.02], dark: '#15203A', lit: '#4F6385' });
  scene.add(cliffPines.group);

  const pagoda = createPagoda();
  scene.add(pagoda.group);

  const fog = createFog(quality);
  scene.add(fog.group);

  const msaa = quality === 'low' ? 0 : 4;
  const post = createPost(renderer, scene, camera, { msaa });

  // ---- hero katana + ribbons (M3) --------------------------------------------
  // Both live in CAMERA SPACE, so the world rig (parallax, scroll dolly) never moves them on
  // screen: they stay pinned to the HTML slot .logo-katana. They render in the transparent
  // list after the whole world (renderOrder 1000/1001), so mountains and fog cannot cover them.
  // They are built AFTER the first world frame (idle callback), their shaders compiled with
  // compileAsync, the cloth pre-warmed in slices, and only then faded in (see buildHero).
  // ---- cherry blossom + falling petals (M4) ------------------------------------
  // World space (design space at BLOSSOM.D): real parallax. The petals' near bucket draws
  // after the katana (renderOrder 1100) and is depth-tested against it.
  let cssPerRef = W / REF.w; // CSS px per reference px, measured from the katana slot on layout
  const blossom = createBlossom({ quality, reduced, msaa, cssPerRef: () => cssPerRef });
  scene.add(blossom.group);

  // ---- title "GREVIX" in 15 languages (M5) -----------------------------------------
  // A plane at TITLE.D in the painter's order; its masks bake in idle slices after the first
  // frame (the intro curtain will cover this in M6).
  const title = createTitle({ reduced });
  scene.add(title.mesh);
  // reused frame object for blossom.update (no per-frame allocation)
  const bFrame = { t: 0, dt: 0, pointer: null, vw: W, vh: H, camera };

  scene.add(camera);
  const updaters = []; // later milestones attach per-frame layers via world.add()
  let katana = null;
  let ribbons = null;
  const header = document.getElementById('site-header');
  const slot = document.querySelector('.logo-katana');
  const slotRefW = KATANA.refRect.x1 - KATANA.refRect.x0;
  let kPxToWorld = 0.01; // camera units per CSS px at the katana depth
  let ribbonsRelayout = false; // carry the running cloth to the new layout on the next frame
  let slotOn = false;
  // Reads the slot rect: only on start, resize, font load and header class changes.
  function layoutKatana() {
    const r = slot ? slot.getBoundingClientRect() : null;
    slotOn = !!r && r.width > 0 && r.height > 0;
    if (!katana) return;
    katana.group.visible = ribbons.group.visible = slotOn;
    if (!slotOn) return;
    katana.layout(r, heroCam, W, H);
    kPxToWorld = (2 * KATANA.depth * Math.tan((camera.fov * Math.PI) / 360)) / H;
    cssPerRef = r.width / slotRefW;
    ribbonsRelayout = true;
  }
  if (header) {
    new MutationObserver(layoutKatana).observe(header, { attributes: true, attributeFilter: ['class'] });
    // a future compact-header transition moves the logo: re-fit once it settles
    header.addEventListener('transitionend', (e) => slot && e.target.contains(slot) && layoutKatana());
  }
  document.fonts?.ready.then(layoutKatana);

  // one reusable frame object for katana.update / ribbons.update (no per-frame allocations)
  const kFrame = { t: 0, dt: 0, pointer: { x: 0, y: 0, inside: false }, scrollVel: 0, reduced, camera, vw: W, vh: H };
  const kPtr = kFrame.pointer;
  bFrame.pointer = kPtr;
  const kAnchor = new THREE.Vector3();
  const kAxis = new THREE.Vector3();
  // ribbon inputs from the katana's current pose: the knot, and the blade's direction there as
  // seen on screen (the cloth simulates in the view plane: perspective-projected tangent, z = 0)
  function readKnot() {
    katana.getRibbonAnchor(kAnchor);
    katana.getBladeAxis(kAxis);
    const iz = kAxis.z / -kAnchor.z;
    kAxis.set(kAxis.x + kAnchor.x * iz, kAxis.y + kAnchor.y * iz, 0).normalize();
  }

  // Hero lifecycle: 'idle' → 'building' (createKatana/createRibbons + compileAsync) →
  // 'warming' (cloth pre-warm in slices, invisible) → 'reveal' (fade-in) → 'shown'.
  let hero = 'idle';
  let revealT = 0;
  const REVEAL_S = 0.4;
  const PREWARM_SLICE = 24; // sub-steps per frame (≈ 3 ms at the high level)
  const world = { renderer, scene, camera, post, quality, mountains, fog, enso, pagoda, blossom, title, intro, load, katana: null, ribbons: null, kFrame, kAnchor, kAxis, add: (fn) => updaters.push(fn), heroReady: null };
  const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 500 }) : setTimeout(fn, 50));
  let heroResolve;
  world.heroReady = new Promise((res) => (heroResolve = res));
  // The hero renders in its own transparent canvas above the HTML header (z 11), so the compact
  // frosted header bar can cover the scrolling content and the katana still shows on top of it.
  // Its camera mirrors the world camera's projection; the hero lives in camera space anyway.
  let heroRenderer = null;
  let heroScene = null;
  const heroCam = new THREE.PerspectiveCamera(camera.fov, camera.aspect, camera.near, camera.far);
  const heroCanvas = document.getElementById('hero-gl');
  function syncHeroCam() {
    heroCam.fov = camera.fov;
    heroCam.aspect = camera.aspect;
    heroCam.updateProjectionMatrix();
  }
  function buildHero() {
    hero = 'building';
    if (heroCanvas) {
      heroRenderer = new THREE.WebGLRenderer({ canvas: heroCanvas, alpha: true, antialias: quality !== 'low', premultipliedAlpha: true, stencil: false, powerPreference: 'high-performance' });
      heroRenderer.setClearColor(0x000000, 0);
      heroRenderer.outputColorSpace = THREE.SRGBColorSpace;
      heroScene = new THREE.Scene();
      heroScene.add(heroCam);
      sizeBuffers();
    }
    katana = createKatana({ quality, renderer: heroRenderer || renderer, reveal: 0 });
    ribbons = createRibbons({ quality, cssPerRefPx: () => cssPerRef });
    // a lower tier or an adaptQuality step taken before the build already chose a level
    applyRibbonLevel();
    (heroScene ? heroCam : camera).add(katana.group, ribbons.group);
    world.katana = katana;
    world.ribbons = ribbons;
    layoutKatana();
    readKnot();
    if (reduced) {
      // reduced motion: the settled opening pose at once, no fade
      ribbons.reset(kAnchor, kAxis, kPxToWorld);
      katana.setReveal(1);
      ribbons.setOpacity(1);
      hero = 'shown';
      ribbonsRelayout = false;
      load.hero = true;
      heroResolve();
      return;
    }
    ribbons.reset(kAnchor, kAxis, kPxToWorld, { prewarm: false });
    ribbonsRelayout = false;
    // compile every program while still invisible (visible but transparent, so the
    // renderer's traversal includes them), then start the sliced pre-warm
    katana.setReveal(0.002);
    ribbons.setOpacity(0.002);
    const done = () => {
      if (hero !== 'building') return;
      katana.setReveal(0);
      ribbons.setOpacity(0);
      hero = 'warming';
    };
    (heroRenderer ? heroRenderer.compileAsync(heroScene, heroCam) : post.compileAsync(scene, camera)).then(done, done);
  }

  // ---- camera rig: mouse parallax + scroll dolly ---------------------------
  const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch') {
        kPtr.inside = false; // no hover on touch
        return;
      }
      kPtr.x = e.clientX;
      kPtr.y = e.clientY;
      kPtr.inside = true;
      if (reduced) return;
      mouse.tx = (e.clientX / W) * 2 - 1;
      mouse.ty = (e.clientY / H) * 2 - 1;
    },
    { passive: true },
  );
  const pointerGone = () => (kPtr.inside = false);
  document.addEventListener('pointerleave', pointerGone);
  addEventListener('pointerout', (e) => !e.relatedTarget && pointerGone(), { passive: true });
  addEventListener('blur', pointerGone);
  let scrollK = 0;
  let scrollPos = scrollY;
  let lastScrollPos = scrollPos;
  const onScroll = () => {
    scrollPos = scrollY;
    scrollK = scrollPos / Math.max(1, H);
  };
  addEventListener('scroll', onScroll, { passive: true });

  // ---- sizing / dynamic quality --------------------------------------------
  let resScale = 1;
  // drawing-buffer size only (adaptQuality resolution steps keep the layout and the cloth)
  function sizeBuffers() {
    const dpr = Math.min(devicePixelRatio || 1, QUALITY.maxDPR) * resScale;
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    post.setSize(W, H);
    if (heroRenderer) {
      heroRenderer.setPixelRatio(dpr);
      heroRenderer.setSize(W, H, false);
    }
  }
  // Viewport change. The cloth simulates in reference px, so a new scale needs no re-sim:
  // the running ribbons are carried rigidly to the new knot (ribbons.relayout on the next
  // frame), with no pre-warm and no snap back to the opening pose. That covers height-only
  // changes (mobile URL bar), drag-resizes and width changes alike.
  function resize() {
    W = canvas.clientWidth || innerWidth;
    H = canvas.clientHeight || innerHeight;
    kFrame.vw = bFrame.vw = W;
    kFrame.vh = bFrame.vh = H;
    sizeBuffers();
    const a = W / H;
    camera.aspect = a;
    // between 1.15:1 and 16:9 keep the full design width visible (more sky/fog
    // is revealed vertically instead of cropping the cliff and pagoda)
    camera.fov = a < A0 && a >= 1.15 ? Math.min(34, (2 * Math.atan((TAN * A0) / a) * 180) / Math.PI) : CAMERA.fov;
    camera.updateProjectionMatrix();
    syncHeroCam();
    title.layout(camera);
    blossom.layout(camera);
    onScroll();
    layoutKatana();
  }
  resize();
  addEventListener('resize', resize);

  // ribbon simulation level per adaptQuality step (never raises a lower tier's level)
  const RIBBON_STEPS = [null, { segments: 18, iterations: 6 }, { segments: 12, iterations: 4, hz: 60 }];
  let step = 0;
  function applyRibbonLevel() {
    const L = RIBBON_STEPS[step];
    if (!ribbons || !L) return;
    ribbons.setLevel({ ...L, segments: Math.min(L.segments, ribbons.segments) });
  }
  let slowTime = 0;
  function adaptQuality(dt) {
    if (dt > QUALITY.frameBudgetMs / 1000) slowTime += dt;
    else slowTime = Math.max(0, slowTime - dt * 0.5);
    if (slowTime > QUALITY.downgradeAfterMs / 1000 && step < QUALITY.resolutionSteps.length - 1) {
      slowTime = 0;
      stepDown();
    }
  }
  function stepDown() {
    step++;
    resScale = QUALITY.resolutionSteps[step];
    fog.setOctaves(step >= 2 ? 2 : 3);
    applyRibbonLevel();
    blossom.setLevel(step);
    sizeBuffers();
  }
  /** the curtain's slow-load fallback: at least the "medium" step */
  world.degrade = () => {
    if (step < 1) stepDown();
  };

  // ---- loop ----------------------------------------------------------------
  const timer = new THREE.Timer();
  timer.connect?.(document);
  let running = true;
  document.addEventListener('visibilitychange', () => {
    running = !document.hidden;
    renderer.setAnimationLoop(running ? frame : null);
  });

  function updateHero(dt, rawDt) {
    if (hero === 'idle' || hero === 'building') return;
    kFrame.t = timer.getElapsed();
    kFrame.dt = dt;
    if (rawDt > 0) {
      // px/s over the real frame time, smoothed (scroll events are bursty)
      const v = (scrollPos - lastScrollPos) / rawDt;
      kFrame.scrollVel += (v - kFrame.scrollVel) * (1 - Math.exp(-Math.min(rawDt, 0.25) * 8));
    }
    lastScrollPos = scrollPos;
    katana.group.position.y = introLive ? (1 - intro.kat) * (1 - intro.kat) * INTRO_DROP_PX * cssPerRef * kPxToWorld : 0;
    katana.update(kFrame);
    readKnot();
    if (ribbonsRelayout) {
      ribbons.relayout(kAnchor, kAxis, kPxToWorld);
      ribbonsRelayout = false;
    }
    if (hero === 'warming') {
      // the cloth settles in bounded slices while the knot holds still (invisible)
      if (ribbons.settle(PREWARM_SLICE) > 0) return;
      hero = 'reveal';
      revealT = 0;
    }
    ribbons.update(kFrame, kAnchor, kAxis, kPxToWorld);
    if (hero === 'reveal') {
      revealT += dt;
      const x = Math.min(1, revealT / REVEAL_S);
      const e = x * x * (3 - 2 * x);
      katana.setReveal(e);
      ribbons.setOpacity(e);
      if (x >= 1) {
        hero = 'shown';
        load.hero = true;
        heroResolve();
      }
    }
  }

  const allTimed = [cliffPines.material, pagoda.pines.material, ...treeMarks.map((t) => t.material)];
  // far layers first: rank 0 (D 800) … 1 (D 70) on a log scale
  const lnFar = Math.log(800);
  const lnNear = Math.log(70);
  const rankOf = (D) => Math.min(1, Math.max(0, (lnFar - Math.log(D)) / (lnFar - lnNear)));
  const layerRank = new Float32Array(mountains.layers.map((l) => rankOf(l.layer.D)));
  const pagodaRank = rankOf(PAGODA.D);
  const sstep = (a, b, x) => {
    const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  const layerIn = (rank, m) => sstep(rank * 0.55, rank * 0.55 + 0.45, m);
  let introLive = introMode === 'full';
  let titleHeld = introMode === 'full';
  if (titleHeld) title.setHold(true);
  function applyIntro() {
    const m = intro.mtn;
    for (let i = 0; i < layerRank.length; i++) mountains.layers[i].material.uniforms.uReveal.value = layerIn(layerRank[i], m);
    cliffPines.material.uniforms.uReveal.value = layerIn(1, m);
    pagoda.material.uniforms.uReveal.value = pagoda.pines.material.uniforms.uReveal.value = layerIn(pagodaRank, m);
    blossom.setIntro(intro.blos, intro.pet);
    if (titleHeld && intro.title >= 0.5) {
      title.setHold(false);
      titleHeld = false;
    }
    // done: everything at its final value once, then stop touching it
    if (m >= 1 && intro.cam >= 1 && intro.kat >= 1 && intro.blos >= 1 && intro.pet >= 1 && !titleHeld && intro.enso >= 1) introLive = false;
  }
  if (introLive) applyIntro();
  let frames = 0;
  // Reading the content (hero scrolled out of view): the pale, misty background only needs
  // about half the frame rate; skipped frames fold their time into the next one.
  let heroOff = false;
  let skip = 0;
  const heroEl = document.querySelector('.hero');
  if (heroEl && 'IntersectionObserver' in window) new IntersectionObserver((e) => (heroOff = !e[0].isIntersecting)).observe(heroEl);
  function frame(ts) {
    if (heroOff && (++skip & 1)) return;
    timer.update(ts);
    const rawDt = timer.getDelta(); // real frame time (scroll velocity)
    const dt = Math.min(rawDt, 0.05);
    const t = reduced ? 0 : timer.getElapsed();
    const k = 1 - Math.exp(-dt * 2.2);
    mouse.x += (mouse.tx - mouse.x) * k;
    mouse.y += (mouse.ty - mouse.y) * k;
    const s = Math.min(scrollK, 2);
    camera.position.set(mouse.x * 1.6, -mouse.y * 0.9 - s * 7, -s * 24);
    if (introLive) {
      // the reveal dollies forward through the mist from a pulled-back camera
      const c = 1 - intro.cam;
      camera.position.z += INTRO_PULL * c;
      camera.position.y += INTRO_RISE * c;
      applyIntro();
    }
    camera.rotation.set(mouse.y * 0.004, -mouse.x * 0.006, 0);
    // scrolling into the content: the whole world pales into misty paper together (pines and
    // the pagoda too, or they would float in the mist), and the title fades away
    const pale = Math.min(0.85, Math.max(0, (s - 0.15) * 0.8));
    mountains.setPale(pale);
    cliffPines.material.uniforms.uPale.value = pale;
    pagoda.material.uniforms.uPale.value = pale;
    pagoda.pines.material.uniforms.uPale.value = pale;
    title.material.uniforms.uAlpha.value = 1 - sstep(0.06, 0.38, s);
    title.mesh.visible = title.started && title.material.uniforms.uAlpha.value > 0.002;

    sky.update(t, camera.aspect);
    fog.update(t);
    enso.update(t, reduced, intro.enso < 0.5);
    for (const m of allTimed) if (m.uniforms.uTime) m.uniforms.uTime.value = t;
    for (const fn of updaters) fn(t, dt);

    // title roll-out loop (real dt even with reduced motion: it still crossfades languages)
    title.update(t, Math.min(rawDt, 0.1));

    // blossom sway, gusts and falling petals
    bFrame.t = t;
    bFrame.dt = reduced ? 0 : dt;
    blossom.update(bFrame);

    // katana: levitation, parallax, glint; then the ribbons pinned to its knot
    updateHero(dt, rawDt);

    post.render(dt, t);
    if (heroRenderer && hero !== 'building' && hero !== 'idle') heroRenderer.render(heroScene, heroCam);
    load.frames = frames + 1;
    // the hero is built once the first world frame is on screen
    if (++frames === 1) {
      idle(buildHero);
      title.startBaking();
    }
    if (!reduced && !noAdapt && hero !== 'building') adaptQuality(dt);
  }
  renderer.setAnimationLoop(frame);
  // compile the world's programs now (behind the curtain), against the composer's target
  post.compileAsync(scene, camera).then(
    () => (load.compiled = true),
    () => (load.compiled = true),
  );
  if (import.meta.env.DEV) window.__world = world;
  return world;
}
