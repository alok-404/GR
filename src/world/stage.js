import * as THREE from 'three';
import { CAMERA, QUALITY, CLIFF_PINES, KATANA, REF } from '../config.js';
import { createSky } from './sky.js';
import { createMountains } from './mountains.js';
import { createFog } from './fog.js';
import { createTreeMarks, createPines } from './trees.js';
import { createPagoda } from './pagoda.js';
import { createEnso } from './enso.js';
import { createPost } from './post.js';
import { createKatana } from '../katana/katana.js';
import { createRibbons } from '../katana/ribbons.js';
import { A0, TAN } from './space.js';

function pickQuality() {
  const q = new URLSearchParams(location.search).get('quality');
  if (q && QUALITY.levels[q]) return q;
  if (matchMedia('(max-width: 820px)').matches || (navigator.hardwareConcurrency || 8) <= 2) return 'low';
  if (matchMedia('(pointer: coarse)').matches) return 'medium';
  return QUALITY.default;
}

// The single fixed WebGL world. Later milestones attach more layers via world.add().
export function startWorld(canvas) {
  const quality = pickQuality();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const noAdapt = new URLSearchParams(location.search).has('noadapt'); // QA screenshots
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
  const camera = new THREE.PerspectiveCamera(CAMERA.fov, innerWidth / innerHeight, 1, 3000);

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

  const post = createPost(renderer, scene, camera, { msaa: quality === 'low' ? 0 : 4 });

  // ---- hero katana + ribbons (M3) --------------------------------------------
  // Both live in CAMERA SPACE, so the world rig (parallax, scroll dolly) never moves them on
  // screen: they stay pinned to the HTML slot .logo-katana. They render in the transparent
  // list after the whole world (renderOrder 1000/1001), so mountains and fog cannot cover them.
  scene.add(camera);
  const katana = createKatana({ quality, renderer });
  let cssPerRef = innerWidth / REF.w; // CSS px per reference px, measured from the slot on layout
  const ribbons = createRibbons({ quality, cssPerRefPx: () => cssPerRef });
  camera.add(katana.group, ribbons.group);

  const header = document.getElementById('site-header');
  const slot = document.querySelector('.logo-katana');
  const slotRefW = KATANA.refRect.x1 - KATANA.refRect.x0;
  let kPxToWorld = 0.01; // camera units per CSS px at the katana depth
  let ribbonsReset = true; // re-lay + pre-warm the cloth on the next frame
  // Reads the slot rect: only on start, resize, font load and header class changes.
  function layoutKatana() {
    const r = slot ? slot.getBoundingClientRect() : null;
    const on = !!r && r.width > 0 && r.height > 0;
    katana.group.visible = ribbons.group.visible = on;
    if (!on) return;
    katana.layout(r, camera);
    kPxToWorld = (2 * KATANA.depth * Math.tan((camera.fov * Math.PI) / 360)) / innerHeight;
    cssPerRef = r.width / slotRefW;
  }
  if (header) {
    new MutationObserver(layoutKatana).observe(header, { attributes: true, attributeFilter: ['class'] });
    // a future compact-header transition moves the logo: re-fit once it settles
    header.addEventListener('transitionend', (e) => slot && e.target.contains(slot) && layoutKatana());
  }
  document.fonts?.ready.then(layoutKatana);

  // one reusable frame object for katana.update / ribbons.update (no per-frame allocations)
  const kFrame = { t: 0, dt: 0, pointer: { x: 0, y: 0, inside: false }, scrollVel: 0, reduced, camera };
  const kPtr = kFrame.pointer;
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
      mouse.tx = (e.clientX / innerWidth) * 2 - 1;
      mouse.ty = (e.clientY / innerHeight) * 2 - 1;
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
    scrollK = scrollPos / Math.max(1, innerHeight);
  };
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // ---- sizing / dynamic quality --------------------------------------------
  let resScale = 1;
  let lastW = 0;
  let lastH = 0;
  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, QUALITY.maxDPR) * resScale;
    renderer.setPixelRatio(dpr);
    renderer.setSize(innerWidth, innerHeight, false);
    post.setSize(innerWidth, innerHeight);
    const a = innerWidth / innerHeight;
    camera.aspect = a;
    // between 1.15:1 and 16:9 keep the full design width visible (more sky/fog
    // is revealed vertically instead of cropping the cliff and pagoda)
    camera.fov = a < A0 && a >= 1.15 ? Math.min(34, (2 * Math.atan((TAN * A0) / a) * 180) / Math.PI) : CAMERA.fov;
    camera.updateProjectionMatrix();
    layoutKatana();
    // a new viewport re-lays the ribbons (coalesced to one reset per frame); a resolution
    // step from adaptQuality keeps the running cloth
    if (innerWidth !== lastW || innerHeight !== lastH) ribbonsReset = true;
    lastW = innerWidth;
    lastH = innerHeight;
  }
  resize();
  addEventListener('resize', resize);

  let slowTime = 0;
  let step = 0;
  function adaptQuality(dt) {
    if (dt > QUALITY.frameBudgetMs / 1000) slowTime += dt;
    else slowTime = Math.max(0, slowTime - dt * 0.5);
    if (slowTime > QUALITY.downgradeAfterMs / 1000 && step < QUALITY.resolutionSteps.length - 1) {
      step++;
      slowTime = 0;
      resScale = QUALITY.resolutionSteps[step];
      fog.setOctaves(step >= 2 ? 2 : 3);
      resize();
    }
  }

  // ---- loop ----------------------------------------------------------------
  const updaters = [];
  const world = { renderer, scene, camera, quality, mountains, fog, enso, pagoda, katana, ribbons, kFrame, kAnchor, kAxis, add: (fn) => updaters.push(fn) };
  const timer = new THREE.Timer();
  timer.connect?.(document);
  let running = true;
  document.addEventListener('visibilitychange', () => {
    running = !document.hidden;
    renderer.setAnimationLoop(running ? frame : null);
  });

  const allTimed = [cliffPines.material, pagoda.pines.material, ...treeMarks.map((t) => t.material)];
  function frame(ts) {
    timer.update(ts);
    const rawDt = timer.getDelta(); // real frame time (scroll velocity)
    const dt = Math.min(rawDt, 0.05);
    const t = reduced ? 0 : timer.getElapsed();
    const k = 1 - Math.exp(-dt * 2.2);
    mouse.x += (mouse.tx - mouse.x) * k;
    mouse.y += (mouse.ty - mouse.y) * k;
    const s = Math.min(scrollK, 2);
    camera.position.set(mouse.x * 1.6, -mouse.y * 0.9 - s * 7, -s * 24);
    camera.rotation.set(mouse.y * 0.004, -mouse.x * 0.006, 0);
    mountains.setPale(Math.min(0.85, Math.max(0, (s - 0.15) * 0.8)));

    sky.update(t, camera.aspect);
    fog.update(t);
    enso.update(reduced ? 1e9 : t);
    for (const m of allTimed) if (m.uniforms.uTime) m.uniforms.uTime.value = t;
    for (const fn of updaters) fn(t, dt);

    // katana: levitation, parallax, glint; then the ribbons pinned to its knot
    kFrame.t = timer.getElapsed();
    kFrame.dt = dt;
    if (rawDt > 0) {
      // px/s over the real frame time, smoothed (scroll events are bursty)
      const v = (scrollPos - lastScrollPos) / rawDt;
      kFrame.scrollVel += (v - kFrame.scrollVel) * (1 - Math.exp(-Math.min(rawDt, 0.25) * 8));
    }
    lastScrollPos = scrollPos;
    if (ribbonsReset) {
      // re-lay the cloth while the katana still sits in its laid-out rest pose (layout() just
      // ran), so it always opens on the tuned pose whatever the levitation phase
      readKnot();
      ribbons.reset(kAnchor, kAxis, kPxToWorld);
      ribbonsReset = false;
    }
    katana.update(kFrame);
    readKnot();
    ribbons.update(kFrame, kAnchor, kAxis, kPxToWorld);

    post.render(dt, t);
    if (!reduced && !noAdapt) adaptQuality(dt);
  }
  renderer.setAnimationLoop(frame);
  if (import.meta.env.DEV) window.__world = world;
  return world;
}
