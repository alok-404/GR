import * as THREE from 'three';
import { CAMERA, QUALITY } from '../config.js';
import { createSky } from './sky.js';

// The single fixed WebGL world. Milestones add layers to `world.scene` via world.add().
export function startWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.setClearColor(0xf3f5f8, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAMERA.fov, innerWidth / innerHeight, 0.5, 4000);
  camera.position.set(0, 0, 100);

  const sky = createSky();
  scene.add(sky.mesh);

  const updaters = [];
  const world = { renderer, scene, camera, add: (fn) => updaters.push(fn) };

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, QUALITY.maxDPR);
    renderer.setPixelRatio(dpr);
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }
  resize();
  addEventListener('resize', resize);

  const clock = new THREE.Timer();
  clock.connect?.(document);
  let running = true;
  document.addEventListener('visibilitychange', () => {
    running = !document.hidden;
    if (running) {
      clock.reset?.();
      renderer.setAnimationLoop(frame);
    } else renderer.setAnimationLoop(null);
  });

  function frame(ts) {
    clock.update(ts);
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.getElapsed();
    sky.update(t, camera.aspect);
    for (const fn of updaters) fn(t, dt);
    renderer.render(scene, camera);
  }
  renderer.setAnimationLoop(frame);
  if (import.meta.env.DEV) window.__world = world;
  return world;
}
