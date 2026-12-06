// GREVIX M4: the blossom layer (branch + flowers + falling petals) and its wind.
//   createBlossom({ quality, reduced, msaa, cssPerRef }) → { group, petals, update(frame), setLevel(step) }
// Wind: a continuous layered sway (SWAY_GLSL, 0.33–0.91 Hz, stronger toward the twig tips) and,
// every BLOSSOM.sway.every s, a gust that bends the branch toward the lower left and releases a
// burst of petals from the flowers (their swayed positions, computed with the same function on
// the CPU). Between gusts a petal is released now and then. Reduced motion: no sway, no gusts,
// the petals hold their opening scatter.
import * as THREE from 'three';
import { BLOSSOM } from '../config.js';
import { pxToWorld, designToWorld, A0, TAN } from '../world/space.js';
import { buildBranch } from './branch.js';
import { createFlowers } from './flowers.js';
import { createPetals } from './petals.js';
import { swayJS, rand } from './shared.js';

const B = BLOSSOM;

export function createBlossom({ quality = 'high', reduced = false, msaa = 4, cssPerRef = () => 1 } = {}) {
  const branch = buildBranch();
  const flowers = createFlowers(branch.spots, { msaa });
  const petals = createPetals({ quality, reduced, cssPerRef });
  const group = new THREE.Group();
  group.name = 'blossom';
  group.add(branch.mesh, flowers.mesh, petals.group);

  const S = B.sway;
  const sway = new THREE.Vector4(pxToWorld(S.px, B.D), 0, S.gustDir[0], S.gustDir[1]);
  const gl = Math.hypot(sway.z, sway.w) || 1;
  sway.z /= gl;
  sway.w /= gl;
  const gustAmp = pxToWorld(S.gustPx, B.D);
  const swayAmp = sway.x;
  branch.material.uniforms.uSway.value = sway; // shared Vector4: one write moves both
  flowers.material.uniforms.uSway.value = sway;

  // release points: open flowers only (preallocated; refreshed with their sway on release)
  const open = branch.spots.filter((s) => s.open > 0.5);
  const pts = open.map((s) => s.p.clone());
  const off = new THREE.Vector3();
  const rnd = rand(31);
  const dir = [S.gustDir[0], S.gustDir[1]];
  // hot scalars in a typed array (closure doubles box a heap number on every write)
  const T = new Float64Array(9); // [time, gust clock, next gust, next trickle, intro, slide, scale, x, y]
  const TIME = 0;
  const GUST = 1;
  const NEXT = 2;
  const TRICKLE = 3;
  const INTRO = 4;
  const SLIDE = 5;
  const SCALE = 6;
  const PX = 7;
  const PY = 8;
  T[SCALE] = 1;
  T[GUST] = -1;
  T[INTRO] = 1;
  T[NEXT] = S.every[0] + rnd() * (S.every[1] - S.every[0]);
  T[TRICKLE] = 1.5 + rnd() * 2;
  let released = false;

  function refreshPoints(n) {
    for (let k = 0; k < n; k++) {
      const j = Math.floor(rnd() * open.length);
      const s = open[j];
      swayJS(s.flex, s.phase, T[TIME], sway, off);
      pts[k].copy(s.p).add(off);
    }
  }

  /** frame: { t, dt, pointer, vw, vh, camera } (t: seconds since start; ignored when reduced) */
  function update(frame) {
    if (!reduced) {
      T[TIME] = frame.t;
      // gust envelope: quick rise, slow fall (sin^2 shaped over S.dur)
      if (T[GUST] < 0 && T[TIME] >= T[NEXT]) {
        T[GUST] = 0;
        released = false;
      }
      let env = 0;
      if (T[GUST] >= 0) {
        T[GUST] += frame.dt;
        const x = T[GUST] / S.dur;
        env = x < 0.3 ? Math.sin((x / 0.3) * Math.PI * 0.5) : Math.cos(((x - 0.3) / 0.7) * Math.PI * 0.5);
        env = Math.max(0, env) ** 2;
        if (!released && x > 0.18) {
          const n = S.release[0] + Math.floor(rnd() * (S.release[1] - S.release[0] + 1));
          refreshPoints(Math.min(n, pts.length));
          petals.release(pts, n, dir);
          released = true;
        }
        if (x >= 1) {
          T[GUST] = -1;
          T[NEXT] = T[TIME] + S.every[0] + rnd() * (S.every[1] - S.every[0]);
        }
      }
      sway.y = gustAmp * env;
      // sway-in: the branch arrives with a few swings that settle (intro 0 → 1)
      sway.x = swayAmp * (1 + 2.5 * (1 - T[INTRO]));
      if (T[TIME] >= T[TRICKLE]) {
        refreshPoints(1);
        petals.release(pts, 1, dir);
        T[TRICKLE] = T[TIME] + 1.2 + rnd() * 2.2;
      }
    }
    const t = reduced ? 0 : T[TIME];
    branch.material.uniforms.uTime.value = t;
    flowers.material.uniforms.uTime.value = t;
    petals.update(frame);
  }

  /**
   * Intro: k = branch arrival (0 off to the right → 1 in place), pet = petals' fade (0..1).
   */
  function setIntro(k, pet) {
    T[INTRO] = k;
    T[SLIDE] = (1 - k) * (1 - k) * B.introSlide;
    place();
    petals.material.uniforms.uFade.value = pet;
  }

  // Portrait / narrow views see only a central slice of the 16:9 design: the branch (and its
  // flowers) is scaled down about the design's top-right corner and pinned to the visible
  // top-right corner; the petals squeeze the design width into the visible width.
  const corner = designToWorld(1, B.mobile.anchorY, B.D);
  function place() {
    const sc = T[SCALE];
    const x = T[PX] + T[SLIDE];
    for (const m of [branch.mesh, flowers.mesh]) {
      m.scale.setScalar(sc);
      m.position.set(x + corner[0] * (1 - sc), T[PY] + corner[1] * (1 - sc), corner[2] * (1 - sc));
    }
  }
  function layout(camera) {
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    const halfVis = B.D * tan * camera.aspect; // visible half width at the branch depth
    const halfDes = B.D * TAN * A0; // the design's half width there
    const k = Math.min(1, halfVis / halfDes);
    petals.setSqueeze(k);
    if (k >= 0.999) {
      T[SCALE] = 1;
      T[PX] = 0;
      T[PY] = 0;
    } else {
      const sc = Math.min(1, Math.max(B.mobile.minScale, k * B.mobile.scale));
      T[SCALE] = sc;
      // after scaling about the corner, move the corner onto the visible top-right edge
      T[PX] = halfVis - corner[0];
      T[PY] = -B.D * tan * B.mobile.dropY;
    }
    place();
  }

  /** adaptQuality step (0, 1, 2): fewer petals on the last step */
  function setLevel(step) {
    petals.setActive(step >= 2 ? 0.6 : 1);
  }

  return {
    group,
    branch,
    flowers,
    petals,
    update,
    setLevel,
    setIntro,
    layout,
    stats: { flowers: flowers.count - flowers.buds, buds: flowers.buds, petals: petals.count, branchTris: branch.mesh.geometry.index.count / 3 },
  };
}
