// GREVIX M3: silk ribbons tied at the katana's habaki.
//
// Each ribbon is a real cloth STRIP: 2 rails × (N+1) Verlet particles held by
// structural (along both rails), across-width, diagonal shear and skip-one bending
// distance constraints (+ a soft torsion term), relaxed at a fixed rate (120 Hz) with an
// accumulator, then long-range attachments and Provot strain limiting so nothing can
// overstretch. The knot cinches the cloth (narrow root fanning out) and clamps the
// direction it leaves in. Forces: light gravity, a slow breeze with gusts, analytic
// curl-noise turbulence advected downstream, a flutter pressure wave along the strip
// normal, pointer push and scroll gusts. Air acts through drag on the RELATIVE velocity
// (isotropic + normal-only), so motion is bounded and graceful. Twisting is never
// animated: it emerges because the two rails feel different (fine-scale) air.
//
// API (camera space; integration does camera.add(ribbons.group)):
//   createRibbons({ quality, segments, count, cssPerRefPx }) → handle:
//   reset(anchor, axis, pxToWorld, opts?)  re-lay the ribbons at the knot (opening pose).
//       Default: pre-warm RIBBONS.prewarm s synchronously (240 sub-steps at 120 Hz).
//       opts.prewarm === false: lay out only and leave the pre-warm PENDING; it is then run in
//       bounded slices by settle(steps) and/or update() (RIBBONS.prewarmSlice sub-steps per call).
//   settle(steps?) → remaining   advance a pending pre-warm by at most `steps` sub-steps (all if
//       omitted) at the current knot; returns the sub-steps still pending (0 = settled).
//   relayout(anchor, axis, pxToWorld)  layout change (resize, header move): the running cloth
//       follows the new knot rigidly (translation + axis rotation) at the new scale, no re-sim.
//   update(frame, anchor, axis, pxToWorld)   frame = { dt, pointer:{x,y,inside}, scrollVel, reduced, vw?, vh? }
//       (vw/vh: CSS size of the canvas box, for the pointer mapping; default innerWidth/innerHeight)
//       (the sim keeps its own clock, so frame.t is not needed; dt is clamped)
//   setLevel({ segments, iterations, hz })  change the simulation level at runtime: strips and
//       buffers are rebuilt once, the current cloth is resampled along its rails (no pop).
//   setOpacity(v)  fade all ribbons 0..1 (startup reveal); 0 skips the draws
//   segments / level / pending (getters), dispose()
//
// Units: the simulation runs in REFERENCE PIXELS on camera-space axes (x right, y up,
// z toward the viewer), so every tunable below reads in the units the reference was
// measured in. Positions become camera-space units (× world units per ref px) only
// when the mesh is written, so the ribbons resize with the layout for free.
//
// Allocation: nothing in update()/settle()/relayout() allocates. Hot scalars live in typed
// arrays, and the per-frame path avoids builtins that box doubles in V8's mid tier (Maglev):
// Number.isFinite / Math.sign are replaced by arithmetic (x - x === 0 is false for NaN/±∞).
import * as THREE from 'three';
import { QUALITY, REF, RIBBONS } from '../config.js';

// Tunables live in config.js (RIBBONS): lengths in ref px, speeds in ref px/s,
// accelerations in ref px/s². Re-exported for the dev lab (which tunes it in place).
export const RIBBON_DEFAULTS = RIBBONS;

