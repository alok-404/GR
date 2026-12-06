import * as THREE from 'three';
import { CAMERA, QUALITY, CLIFF_PINES } from '../config.js';
import { createSky } from './sky.js';
import { createMountains } from './mountains.js';
import { createFog } from './fog.js';
import { createTreeMarks, createPines } from './trees.js';
import { createPagoda } from './pagoda.js';
import { createEnso } from './enso.js';
import { createPost } from './post.js';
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

  // ---- camera rig: mouse parallax + scroll dolly ---------------------------
  const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  if (!reduced) {
    addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerType === 'touch') return;
        mouse.tx = (e.clientX / innerWidth) * 2 - 1;
        mouse.ty = (e.clientY / innerHeight) * 2 - 1;
      },
      { passive: true },
    );
  }
  let scrollK = 0;
  const onScroll = () => (scrollK = scrollY / Math.max(1, innerHeight));
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // ---- sizing / dynamic quality --------------------------------------------
  let resScale = 1;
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
  const world = { renderer, scene, camera, quality, mountains, fog, enso, pagoda, add: (fn) => updaters.push(fn) };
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
    const dt = Math.min(timer.getDelta(), 0.05);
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
    post.render(dt, t);
    if (!reduced && !noAdapt) adaptQuality(dt);
  }
  renderer.setAnimationLoop(frame);
  if (import.meta.env.DEV) window.__world = world;
  return world;
}
