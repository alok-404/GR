// GREVIX M4: pieces shared by the branch, the flowers and the falling petals.
//   PETAL_GLSL  petal outline as a signed distance in petal space (notched sakura petal)
//   SWAY_GLSL / swayJS  the one wind-sway function (shader and CPU copies stay identical, so
//                petals released on a gust leave exactly where the swaying flower is)
//   petalGrid() curved grid the petal outline is cut from (margin around it for DoF blur)
import * as THREE from 'three';

// Petal space: y = 0 at the base, y = 1 at the tip (the notch), x across (half width ≈ 0.4).
// Signed distance (petal-length units, > 0 inside), approximate but smooth enough for AA and
// for the circle-of-confusion blur of the falling petals.
export const PETAL_GLSL = /* glsl */ `
float petalHalfWidth(float y){
  // narrow claw at the base, widest near 0.62, rounded shoulders toward the tip
  float a = clamp(y / 0.62, 0.0, 1.0);
  float lower = 0.405 * pow(sin(1.5708 * a), 0.85);
  float b = clamp((y - 0.62) / 0.4, 0.0, 1.0);
  return y < 0.62 ? lower : 0.405 * sqrt(max(0.0, 1.0 - b * b * b * 0.92));
}
float petalSdf(vec2 p, float notch){
  float hw = petalHalfWidth(p.y);
  float side = hw - abs(p.x);
  // the tip: a soft V notch in the middle of the rounded end
  float top = 1.0 - notch * (1.0 - smoothstep(0.0, 0.11, abs(p.x))) - p.y;
  float base = p.y + 0.01;
  return min(min(side, top), base);
}`;

// Wind sway (group-local world units). flex: 0 at the root (off-screen right) → 1 at the
// tips (twigs exceed 1); phase: per twig. uSway = (amplitude, gust amount, gust dir x, gust dir y).
export const SWAY_GLSL = /* glsl */ `
uniform float uTime;
uniform vec4 uSway;
vec3 sway(float flex, float phase){
  float f2 = flex * flex;
  float t = uTime * 6.2832;
  float a = sin(0.33 * t + phase) + 0.55 * sin(0.52 * t + phase * 1.7 + 1.3) + 0.25 * sin(0.91 * t + phase * 2.3 + 0.4);
  float b = sin(0.41 * t + phase * 1.3 + 2.0) + 0.4 * sin(0.77 * t + phase * 0.7);
  vec3 d = vec3(0.35 * a + 0.25 * b, 0.8 * a, 0.45 * b) * uSway.x;
  d.xy += uSway.zw * uSway.y;
  return d * f2;
}`;

/** CPU twin of SWAY_GLSL (writes into out; no allocation). */
export function swayJS(flex, phase, time, sw, out) {
  const f2 = flex * flex;
  const t = time * 6.2832;
  const a = Math.sin(0.33 * t + phase) + 0.55 * Math.sin(0.52 * t + phase * 1.7 + 1.3) + 0.25 * Math.sin(0.91 * t + phase * 2.3 + 0.4);
  const b = Math.sin(0.41 * t + phase * 1.3 + 2.0) + 0.4 * Math.sin(0.77 * t + phase * 0.7);
  out.x = ((0.35 * a + 0.25 * b) * sw.x + sw.z * sw.y) * f2;
  out.y = (0.8 * a * sw.x + sw.w * sw.y) * f2;
  out.z = 0.45 * b * sw.x * f2;
  return out;
}

/**
 * Curved grid in petal space covering the outline plus `margin` (petal-length units) on every
 * side: x ∈ [-0.42 - m, 0.42 + m], y ∈ [-m, 1 + m]. uv = petal-space (x, y). z: cupped across
 * (cup × x²) and curled along (curl × (y - 0.45)²), with a gentle ruffle near the tip.
 * Normals are analytic (from the height field). Centred so the petal's middle sits at the
 * origin when `centre` is set (falling petals spin about their middle).
 */
export function petalGrid({ nx = 6, ny = 9, margin = 0, cup = 0.18, curl = 0.12, ruffle = 0.02, centre = false } = {}) {
  const x0 = -0.42 - margin;
  const x1 = 0.42 + margin;
  const y0 = -margin;
  const y1 = 1 + margin;
  const pos = [];
  const nrm = [];
  const uv = [];
  const cy = centre ? 0.5 : 0;
  const h = (x, y) => cup * x * x + curl * (y - 0.45) * (y - 0.45) + ruffle * Math.sin(x * 23) * Math.max(0, y - 0.6);
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = x0 + ((x1 - x0) * i) / nx;
      const y = y0 + ((y1 - y0) * j) / ny;
      const z = h(x, y);
      pos.push(x, y - cy, z);
      const e = 1e-3;
      const dx = (h(x + e, y) - h(x - e, y)) / (2 * e);
      const dy = (h(x, y + e) - h(x, y - e)) / (2 * e);
      const l = Math.hypot(dx, dy, 1);
      nrm.push(-dx / l, -dy / l, 1 / l);
      uv.push(x, y);
    }
  }
  const idx = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const c = a + nx + 1;
      const d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
  }
  return { pos, nrm, uv, idx };
}

/**
 * Seeded PRNG (mulberry32): returns a function → [0, 1). The 32-bit state lives in a typed
 * array: as a closure variable, values above 2^31 would box a heap number on every call (it
 * runs in the petals' per-frame respawns).
 */
export function rand(seed) {
  const st = new Int32Array(1);
  st[0] = seed | 0 || 1;
  return () => {
    st[0] = (st[0] + 0x6d2b79f5) | 0;
    let t = st[0];
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const colorVec = (hex) => new THREE.Color(hex);