// ---------------------------------------------------------------------------
// Analytic curl noise: velocity = curl of a vector potential made of a few plane
// waves, so it is smooth, divergence free and cheap. Each mode is pre-folded into
//   v = cos(ph)·U + sin(ph)·V,   ph = k·p + Ω·t
// (angle-sum form of the three phase-shifted cosines; Ω includes the downstream advection),
// so a mode costs one cos + one sin per sample point.
const MODE = 10; // floats per mode: kx ky kz Ux Uy Uz Vx Vy Vz Ω
const N_BW = 6; // the first 6 modes (big billow + travelling waves) are sampled once per row

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// kind: 'big' (xy plane), 'wave' (mostly along the wind), 'fine' (any 3D direction).
// big/wave use a mostly-z potential (≈ 2D stream function → swirls in the view plane);
// fine eddies are fully 3D so the two rails feel different air and the strip twists.
function buildModes(turb, windRad, advect) {
  const groups = [
    ['big', 3],
    ['wave', 3],
    ['fine', 3],
  ];
  const r = mulberry(9127);
  const out = new Float64Array(9 * MODE);
  const WX = Math.cos(windRad);
  const WY = Math.sin(windRad);
  let m = 0;
  for (const [kind, n] of groups) {
    const g = turb[kind];
    for (let i = 0; i < n; i++, m++) {
      let dx, dy, dz;
      if (kind === 'wave') {
        const a = windRad + (r() - 0.5) * 0.9;
        dx = Math.cos(a);
        dy = Math.sin(a);
        dz = (r() - 0.5) * 0.5;
      } else if (kind === 'big') {
        const a = r() * Math.PI * 2;
        dx = Math.cos(a);
        dy = Math.sin(a);
        dz = (r() - 0.5) * 0.4;
      } else {
        const a = r() * Math.PI * 2;
        const c = r() * 2 - 1;
        const s = Math.sqrt(1 - c * c);
        dx = s * Math.cos(a);
        dy = s * Math.sin(a);
        dz = c;
      }
      const dl = Math.hypot(dx, dy, dz);
      const len = g.len * (0.8 + r() * 0.45);
      const k = (Math.PI * 2) / len;
      const kx = (dx / dl) * k;
      const ky = (dy / dl) * k;
      const kz = (dz / dl) * k;
      const omega = g.evolve * (0.7 + r() * 0.6) * (r() < 0.5 ? -1 : 1);
      const A = g.speed / k / Math.sqrt(n); // potential amplitude → |curl| ≈ speed
      const flat = kind === 'fine' ? 1 : 0.25;
      const amp = [A * flat, A * flat, A];
      const phi = [r() * 6.2832, r() * 6.2832, r() * 6.2832];
      // psi_c = amp_c sin(ph + phi_c) → curl = k × c, c_c = amp_c cos(ph + phi_c)
      //       = cos(ph)·(k × α) − sin(ph)·(k × β),  α_c = amp_c cos phi_c, β_c = amp_c sin phi_c
      const al = amp.map((A_, c) => A_ * Math.cos(phi[c]));
      const be = amp.map((A_, c) => A_ * Math.sin(phi[c]));
      const o = m * MODE;
      out[o] = kx;
      out[o + 1] = ky;
      out[o + 2] = kz;
      out[o + 3] = ky * al[2] - kz * al[1];
      out[o + 4] = kz * al[0] - kx * al[2];
      out[o + 5] = kx * al[1] - ky * al[0];
      out[o + 6] = -(ky * be[2] - kz * be[1]);
      out[o + 7] = -(kz * be[0] - kx * be[2]);
      out[o + 8] = -(kx * be[1] - ky * be[0]);
      // frozen into the air and carried downstream: k·(p − W·advect·t) + ω t
      out[o + 9] = omega - (kx * WX + ky * WY) * advect;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Shaders
const VERT = /* glsl */ `
attribute vec3 aTangent;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vT;
varying vec3 vView;
void main(){
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vView = -mv.xyz;
  vN = normalMatrix * normal;
  vT = normalMatrix * aTangent;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform vec3 uC0, uC1, uC2, uC3, uSheen, uL;
uniform vec4 uStops;
uniform float uFadeStart, uTailAlpha, uFray, uSplit, uStrands, uSeed, uSolid, uOpacity, uLenPx;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vT;
varying vec3 vView;
float h11(float n){ return fract(sin(n * 127.1 + uSeed * 31.7) * 43758.5453); }
vec3 ramp(float g){
  vec3 c = mix(uC0, uC1, smoothstep(uStops.x, uStops.y, g));
  c = mix(c, uC2, smoothstep(uStops.y, uStops.z, g));
  return mix(c, uC3, smoothstep(uStops.z, uStops.w, g));
}
void main(){
  float u = vUv.x, v = vUv.y;
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 Tp = vT - N * dot(vT, N); // thread direction in the surface (guard: knot lump poles)
  float tl = length(Tp);
  vec3 T = tl > 1e-5 ? Tp / tl : normalize(cross(N, abs(N.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0)));
  vec3 B = cross(N, T);
  vec3 V = normalize(vView);

  // fine satin weave (warp floats + weft ticks), only where the screen can resolve
  // it: it fades out above Nyquist so it never shimmers on a 4 px wide ribbon
  vec2 wq = vec2(u * 14.0, v * uLenPx / 0.9);
  vec2 fw = fwidth(wq);
  float res = 1.0 - smoothstep(0.25, 0.5, max(fw.x, fw.y));
  float warp = sin(6.2832 * wq.x);
  float weft = sin(6.2832 * wq.y + 3.1416 * step(0.5, fract(wq.x * 0.5)));
  N = normalize(N + (B * warp * 0.22 + T * weft * 0.1) * res * (1.0 - uSolid));

  vec3 base = ramp(v);
  float ndl = dot(N, uL);
  vec3 col = base * (0.8 + 0.28 * clamp(ndl * 0.5 + 0.5, 0.0, 1.0));
  // thin silk: light passing through from behind lifts the shadowed face
  float trans = clamp(-ndl, 0.0, 1.0);
  col = mix(col, mix(base, uC2, 0.55), trans * 0.42);
  // anisotropic sheen along the threads (Kajiya-Kay), broken into soft satin streaks
  vec3 H = normalize(uL + V);
  float th = dot(T, H);
  float aniso = pow(max(0.0, 1.0 - th * th), 18.0);
  float streak = 0.6 + 0.4 * sin(6.2832 * (u * 1.7 + v * 2.3) + uSeed);
  col += uSheen * aniso * 0.2 * streak;
  // fresnel: grazing faces (twists, edges) pick up the pale sky
  float fr = pow(1.0 - abs(dot(N, V)), 3.0);
  col = mix(col, uSheen, fr * 0.45);

  float a = uOpacity;
  if (uSolid < 0.5) {
    // ~half-pixel soft edges across the width
    float e = min(u, 1.0 - u);
    a *= clamp(e / max(fwidth(u), 1e-4) + 0.35, 0.0, 1.0);
    // tail turns translucent
    a *= 1.0 - (1.0 - uTailAlpha) * smoothstep(uFadeStart, 1.0, v);
    // frayed end: the tail splits into uStrands strands that end at slightly different
    // lengths (uFray = spread of the cut), with gaps opening over the last uSplit
    float k = uStrands;
    float sid = floor(u * k);
    float cut = 1.0 - uFray * (0.15 + 0.85 * h11(sid));
    a *= 1.0 - smoothstep(cut - 0.035, cut, v);
    float open = smoothstep(1.0 - uSplit, 1.0, v);
    float fu = fract(u * k);
    a *= mix(1.0, smoothstep(0.0, 0.12, min(fu, 1.0 - fu)), open);
  }
  if (a < 0.01) discard;
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`;

// colour stops: [dark→mid start, mid, light, tail] (fraction of length); a 3-stop array
// [mid, light, tail-start] keeps its old meaning (tail colour reached at the very end).
// Strictly increasing so every smoothstep has edge0 < edge1.
function stopsOf(spec) {
  const s = spec.stops.length >= 4 ? spec.stops.slice(0, 4) : [...spec.stops, 1];
  for (let i = 1; i < 4; i++) s[i] = Math.max(s[i], s[i - 1] + 1e-3);
  return new THREE.Vector4(...s);
}

function makeMaterial(D, spec, solid) {
  const C = D.colors;
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uC0: { value: new THREE.Color(C.dark) },
      uC1: { value: new THREE.Color(C.mid) },
      uC2: { value: new THREE.Color(C.light) },
      uC3: { value: new THREE.Color(C.tail) },
      uSheen: { value: new THREE.Color(C.sheen) },
      uL: { value: new THREE.Vector3(...D.light).normalize() },
      uStops: { value: stopsOf(spec) },
      uFadeStart: { value: Math.min(spec.fadeStart, 0.999) },
      uTailAlpha: { value: spec.tailAlpha },
      uFray: { value: spec.fray },
      uSplit: { value: Math.max(0.01, spec.split ?? spec.fray * 1.8) },
      uStrands: { value: spec.strands ?? 4 },
      uSeed: { value: spec.seed },
      uSolid: { value: solid ? 1 : 0 },
      uOpacity: { value: 1 },
      uLenPx: { value: spec.length },
    },
    side: THREE.DoubleSide,
    transparent: true, // must live in the transparent list (after the world, see stage.js)
    depthTest: true,
    depthWrite: true, // opaque body occludes itself correctly through twists
  });
}

// ---------------------------------------------------------------------------
// One cloth strip. Particle i = row * 2 + rail.
// passExp re-times the per-pass stiffness when the level (iterations × hz) differs from the
// tuned one: k' = 1 − (1 − k)^passExp keeps the relaxation per second about the same.
function makeStrip(D, spec, N, index, passExp = 1) {
  const n = N + 1;
  const P = n * 2;
  const seg = spec.length / N;
  const W = spec.width;
  const retime = (k) => (k >= 1 ? 1 : 1 - Math.pow(1 - k, passExp));
  // the knot cinches the cloth: narrow at the root, fanning out to full width; the last
  // flareLen of the strip flares again into the frayed tail fan (× flare)
  const wr = new Float64Array(n);
  const tailF = new Float64Array(n); // 0 → 1 over the tail's flare zone (smoothstep)
  const flare = spec.flare ?? 1;
  const flareLen = Math.max(1e-3, spec.flareLen ?? 0.2);
  for (let r = 0; r < n; r++) {
    const x = Math.min(1, (r * seg) / spec.taperLen);
    const f = Math.min(1, Math.max(0, (r / N - (1 - flareLen)) / flareLen));
    tailF[r] = f * f * (3 - 2 * f);
    wr[r] = W * (spec.taper + (1 - spec.taper) * x * x * (3 - 2 * x)) * (1 + (flare - 1) * tailF[r]);
  }
  // view-facing bias per row (writeMesh): RIBBONS.faceBias, ramping to faceBiasTail over the
  // flare zone so the frayed tail fan stays nearly face-on. A typed array: no per-frame boxing.
  const fb0 = D.faceBias ?? 0;
  const fbT = Math.max(fb0, D.faceBiasTail ?? fb0);
  const faceB = new Float64Array(n);
  for (let r = 0; r < n; r++) faceB[r] = fb0 + (fbT - fb0) * tailF[r];
  const pos = new Float64Array(P * 3);
  const prev = new Float64Array(P * 3);
  const w = new Float32Array(P).fill(1);
  w[0] = w[1] = 0; // root row is pinned to the knot
  const rowN = new Float64Array(n * 3); // strip normal per row (aerodynamics)
  const reach = new Float64Array(n); // cloth length from the root along a rail
  const railRest = new Float64Array(n); // rest length of the rail link row r → r+1

  // constraints, ordered root → tail so each Gauss-Seidel sweep propagates outward
  const A = [];
  const B = [];
  const rest = [];
  const kk = [];
  const S = D.stiffness;
  const res = (N / D.refSegments) ** 2; // stiffness rescale for this resolution
  const add = (a, b, r, k) => {
    A.push(a);
    B.push(b);
    rest.push(r);
    kk.push(retime(k));
  };
  for (let r = 0; r < n; r++) {
    const i0 = r * 2;
    add(i0, i0 + 1, wr[r], S.across);
    if (r < N) {
      // trapezoid between rows r and r+1
      const rail = Math.hypot(seg, (wr[r + 1] - wr[r]) / 2);
      const diag = Math.hypot(seg, (wr[r + 1] + wr[r]) / 2);
      reach[r + 1] = reach[r] + rail;
      railRest[r] = rail;
      add(i0, i0 + 2, rail, S.stretch);
      add(i0 + 1, i0 + 3, rail, S.stretch);
      add(i0, i0 + 3, diag, S.shear);
      add(i0 + 1, i0 + 2, diag, S.shear);
    }
    if (r < N - 1) {
      const bend = Math.hypot(seg * 2, (wr[r + 2] - wr[r]) / 2);
      add(i0, i0 + 4, bend, Math.min(1, S.bend * res));
      add(i0 + 1, i0 + 5, bend, Math.min(1, S.bend * res));
    }
  }
  const tl = (spec.tiltDeg * Math.PI) / 180;
  const ex = (spec.exitDeg * Math.PI) / 180;
  return {
    index,
    spec,
    N,
    n,
    P,
    seg,
    W,
    wr,
    faceB,
    reach,
    railRest,
    pos,
    prev,
    w,
    rowN,
    cA: Int32Array.from(A),
    cB: Int32Array.from(B),
    cRest: Float64Array.from(rest),
    cK: Float32Array.from(kk),
    kTwist: retime(Math.min(1, S.twist * res)),
    kExit: retime(S.exit),
    // flutter on a coarse strip: keep the wave resolvable (≥ 4.4 segments) and push a bit
    // harder, since fewer, longer segments ripple less for the same pressure
    fAmp: D.flutter.amp * (spec.flutter ?? 1) * Math.max(1, D.refSegments / N) ** 0.6,
    fK: (Math.PI * 2) / Math.max(D.flutter.len, 4.4 * seg),
    exitLen: spec.length / D.refSegments, // cloth length clamped by the knot
    tiltC: Math.cos(tl),
    tiltS: Math.sin(tl),
    exitC: Math.cos(ex),
    exitS: Math.sin(ex),
    // knot frame of this strip (px, camera axes), refreshed every sub-step
    root: new Float64Array(3),
    wdir: new Float64Array(3),
    exit: new Float64Array(3),
  };
}

// copy the current cloth of `src` into `dst` (any N): rows are resampled at the same
// fraction of the strip (both rails, positions and previous positions, so velocity is kept)
function resampleStrip(src, dst) {
  for (let j = 0; j < dst.n; j++) {
    const u = (j / dst.N) * src.N;
    const i0 = Math.min(src.N - 1, Math.floor(u));
    const f = u - i0;
    for (let k = 0; k < 2; k++) {
      const a = (i0 * 2 + k) * 3;
      const b = a + 6;
      const d = (j * 2 + k) * 3;
      for (let c = 0; c < 3; c++) {
        dst.pos[d + c] = src.pos[a + c] + (src.pos[b + c] - src.pos[a + c]) * f;
        dst.prev[d + c] = src.prev[a + c] + (src.prev[b + c] - src.prev[a + c]) * f;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Ribbon mesh: (N+1) × 3 vertices (both rails + the interpolated centre line).
function makeRibbonGeometry(N) {
  const n = N + 1;
  const g = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(new Float32Array(n * 9), 3).setUsage(THREE.DynamicDrawUsage);
  const normal = new THREE.BufferAttribute(new Float32Array(n * 9), 3).setUsage(THREE.DynamicDrawUsage);
  const tangent = new THREE.BufferAttribute(new Float32Array(n * 9), 3).setUsage(THREE.DynamicDrawUsage);
  const uv = new Float32Array(n * 6);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < 3; c++) {
      uv[(r * 3 + c) * 2] = c * 0.5;
      uv[(r * 3 + c) * 2 + 1] = r / N;
    }
  }
  const idx = [];
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < 2; c++) {
      const a = r * 3 + c;
      const b = a + 1;
      const d = a + 3;
      const e = a + 4;
      idx.push(a, d, b, b, d, e);
    }
  }
  g.setAttribute('position', position);
  g.setAttribute('normal', normal);
  g.setAttribute('aTangent', tangent);
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function makeRibbonMesh(D, spec, N, order) {
  const mesh = new THREE.Mesh(makeRibbonGeometry(N), makeMaterial(D, spec, false));
  mesh.frustumCulled = false; // vertices move every frame; bounds would be stale
  mesh.renderOrder = order;
  mesh.name = 'ribbon';
  return mesh;
}

// Wraps of cord around the habaki: an elliptical tube in the plane normal to the axis.
// Built in px around +X (the axis); placed/rotated/scaled per frame.
function makeKnot(D) {
  const K = D.knot;
  const group = new THREE.Group();
  group.name = 'ribbon-knot';
  class Ellipse extends THREE.Curve {
    constructor(x) {
      super();
      this.x = x;
    }
    getPoint(t, out = new THREE.Vector3()) {
      const a = t * Math.PI * 2;
      return out.set(this.x + Math.sin(a * 2) * 0.25, Math.cos(a) * K.ry, Math.sin(a) * K.rz);
    }
  }
  const mat = makeMaterial(D, D.ribbons[0], true);
  for (let i = 0; i < K.wraps; i++) {
    const x = (i - (K.wraps - 1) / 2) * K.gap;
    const geo = new THREE.TubeGeometry(new Ellipse(x), 48, K.tube, 6, true);
    // dark end of the ramp everywhere
    const uv = geo.attributes.uv;
    for (let j = 0; j < uv.count; j++) uv.setY(j, 0.02);
    const tan = new Float32Array(uv.count * 3);
    for (let j = 0; j < uv.count; j++) tan[j * 3] = 1;
    geo.setAttribute('aTangent', new THREE.BufferAttribute(tan, 3));
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = D.renderOrder;
    group.add(m);
  }
  // the knot lump the ribbons leave from (front, just below the axis)
  const lump = new THREE.SphereGeometry(1, 12, 8);
  lump.scale(2.1, 1.7, 1.4);
  lump.translate(0.8, -K.ry * 0.62, K.rz * 0.75);
  const luv = lump.attributes.uv;
  for (let j = 0; j < luv.count; j++) luv.setY(j, 0.02);
  const lt = new Float32Array(luv.count * 3);
  for (let j = 0; j < luv.count; j++) lt[j * 3] = 1;
  lump.setAttribute('aTangent', new THREE.BufferAttribute(lt, 3));
  const lm = new THREE.Mesh(lump, mat);
  lm.renderOrder = D.renderOrder;
  group.add(lm);
  return { group, material: mat };
}

// finite-number test that never boxes (Number.isFinite is a builtin call in V8's Maglev tier)
const isNum = (v) => typeof v === 'number' && v - v === 0;

// ---------------------------------------------------------------------------
export function createRibbons({ quality = 'high', segments, count, cssPerRefPx, defaults = RIBBON_DEFAULTS } = {}) {
  const D = defaults;
  const lvl = QUALITY.levels[quality] || QUALITY.levels.high;
  let N = Math.max(4, Math.round(segments ?? lvl.ribbonSegments));
  let iters = Math.max(1, Math.round(D.iterations));
  let simHz = D.hz;
  let H = 1 / simHz;
  const nR = Math.min(3, Math.max(1, count ?? D.count));
  const windRad = (D.wind.dirDeg * Math.PI) / 180;
  const WX = Math.cos(windRad);
  const WY = Math.sin(windRad);
  const modes = buildModes(D.turb, windRad, D.turb.advect);
  const nModes = modes.length / MODE;
  const passExp = () => (D.iterations * D.hz) / (iters * simHz);

  const group = new THREE.Group();
  group.name = 'ribbons';
  const strips = [];
  const meshes = [];
  for (let i = 0; i < nR; i++) {
    const spec = D.ribbons[i];
    strips.push(makeStrip(D, spec, N, i));
    // ribbons tied further back render first (only their translucent tails blend)
    const order = D.renderOrder + (spec.root[2] < 0 ? 0 : 0.01 * (i + 1));
    const mesh = makeRibbonMesh(D, spec, N, order);
    // a ribbon tied behind the blade is an under-layer: it still depth-tests (the katana hides
    // it) but writes no depth, so the front ribbon always paints over it even where the 3D
    // turbulence carries it nearer the camera (in the reference the dark ribbon stays on top)
    if (spec.root[2] < 0) mesh.material.depthWrite = false;
    meshes.push(mesh);
    group.add(mesh);
  }
  const knot = D.knot.enabled ? makeKnot(D) : null;
  if (knot) {
    knot.group.matrixAutoUpdate = false; // placeKnot() writes the matrix directly
    group.add(knot.group);
  }

  // ---- state (all preallocated) -------------------------------------------
  // Hot scalars live in typed arrays: doubles written to object fields / closure variables
  // or passed into non-inlined calls get boxed by V8 (a heap allocation per write/call).
  let ready = false;
  let pending = 0; // pre-warm sub-steps still to run (sliced pre-warm)
  const ST = new Float64Array(8);
  const T_SIM = 0; // sim clock (s)
  const T_ACC = 1; // fixed-step accumulator (s)
  const T_S = 2; // camera units per ref px
  const T_CPR = 3; // CSS px per ref px
  const T_KEEP = 4; // velocity kept per sub-step (damping at the current rate)
  const T_GUST = 5; // breeze multiplier this sub-step
  const T_AMP = 6; // turbulence multiplier this sub-step
  ST[T_SIM] = D.phase;
  ST[T_S] = 1;
  ST[T_KEEP] = 1 - D.damping;
  const TAU = new Float64Array(nModes); // Ω·t per mode this sub-step
  // inputs → air (pointer, scroll): [gust, lift, pOn, px, py, pvx, pvy, pR, pLastX, pLastY, pHad]
  const CX = new Float64Array(11);
  const C_GUST = 0;
  const C_LIFT = 1;
  const C_PON = 2;
  const C_PX = 3;
  const C_PY = 4;
  const C_PVX = 5;
  const C_PVY = 6;
  const C_PR = 7;
  const C_PLX = 8;
  const C_PLY = 9;
  const C_PHAD = 10;
  CX[C_PR] = 150;
  const anc = new Float64Array(3); // anchor (px) this frame
  const ancPrev = new Float64Array(3); // anchor (px) last frame
  const ancSub = new Float64Array(3); // interpolated per sub-step
  const ax = new Float64Array(2); // katana axis (unit, view plane)
  const axPrev = new Float64Array(2);
  let nanResets = 0;

  function clearPointer() {
    CX[C_PON] = 0;
    CX[C_PHAD] = 0;
    CX[C_PVX] = 0;
    CX[C_PVY] = 0;
    CX[C_PLX] = 0;
    CX[C_PLY] = 0;
  }

  // per sub-step air state shared by all strips and particles: gusts and mode phases
  function beginStep() {
    const t = ST[T_SIM];
    const g = Math.max(0, Math.sin((t * Math.PI * 2) / D.wind.gustPeriod + 0.6 * Math.sin(t * 0.37)));
    ST[T_GUST] = 1 + D.wind.gust * g * g * g + CX[C_GUST] * 0.8;
    ST[T_AMP] = 1 + 0.5 * g + CX[C_GUST];
    for (let m = 0; m < nModes; m++) TAU[m] = modes[m * MODE + 9] * t;
  }

  // knot frame of strip s for anchor `a` (px) and the current axis
  function knotFrame(s, a) {
    const sp = s.spec;
    const ux = -ax[1];
    const uy = ax[0]; // "up" = axis rotated +90° in the view plane
    const o = sp.root;
    s.root[0] = a[0] + ax[0] * o[0] + ux * o[1];
    s.root[1] = a[1] + ax[1] * o[0] + uy * o[1];
    s.root[2] = a[2] + o[2];
    s.wdir[0] = ux * s.tiltC;
    s.wdir[1] = uy * s.tiltC;
    s.wdir[2] = s.tiltS;
    s.exit[0] = ax[0] * s.exitC + ux * s.exitS;
    s.exit[1] = ax[1] * s.exitC + uy * s.exitS;
    s.exit[2] = 0;
  }

  function pinRoot(s) {
    const h = s.wr[0] * 0.5;
    for (let k = 0; k < 2; k++) {
      const sg = k === 0 ? -1 : 1;
      const o = k * 3;
      s.pos[o] = s.prev[o] = s.root[0] + s.wdir[0] * h * sg;
      s.pos[o + 1] = s.prev[o + 1] = s.root[1] + s.wdir[1] * h * sg;
      s.pos[o + 2] = s.prev[o + 2] = s.root[2] + s.wdir[2] * h * sg;
    }
  }

  // strip normal per row (for normal-only aerodynamic drag)
  function rowNormals(s) {
    const { pos, rowN, n } = s;
    for (let r = 0; r < n; r++) {
      const ra = Math.min(r + 1, n - 1) * 6;
      const rb = Math.max(r - 1, 0) * 6;
      const tx = pos[ra] + pos[ra + 3] - pos[rb] - pos[rb + 3];
      const ty = pos[ra + 1] + pos[ra + 4] - pos[rb + 1] - pos[rb + 4];
      const tz = pos[ra + 2] + pos[ra + 5] - pos[rb + 2] - pos[rb + 5];
      const o = r * 6;
      const wx = pos[o + 3] - pos[o];
      const wy = pos[o + 4] - pos[o + 1];
      const wz = pos[o + 5] - pos[o + 2];
      let nx = ty * wz - tz * wy;
      let ny = tz * wx - tx * wz;
      let nz = tx * wy - ty * wx;
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (l > 1e-9) {
        nx /= l;
        ny /= l;
        nz /= l;
      } else {
        nx = 0;
        ny = 0;
        nz = 1;
      }
      rowN[r * 3] = nx;
      rowN[r * 3 + 1] = ny;
      rowN[r * 3 + 2] = nz;
    }
  }

  function stepStrip(s) {
    const h = H;
    const t = ST[T_SIM];
    const sp = s.spec;
    const { pos, prev, rowN, n } = s;
    const h2 = h * h;
    const keep = ST[T_KEEP];
    const kI = D.drag.iso;
    const kN = D.drag.normal;
    const maxD = D.maxSpeed * h;
    const zRest = s.root[2];
    const grav = sp.gravity;
    const plane = D.plane;
    const F = D.flutter;
    const fk = s.fK;
    const fw = Math.PI * 2 * F.hz * t + sp.seed * 2.1;
    const fTail = F.tail;
    const fKnot = F.knot;
    const amp = ST[T_AMP];
    const spd = D.wind.speed * sp.wind * ST[T_GUST];
    const baseX = WX * spd;
    const baseY = WY * spd + CX[C_LIFT];
    // pointer (air pushed away from it, plus a share of its velocity)
    const pOn = CX[C_PON] > 0.5;
    const pX = CX[C_PX];
    const pY = CX[C_PY];
    const R2 = CX[C_PR] * CX[C_PR];
    const PP = D.pointer;
    const pFx = CX[C_PVX] * PP.follow;
    const pFy = CX[C_PVY] * PP.follow;
    rowNormals(s);
    for (let r = 1; r < n; r++) {
      const o0 = r * 6;
      // big billow + travelling waves: sampled once per row (both rails share them)
      const cx = (pos[o0] + pos[o0 + 3]) * 0.5;
      const cy = (pos[o0 + 1] + pos[o0 + 4]) * 0.5;
      const cz = (pos[o0 + 2] + pos[o0 + 5]) * 0.5;
      let bx = 0;
      let by = 0;
      let bz = 0;
      for (let m = 0; m < N_BW; m++) {
        const o = m * MODE;
        const ph = modes[o] * cx + modes[o + 1] * cy + modes[o + 2] * cz + TAU[m];
        const c = Math.cos(ph);
        const sn = Math.sin(ph);
        bx += c * modes[o + 3] + sn * modes[o + 6];
        by += c * modes[o + 4] + sn * modes[o + 7];
        bz += c * modes[o + 5] + sn * modes[o + 8];
      }
      // pressure wave travelling down the cloth (strongest near the taut knot)
      const sr = r / s.N;
      const sk = fKnot > 0 ? Math.min(1, (r * s.seg) / fKnot) : 1;
      const q = s.fAmp * Math.sin(fk * r * s.seg - fw) * (fTail + (1 - fTail) * (1 - sr)) * sk * (2 - sk);
      const nx = rowN[r * 3];
      const ny = rowN[r * 3 + 1];
      const nz = rowN[r * 3 + 2];
      for (let k = 0; k < 2; k++) {
        const o = o0 + k * 3;
        const x = pos[o];
        const y = pos[o + 1];
        const z = pos[o + 2];
        // fine eddies at each rail (the difference between the rails twists the strip)
        let tx = bx;
        let ty = by;
        let tz = bz;
        for (let m = N_BW; m < nModes; m++) {
          const mo = m * MODE;
          const ph = modes[mo] * x + modes[mo + 1] * y + modes[mo + 2] * z + TAU[m];
          const c = Math.cos(ph);
          const sn = Math.sin(ph);
          tx += c * modes[mo + 3] + sn * modes[mo + 6];
          ty += c * modes[mo + 4] + sn * modes[mo + 7];
          tz += c * modes[mo + 5] + sn * modes[mo + 8];
        }
        let airX = baseX + tx * amp;
        let airY = baseY + ty * amp;
        let airZ = tz * amp;
        if (pOn) {
          const dx = x - pX;
          const dy = y - pY;
          const d2 = dx * dx + dy * dy;
          if (d2 < R2) {
            const f = (1 - d2 / R2) * (1 - d2 / R2);
            const d = Math.sqrt(d2) + 1e-3;
            airX += (dx / d) * PP.push * f + pFx * f;
            airY += (dy / d) * PP.push * f + pFy * f;
            airZ += PP.push * 0.35 * f; // billow toward the viewer
          }
        }
        const rx = airX - (x - prev[o]) / h;
        const ry = airY - (y - prev[o + 1]) / h;
        const rz = airZ - (z - prev[o + 2]) / h;
        const dn = (rx * nx + ry * ny + rz * nz) * kN + q;
        const accx = kI * rx + dn * nx;
        const accy = kI * ry + dn * ny - grav;
        const accz = kI * rz + dn * nz - plane * (z - zRest);
        let dx = (x - prev[o]) * keep + accx * h2;
        let dy = (y - prev[o + 1]) * keep + accy * h2;
        let dz = (z - prev[o + 2]) * keep + accz * h2;
        const dl = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const fm = Math.min(1, maxD / Math.max(dl, 1e-9)); // speed clamp (branch-free)
        dx *= fm;
        dy *= fm;
        dz *= fm;
        prev[o] = x;
        prev[o + 1] = y;
        prev[o + 2] = z;
        pos[o] = x + dx;
        pos[o + 1] = y + dy;
        pos[o + 2] = z + dz;
      }
    }
    pinRoot(s);
    relax(s);
  }

  function relax(s) {
    const { pos, w, cA, cB, cRest, cK, P } = s;
    const C = cA.length;
    const kE = s.kExit;
    const kT = s.kTwist;
    for (let it = 0; it < iters; it++) {
      // the knot clamps the first exitLen of cloth to leave in the exit direction (a row
      // further out than that is clamped only in proportion, so N doesn't change the shape)
      for (let r = 1; r < s.N && (r - 1) * s.seg < s.exitLen; r++) {
        const d = r * s.seg;
        const kr = kE * Math.min(1, s.exitLen / d);
        for (let k = 0; k < 2; k++) {
          const o = (r * 2 + k) * 3;
          const ro = k * 3;
          pos[o] += (pos[ro] + s.exit[0] * d - pos[o]) * kr;
          pos[o + 1] += (pos[ro + 1] + s.exit[1] * d - pos[o + 1]) * kr;
          pos[o + 2] += (pos[ro + 2] + s.exit[2] * d - pos[o + 2]) * kr;
        }
      }
      for (let c = 0; c < C; c++) {
        const ia = cA[c];
        const ib = cB[c];
        const wa = w[ia];
        const wb = w[ib];
        const ws = wa + wb;
        if (ws === 0) continue;
        const a = ia * 3;
        const b = ib * 3;
        const dx = pos[b] - pos[a];
        const dy = pos[b + 1] - pos[a + 1];
        const dz = pos[b + 2] - pos[a + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < 1e-9) continue;
        const f = (cK[c] * (d - cRest[c])) / (d * ws);
        pos[a] += wa * f * dx;
        pos[a + 1] += wa * f * dy;
        pos[a + 2] += wa * f * dz;
        pos[b] -= wb * f * dx;
        pos[b + 1] -= wb * f * dy;
        pos[b + 2] -= wb * f * dz;
      }
      // torsion: silk resists twisting. Each row's width direction relaxes toward the
      // previous row's (tangent component removed, so bending is free); rails move
      // symmetrically about the centre line, so no net force is added.
      if (kT > 0) {
        for (let r = 1; r < s.n; r++) {
          const o = r * 6;
          const q = o - 6;
          const cx = (pos[o] + pos[o + 3]) * 0.5;
          const cy = (pos[o + 1] + pos[o + 4]) * 0.5;
          const cz = (pos[o + 2] + pos[o + 5]) * 0.5;
          let tx = cx - (pos[q] + pos[q + 3]) * 0.5;
          let ty = cy - (pos[q + 1] + pos[q + 4]) * 0.5;
          let tz = cz - (pos[q + 2] + pos[q + 5]) * 0.5;
          let l = Math.sqrt(tx * tx + ty * ty + tz * tz);
          if (l < 1e-9) continue;
          tx /= l;
          ty /= l;
          tz /= l;
          let wx = pos[q + 3] - pos[q];
          let wy = pos[q + 4] - pos[q + 1];
          let wz = pos[q + 5] - pos[q + 2];
          const dt = wx * tx + wy * ty + wz * tz;
          wx -= dt * tx;
          wy -= dt * ty;
          wz -= dt * tz;
          l = Math.sqrt(wx * wx + wy * wy + wz * wz);
          if (l < 1e-9) continue;
          const h = (s.wr[r] * 0.5) / l;
          const k = r === 1 ? 0 : kT; // row 1 belongs to the knot clamp
          pos[o] += (cx - wx * h - pos[o]) * k;
          pos[o + 1] += (cy - wy * h - pos[o + 1]) * k;
          pos[o + 2] += (cz - wz * h - pos[o + 2]) * k;
          pos[o + 3] += (cx + wx * h - pos[o + 3]) * k;
          pos[o + 4] += (cy + wy * h - pos[o + 4]) * k;
          pos[o + 5] += (cz + wz * h - pos[o + 5]) * k;
        }
      }
    }
    // long-range attachments: no particle may drift further from its root than the
    // cloth length between them (kills residual stretch from a chain of constraints)
    for (let i = 2; i < P; i++) {
      const o = i * 3;
      const ro = (i & 1) * 3;
      const lim = s.reach[i >> 1];
      const dx = pos[o] - pos[ro];
      const dy = pos[o + 1] - pos[ro + 1];
      const dz = pos[o + 2] - pos[ro + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const f = Math.min(1, lim / Math.max(d, 1e-9)); // 1 unless over-reaching
      pos[o] = pos[ro] + dx * f;
      pos[o + 1] = pos[ro + 1] + dy * f;
      pos[o + 2] = pos[ro + 2] + dz * f;
    }
    limitStrain(s);
  }

  // Provot strain limiting, root → tail: violent inputs (pointer whips, layout jumps)
  // can never overstretch or crush the cloth; only the outer particle moves.
  function limitStrain(s) {
    const { pos, railRest, wr } = s;
    const lim = D.strainLimit;
    if (!(lim > 0)) return;
    // branch-free on purpose: rarely-taken branches would deopt the JIT the first time
    // they fire (and box doubles until it re-optimizes)
    for (let r = 0; r < s.N; r++) {
      const lo = railRest[r] * (1 - lim);
      const hi = railRest[r] * (1 + lim);
      for (let k = 0; k < 2; k++) {
        const a = (r * 2 + k) * 3;
        const b = a + 6;
        const dx = pos[b] - pos[a];
        const dy = pos[b + 1] - pos[a + 1];
        const dz = pos[b + 2] - pos[a + 2];
        const d = Math.max(1e-9, Math.sqrt(dx * dx + dy * dy + dz * dz));
        const f = Math.min(hi, Math.max(lo, d)) / d; // 1 inside the band
        pos[b] = pos[a] + dx * f;
        pos[b + 1] = pos[a + 1] + dy * f;
        pos[b + 2] = pos[a + 2] + dz * f;
      }
      // width of the next row, symmetric about its centre
      const a = (r + 1) * 6;
      const dx = pos[a + 3] - pos[a];
      const dy = pos[a + 4] - pos[a + 1];
      const dz = pos[a + 5] - pos[a + 2];
      const d = Math.max(1e-9, Math.sqrt(dx * dx + dy * dy + dz * dz));
      const w = wr[r + 1];
      const f = (0.5 * (d - Math.min(w * (1 + lim), Math.max(w * (1 - lim), d)))) / d; // 0 inside
      pos[a] += dx * f;
      pos[a + 1] += dy * f;
      pos[a + 2] += dz * f;
      pos[a + 3] -= dx * f;
      pos[a + 4] -= dy * f;
      pos[a + 5] -= dz * f;
    }
  }

  // lay a strip out in its trailing pose (no velocity)
  function poseStrip(s) {
    const sp = s.spec;
    const pr = (sp.pose * Math.PI) / 180;
    const dx = Math.cos(pr);
    const dy = Math.sin(pr);
    for (let r = 0; r < s.n; r++) {
      const h = s.wr[r] * 0.5;
      const d = r * s.seg * 0.98;
      const wav = Math.sin(d / 18 + sp.seed) * Math.min(1, d / 30) * 3;
      const cx = s.root[0] + dx * d - dy * wav;
      const cy = s.root[1] + dy * d + dx * wav;
      const cz = s.root[2];
      for (let k = 0; k < 2; k++) {
        const sg = k === 0 ? -1 : 1;
        const o = (r * 2 + k) * 3;
        s.pos[o] = s.prev[o] = cx + s.wdir[0] * h * sg;
        s.pos[o + 1] = s.prev[o + 1] = cy + s.wdir[1] * h * sg;
        s.pos[o + 2] = s.prev[o + 2] = cz + s.wdir[2] * h * sg;
      }
    }
  }

  // CSS px per reference px (the design scales with the viewport width on desktop)
  function readCssPerRef() {
    let c = (globalThis.innerWidth || REF.w) / REF.w;
    if (typeof cssPerRefPx === 'number') c = cssPerRefPx;
    else if (typeof cssPerRefPx === 'function') c = cssPerRefPx();
    ST[T_CPR] = isNum(c) && c > 0 ? c : 1;
  }

  function readInputs(anchor, axis, pxToWorld) {
    readCssPerRef();
    ST[T_S] = Math.max(1e-9, pxToWorld * ST[T_CPR]);
    const S = ST[T_S];
    anc[0] = anchor.x / S;
    anc[1] = anchor.y / S;
    anc[2] = anchor.z / S;
    const l = Math.sqrt(axis.x * axis.x + axis.y * axis.y) || 1;
    ax[0] = axis.x / l;
    ax[1] = axis.y / l;
  }

  // all particles finite? (sum of x·0 is 0 unless some x is NaN/±∞; no builtin calls)
  function finite(s) {
    const p = s.pos;
    let acc = 0;
    for (let i = 0; i < p.length; i++) acc += p[i] * 0;
    return acc === 0;
  }

  // ---- mesh writing --------------------------------------------------------
  // View-facing bias: a row seen nearly edge-on (its width vector close to the view ray)
  // is turned toward the screen so a twist reads as a narrowing, never a vanishing line.
  // ρ = face-on share of the width (|w·b| / |w⊥t|, b ⟂ tangent and view ray). Below
  // RIBBONS.faceBias (ramping to RIBBONS.faceBiasTail over the tail's flare zone) it is remapped smoothly to fb·(½ + ½(ρ/fb)²): identity (C¹) at ρ = fb,
  // floor fb/2 when exactly edge-on. The sign of each component is kept, so a real twist
  // still flips the face (a short pinch between two rows), just never a long hairline.
  function writeMesh(s, mesh) {
    const { pos, n, wr, faceB } = s;
    const S = ST[T_S];
    const P = mesh.geometry.attributes.position.array;
    const Nn = mesh.geometry.attributes.normal.array;
    const Tt = mesh.geometry.attributes.aTangent.array;
    for (let r = 0; r < n; r++) {
      const cup = 0.08 * wr[r]; // the cloth bows slightly across its width
      const o = r * 6;
      const ra = Math.min(r + 1, n - 1) * 6;
      const rb = Math.max(r - 1, 0) * 6;
      let tx = pos[ra] + pos[ra + 3] - pos[rb] - pos[rb + 3];
      let ty = pos[ra + 1] + pos[ra + 4] - pos[rb + 1] - pos[rb + 4];
      let tz = pos[ra + 2] + pos[ra + 5] - pos[rb + 2] - pos[rb + 5];
      let l = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
      tx /= l;
      ty /= l;
      tz /= l;
      const cx = (pos[o] + pos[o + 3]) * 0.5;
      const cy = (pos[o + 1] + pos[o + 4]) * 0.5;
      const cz = (pos[o + 2] + pos[o + 5]) * 0.5;
      let wx = pos[o + 3] - pos[o];
      let wy = pos[o + 4] - pos[o + 1];
      let wz = pos[o + 5] - pos[o + 2];
      const fb = faceB[r]; // ramps up over the tail's flare zone (makeStrip)
      if (fb > 0) {
        // b = t × v (v: view ray to the row centre; the camera is the origin)
        const vl = Math.sqrt(cx * cx + cy * cy + cz * cz) || 1;
        const vx = cx / vl;
        const vy = cy / vl;
        const vz = cz / vl;
        let bx = ty * vz - tz * vy;
        let by = tz * vx - tx * vz;
        let bz = tx * vy - ty * vx;
        const bl = Math.sqrt(bx * bx + by * by + bz * bz);
        if (bl > 1e-4) {
          bx /= bl;
          by /= bl;
          bz /= bl;
          // m = t × b: the in-section direction along (≈) the view ray
          const mx = ty * bz - tz * by;
          const my = tz * bx - tx * bz;
          const mz = tx * by - ty * bx;
          const wt = wx * tx + wy * ty + wz * tz;
          const cb = wx * bx + wy * by + wz * bz;
          const cm = wx * mx + wy * my + wz * mz;
          const rr = Math.sqrt(cb * cb + cm * cm);
          const rho = rr > 1e-9 ? (cb < 0 ? -cb : cb) / rr : 1;
          if (rho < fb) {
            const x = rho / fb;
            const rho2 = fb * (0.5 + 0.5 * x * x);
            const cb2 = (cb < 0 ? -rho2 : rho2) * rr;
            const cm2 = (cm < 0 ? -1 : 1) * Math.sqrt(Math.max(0, 1 - rho2 * rho2)) * rr;
            wx = wt * tx + cb2 * bx + cm2 * mx;
            wy = wt * ty + cb2 * by + cm2 * my;
            wz = wt * tz + cb2 * bz + cm2 * mz;
          }
        }
      }
      let nx = ty * wz - tz * wy;
      let ny = tz * wx - tx * wz;
      let nz = tx * wy - ty * wx;
      l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= l;
      ny /= l;
      nz /= l;
      const hx = wx * 0.5;
      const hy = wy * 0.5;
      const hz = wz * 0.5;
      l = Math.sqrt(wx * wx + wy * wy + wz * wz) || 1;
      const ux = wx / l;
      const uy = wy / l;
      const uz = wz / l;
      const v = r * 9;
      // rail 0, centre (bowed), rail 1
      P[v] = (cx - hx) * S;
      P[v + 1] = (cy - hy) * S;
      P[v + 2] = (cz - hz) * S;
      P[v + 3] = (cx + nx * cup) * S;
      P[v + 4] = (cy + ny * cup) * S;
      P[v + 5] = (cz + nz * cup) * S;
      P[v + 6] = (cx + hx) * S;
      P[v + 7] = (cy + hy) * S;
      P[v + 8] = (cz + hz) * S;
      Nn[v + 3] = nx;
      Nn[v + 4] = ny;
      Nn[v + 5] = nz;
      // edge normals lean outward (convex cup)
      for (let c = 0; c < 2; c++) {
        const sg = c === 0 ? -1 : 1;
        const q = v + c * 6;
        const ex = nx + ux * sg * 0.35;
        const ey = ny + uy * sg * 0.35;
        const ez = nz + uz * sg * 0.35;
        const el = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1;
        Nn[q] = ex / el;
        Nn[q + 1] = ey / el;
        Nn[q + 2] = ez / el;
      }
      for (let c = 0; c < 3; c++) {
        Tt[v + c * 3] = tx;
        Tt[v + c * 3 + 1] = ty;
        Tt[v + c * 3 + 2] = tz;
      }
    }
    const a = mesh.geometry.attributes;
    a.position.needsUpdate = true;
    a.normal.needsUpdate = true;
    a.aTangent.needsUpdate = true;
  }

  // knot transform written straight into its matrix (rotate +X onto the axis, scale px →
  // camera units, translate to the anchor): typed-array writes never allocate
  function placeKnot() {
    if (!knot) return;
    const S = ST[T_S];
    const e = knot.group.matrix.elements;
    e[0] = ax[0] * S;
    e[1] = ax[1] * S;
    e[4] = -ax[1] * S;
    e[5] = ax[0] * S;
    e[10] = S;
    e[12] = anc[0] * S;
    e[13] = anc[1] * S;
    e[14] = anc[2] * S;
    knot.group.matrixWorldNeedsUpdate = true;
  }

  function writeAll() {
    for (let i = 0; i < strips.length; i++) writeMesh(strips[i], meshes[i]);
    placeKnot();
  }

  // run `steps` sub-steps with the knot held at `anc`
  function simulate(steps) {
    for (let k = 0; k < steps; k++) {
      beginStep();
      for (let i = 0; i < strips.length; i++) {
        knotFrame(strips[i], anc);
        stepStrip(strips[i]);
      }
      ST[T_SIM] += H;
    }
  }

  // did the knot move further than any real motion could in one frame (resize)?
  function knotJumped() {
    const jx = anc[0] - ancPrev[0];
    const jy = anc[1] - ancPrev[1];
    const jz = anc[2] - ancPrev[2];
    return jx * jx + jy * jy + jz * jz > 40 * 40;
  }

  // move the whole cloth rigidly with the knot (no velocity change): translation by the knot's
  // displacement and, with `rotate`, the change of the axis angle about the knot (view plane)
  function followKnot(rotate) {
    const jx = anc[0] - ancPrev[0];
    const jy = anc[1] - ancPrev[1];
    const jz = anc[2] - ancPrev[2];
    // rotation by the axis change: cos/sin of (new − old) from the two unit vectors
    const c = rotate ? ax[0] * axPrev[0] + ax[1] * axPrev[1] : 1;
    const sn = rotate ? axPrev[0] * ax[1] - axPrev[1] * ax[0] : 0;
    for (let k = 0; k < strips.length; k++) {
      const s = strips[k];
      for (let i = 0; i < s.pos.length; i += 3) {
        for (let pass = 0; pass < 2; pass++) {
          const p = pass === 0 ? s.pos : s.prev;
          const x = p[i] - ancPrev[0];
          const y = p[i + 1] - ancPrev[1];
          p[i] = ancPrev[0] + jx + x * c - y * sn;
          p[i + 1] = ancPrev[1] + jy + x * sn + y * c;
          p[i + 2] += jz;
        }
      }
    }
    ancPrev[0] = anc[0];
    ancPrev[1] = anc[1];
    ancPrev[2] = anc[2];
    axPrev[0] = ax[0];
    axPrev[1] = ax[1];
  }

  // non-finite guard: re-lay any strip a bad input poisoned
  function guard() {
    for (let i = 0; i < strips.length; i++) {
      const s = strips[i];
      if (!finite(s)) {
        nanResets++;
        knotFrame(s, anc);
        poseStrip(s);
      }
    }
  }

  // ---- public API ----------------------------------------------------------
  function validInputs(anchor, axis, pxToWorld) {
    if (!anchor || !axis) return false;
    const v = anchor.x + anchor.y + anchor.z + axis.x + axis.y + pxToWorld;
    return typeof v === 'number' && v - v === 0 && pxToWorld > 0;
  }

  function reset(anchor, axis, pxToWorld, opts) {
    if (!validInputs(anchor, axis, pxToWorld)) return;
    readInputs(anchor, axis, pxToWorld);
    ST[T_SIM] = D.phase;
    ST[T_ACC] = 0;
    CX[C_GUST] = 0;
    CX[C_LIFT] = 0;
    clearPointer();
    for (let i = 0; i < strips.length; i++) {
      knotFrame(strips[i], anc);
      poseStrip(strips[i]);
    }
    const steps = Math.round(D.prewarm * simHz);
    if (opts && opts.prewarm === false) pending = steps;
    else {
      pending = 0;
      simulate(steps);
    }
    ancPrev.set(anc);
    axPrev.set(ax);
    ready = true;
    guard();
    writeAll();
  }

  function settle(steps) {
    if (!ready || pending <= 0) return 0;
    const k = steps === undefined ? pending : Math.min(pending, Math.max(0, Math.floor(steps)));
    simulate(k);
    pending -= k;
    guard();
    writeAll();
    return pending;
  }

  function relayout(anchor, axis, pxToWorld) {
    if (!validInputs(anchor, axis, pxToWorld)) return;
    if (!ready) {
      reset(anchor, axis, pxToWorld);
      return;
    }
    readInputs(anchor, axis, pxToWorld);
    followKnot(true);
    // the pointer's ref-px mapping may have changed: restart its velocity estimate
    clearPointer();
    writeAll();
  }

  function update(frame, anchor, axis, pxToWorld) {
    if (!validInputs(anchor, axis, pxToWorld)) return; // keep the last good pose
    if (!ready) {
      reset(anchor, axis, pxToWorld);
      return;
    }
    readInputs(anchor, axis, pxToWorld);
    if (pending > 0) {
      // sliced pre-warm still running: the cloth follows the knot and the pre-warm advances
      // by a bounded slice (the sim clock does not follow real time until it is settled)
      followKnot(false);
      const k = Math.min(pending, Math.max(1, D.prewarmSlice ?? 24));
      simulate(k);
      pending -= k;
      ST[T_ACC] = 0;
      guard();
      writeAll();
      return;
    }
    // layout jumps (resize without relayout) teleport the cloth instead of whipping it
    if (frame.reduced || knotJumped()) {
      followKnot(false);
      if (frame.reduced) {
        // settled pose stays static (rigidly follows the knot)
        writeAll();
        return;
      }
    }

    let dt = frame.dt;
    if (!(typeof dt === 'number' && dt > 0)) dt = 0;
    dt = Math.min(dt, D.maxFrameDt);

    // inputs → air: scroll gust (fast attack, slow release) and pointer
    let sv = frame.scrollVel;
    if (!isNum(sv)) sv = 0;
    const asv = sv < 0 ? -sv : sv;
    const tg = Math.min(1.5, asv * D.scroll.gust);
    const kg = 1 - Math.exp(-dt * (tg > CX[C_GUST] ? D.scroll.attack : D.scroll.release));
    CX[C_GUST] += (tg - CX[C_GUST]) * kg;
    const tl = (sv > 0 ? -1 : sv < 0 ? 1 : 0) * Math.min(1, asv * D.scroll.gust) * D.scroll.lift;
    CX[C_LIFT] += (tl - CX[C_LIFT]) * kg;
    const p = frame.pointer;
    const cpr = ST[T_CPR];
    if (p && p.inside && isNum(p.x) && isNum(p.y)) {
      // the canvas box (stage passes it; a classic scrollbar can make it differ from innerWidth)
      const W = frame.vw > 0 ? frame.vw : globalThis.innerWidth || REF.w;
      const Hh = frame.vh > 0 ? frame.vh : globalThis.innerHeight || REF.h;
      const px = (p.x - W / 2) / cpr;
      const py = (Hh / 2 - p.y) / cpr;
      if (CX[C_PHAD] > 0.5 && dt > 0) {
        const mv = D.pointer.maxVel;
        const kv = 1 - Math.exp(-dt * 10);
        CX[C_PVX] += (Math.max(-mv, Math.min(mv, (px - CX[C_PLX]) / dt)) - CX[C_PVX]) * kv;
        CX[C_PVY] += (Math.max(-mv, Math.min(mv, (py - CX[C_PLY]) / dt)) - CX[C_PVY]) * kv;
      }
      CX[C_PLX] = CX[C_PX] = px;
      CX[C_PLY] = CX[C_PY] = py;
      CX[C_PR] = D.pointer.radiusCss / cpr;
      CX[C_PON] = 1;
      CX[C_PHAD] = 1;
    } else clearPointer();

    // fixed-rate sub-steps; the knot moves smoothly across them
    ST[T_ACC] += dt;
    const steps = Math.floor(ST[T_ACC] / H + 1e-9);
    ST[T_ACC] -= steps * H;
    for (let k = 0; k < steps; k++) {
      const f = (k + 1) / steps;
      ancSub[0] = ancPrev[0] + (anc[0] - ancPrev[0]) * f;
      ancSub[1] = ancPrev[1] + (anc[1] - ancPrev[1]) * f;
      ancSub[2] = ancPrev[2] + (anc[2] - ancPrev[2]) * f;
      beginStep();
      for (let i = 0; i < strips.length; i++) {
        knotFrame(strips[i], ancSub);
        stepStrip(strips[i]);
      }
      ST[T_SIM] += H;
    }
    if (steps > 0) {
      ancPrev[0] = anc[0];
      ancPrev[1] = anc[1];
      ancPrev[2] = anc[2];
      axPrev[0] = ax[0];
      axPrev[1] = ax[1];
    }
    // never let a bad input poison the cloth: re-lay it out if anything went non-finite
    guard();
    writeAll();
  }

  // Change the simulation level (dynamic quality). Allocates once (new strips + buffers);
  // the running cloth is resampled into the new rows, so there is no visible pop.
  function setLevel({ segments: seg, iterations, hz } = {}) {
    const N2 = seg != null && seg > 0 ? Math.max(4, Math.round(seg)) : N;
    const it2 = iterations != null && iterations > 0 ? Math.max(1, Math.round(iterations)) : iters;
    const hz2 = hz != null && hz > 0 ? Math.max(30, Math.min(480, hz)) : simHz;
    if (N2 === N && it2 === iters && hz2 === simHz) return false;
    if (hz2 !== simHz && ready) {
      // keep each particle's velocity: prev = pos − v·h'
      const r = simHz / hz2;
      for (const s of strips) for (let i = 0; i < s.pos.length; i++) s.prev[i] = s.pos[i] - (s.pos[i] - s.prev[i]) * r;
    }
    if (pending > 0) pending = Math.round((pending * hz2) / simHz);
    simHz = hz2;
    H = 1 / simHz;
    iters = it2;
    ST[T_KEEP] = Math.pow(1 - D.damping, D.hz / simHz);
    ST[T_ACC] = Math.min(ST[T_ACC], H);
    const e = passExp();
    for (let i = 0; i < strips.length; i++) {
      const old = strips[i];
      const s = makeStrip(D, old.spec, N2, i, e);
      if (ready) {
        if (N2 === old.N) {
          s.pos.set(old.pos);
          s.prev.set(old.prev);
        } else resampleStrip(old, s);
      }
      strips[i] = s;
      if (N2 !== N) {
        const g = meshes[i].geometry;
        meshes[i].geometry = makeRibbonGeometry(N2);
        g.dispose();
      }
    }
    N = N2;
    if (ready) {
      for (let i = 0; i < strips.length; i++) knotFrame(strips[i], anc);
      writeAll();
    }
    return true;
  }

  /** Fade all ribbons (0..1); fully hidden skips the draws. */
  function setOpacity(v) {
    const o = v <= 0 ? 0 : v >= 1 ? 1 : v;
    for (const m of meshes) {
      m.material.uniforms.uOpacity.value = o;
      m.visible = o > 0.001;
    }
    if (knot) knot.group.visible = o > 0.001;
  }

  function dispose() {
    for (const m of meshes) {
      m.geometry.dispose();
      m.material.dispose();
    }
    if (knot) {
      knot.group.children.forEach((m) => m.geometry.dispose());
      knot.material.dispose();
    }
    group.removeFromParent();
  }

  const level = { segments: 0, iterations: 0, hz: 0 };
  return {
    group,
    reset,
    settle,
    relayout,
    update,
    setLevel,
    setOpacity,
    dispose,
    get segments() {
      return N;
    },
    /** current { segments, iterations, hz } (a reused object: copy it to keep it) */
    get level() {
      level.segments = N;
      level.iterations = iters;
      level.hz = simHz;
      return level;
    },
    /** pre-warm sub-steps still pending after reset(..., { prewarm: false }) (0 = settled) */
    get pending() {
      return pending;
    },
    // test/QA hooks (read-only use)
    _strips: strips,
    _meshes: meshes,
    get _nanResets() {
      return nanResets;
    },
    get _scale() {
      return ST[T_S];
    },
  };
}
