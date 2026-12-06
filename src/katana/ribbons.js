// GREVIX M3: silk ribbons tied at the katana's habaki.
//
// Each ribbon is a real cloth STRIP: 2 rails × (N+1) Verlet particles held by
// structural (along both rails), across-width, diagonal shear and skip-one bending
// distance constraints (+ a soft torsion term), relaxed at a fixed 120 Hz with an
// accumulator, then long-range attachments and Provot strain limiting so nothing can
// overstretch. The knot cinches the cloth (narrow root fanning out) and clamps the
// direction it leaves in. Forces: light gravity, a slow breeze with gusts, analytic
// curl-noise turbulence advected downstream, a flutter pressure wave along the strip
// normal, pointer push and scroll gusts. Air acts through drag on the RELATIVE velocity
// (isotropic + normal-only), so motion is bounded and graceful. Twisting is never
// animated: it emerges because the two rails feel different air.
//
// API (camera space; integration does camera.add(ribbons.group)):
//   createRibbons({ quality, segments, count, cssPerRefPx }) → { group, reset, update, dispose }
//   reset(anchor, axis, pxToWorld)   re-lay the ribbons at the knot and pre-warm ~2 s
//   update(frame, anchor, axis, pxToWorld)   frame = { dt, pointer:{x,y,inside}, scrollVel, reduced }
//     (the sim keeps its own clock, so frame.t is not needed; dt is clamped)
//
// Units: the simulation runs in REFERENCE PIXELS on camera-space axes (x right, y up,
// z toward the viewer), so every tunable below reads in the units the reference was
// measured in. Positions become camera-space units (× world units per ref px) only
// when the mesh is written, so the ribbons resize with the layout for free.
import * as THREE from 'three';
import { QUALITY, REF, RIBBONS } from '../config.js';

// Tunables live in config.js (RIBBONS): lengths in ref px, speeds in ref px/s,
// accelerations in ref px/s². Re-exported for the dev lab (which tunes it in place).
export const RIBBON_DEFAULTS = RIBBONS;

// ---------------------------------------------------------------------------
// Analytic curl noise: velocity = curl of a vector potential made of a few plane
// waves, so it is smooth, divergence free and cheap (3 cos per mode, no tables).
const MODE = 10; // floats per mode: kx ky kz omega ampX ampY ampZ phx phy phz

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
function buildModes(turb, windRad) {
  const groups = [
    ['big', 3],
    ['wave', 3],
    ['fine', 3],
  ];
  const r = mulberry(9127);
  const out = new Float64Array(9 * MODE);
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
      const o = m * MODE;
      out[o] = (dx / dl) * k;
      out[o + 1] = (dy / dl) * k;
      out[o + 2] = (dz / dl) * k;
      out[o + 3] = g.evolve * (0.7 + r() * 0.6) * (r() < 0.5 ? -1 : 1);
      const A = g.speed / k / Math.sqrt(n); // potential amplitude → |curl| ≈ speed
      const flat = kind === 'fine' ? 1 : 0.25;
      out[o + 4] = A * flat;
      out[o + 5] = A * flat;
      out[o + 6] = A;
      out[o + 7] = r() * 6.2832;
      out[o + 8] = r() * 6.2832;
      out[o + 9] = r() * 6.2832;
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
uniform vec3 uStops;
uniform float uFadeStart, uTailAlpha, uFray, uSeed, uSolid, uOpacity, uLenPx;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vT;
varying vec3 vView;
float h11(float n){ return fract(sin(n * 127.1 + uSeed * 31.7) * 43758.5453); }
vec3 ramp(float g){
  vec3 c = mix(uC0, uC1, smoothstep(uStops.x, uStops.y, g));
  c = mix(c, uC2, smoothstep(uStops.y, uStops.z, g));
  return mix(c, uC3, smoothstep(uStops.z, 1.0, g));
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
    // frayed end: 4 strands end at different lengths, gaps open between them
    float k = 4.0;
    float sid = floor(u * k);
    float cut = 1.0 - uFray * (0.15 + 0.85 * h11(sid));
    a *= 1.0 - smoothstep(cut - 0.035, cut, v);
    float open = smoothstep(1.0 - max(uFray, 0.01) * 1.8, 1.0, v);
    float fu = fract(u * k);
    a *= mix(1.0, smoothstep(0.0, 0.28, min(fu, 1.0 - fu)), open);
  }
  if (a < 0.01) discard;
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`;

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
      uStops: { value: new THREE.Vector3(...spec.stops) },
      uFadeStart: { value: spec.fadeStart },
      uTailAlpha: { value: spec.tailAlpha },
      uFray: { value: spec.fray },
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
function makeStrip(D, spec, N, index) {
  const n = N + 1;
  const P = n * 2;
  const seg = spec.length / N;
  const W = spec.width;
  // the knot cinches the cloth: narrow at the root, fanning out to full width
  const wr = new Float64Array(n);
  for (let r = 0; r < n; r++) {
    const x = Math.min(1, (r * seg) / spec.taperLen);
    wr[r] = W * (spec.taper + (1 - spec.taper) * x * x * (3 - 2 * x));
  }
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
    kk.push(k);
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
  return {
    index,
    spec,
    N,
    n,
    P,
    seg,
    W,
    wr,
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
    kTwist: Math.min(1, S.twist * res),
    // flutter on a coarse strip: keep the wave resolvable (≥ 4.4 segments) and push a bit
    // harder, since fewer, longer segments ripple less for the same pressure
    fAmp: D.flutter.amp * (spec.flutter ?? 1) * Math.max(1, D.refSegments / N) ** 0.6,
    fK: (Math.PI * 2) / Math.max(D.flutter.len, 4.4 * seg),
    exitLen: spec.length / D.refSegments, // cloth length clamped by the knot
    // knot frame of this strip (px, camera axes), refreshed every sub-step
    root: new Float64Array(3),
    wdir: new Float64Array(3),
    exit: new Float64Array(3),
  };
}

// ---------------------------------------------------------------------------
// Ribbon mesh: (N+1) × 3 vertices (both rails + the interpolated centre line).
function makeRibbonMesh(D, spec, N, order) {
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
  const mesh = new THREE.Mesh(g, makeMaterial(D, spec, false));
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

// ---------------------------------------------------------------------------
export function createRibbons({ quality = 'high', segments, count, cssPerRefPx, defaults = RIBBON_DEFAULTS } = {}) {
  const D = defaults;
  const lvl = QUALITY.levels[quality] || QUALITY.levels.high;
  const N = Math.max(4, Math.round(segments ?? lvl.ribbonSegments));
  const nR = Math.min(3, Math.max(1, count ?? D.count));
  const H = 1 / D.hz;
  const windRad = (D.wind.dirDeg * Math.PI) / 180;
  const WX = Math.cos(windRad);
  const WY = Math.sin(windRad);
  const modes = buildModes(D.turb, windRad);
  const nModes = modes.length / MODE;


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
  // Hot scalars live in a typed array: doubles written to closure variables or passed
  // into non-inlined calls get boxed by V8 (a heap allocation per write/call).
  let ready = false;
  const ST = new Float64Array(4); // [sim clock (s), accumulator (s), camera units per ref px, CSS px per ref px]
  const T_SIM = 0;
  const T_ACC = 1;
  const T_S = 2;
  const T_CPR = 3;
  ST[T_SIM] = D.phase;
  ST[T_S] = 1;
  const Q = new Float64Array(3); // air() sample point (px)
  const anc = new Float64Array(3); // anchor (px) this frame
  const ancPrev = new Float64Array(3); // anchor (px) last frame
  const ancSub = new Float64Array(3); // interpolated per sub-step
  const ax = new Float64Array(3); // katana axis (unit, view plane)
  const AIR = new Float64Array(3);
  const ctx = {
    gust: 0, // smoothed scroll gust 0..~1.5
    lift: 0, // smoothed scroll lift (px/s)
    pOn: false,
    px: 0,
    py: 0,
    pvx: 0,
    pvy: 0,
    pR: 150,
    pLastX: 0,
    pLastY: 0,
    pHad: false,
  };
  let nanResets = 0;

  // air velocity (px/s) at Q for strip s: breeze + gusts + curl noise + pointer + scroll
  function air(s) {
    const x = Q[0];
    const y = Q[1];
    const z = Q[2];
    const t = ST[T_SIM];
    const T = D.turb;
    const g = Math.max(0, Math.sin((t * Math.PI * 2) / D.wind.gustPeriod + 0.6 * Math.sin(t * 0.37)));
    const gust = 1 + D.wind.gust * g * g * g + ctx.gust * 0.8;
    const sp = D.wind.speed * s.spec.wind * gust;
    let vx = WX * sp;
    let vy = WY * sp + ctx.lift;
    let vz = 0;
    // frozen turbulence carried downstream by the breeze
    const qx = x - WX * T.advect * t;
    const qy = y - WY * T.advect * t;
    const amp = 1 + 0.5 * g + ctx.gust;
    for (let m = 0; m < nModes; m++) {
      const o = m * MODE;
      const kx = modes[o];
      const ky = modes[o + 1];
      const kz = modes[o + 2];
      const ph = kx * qx + ky * qy + kz * z + modes[o + 3] * t;
      const c0 = modes[o + 4] * amp * Math.cos(ph + modes[o + 7]);
      const c1 = modes[o + 5] * amp * Math.cos(ph + modes[o + 8]);
      const c2 = modes[o + 6] * amp * Math.cos(ph + modes[o + 9]);
      // curl of psi = sum A sin(k.q + phi_c) e_c  →  k × (c0, c1, c2)
      vx += c2 * ky - c1 * kz;
      vy += c0 * kz - c2 * kx;
      vz += c1 * kx - c0 * ky;
    }
    if (ctx.pOn) {
      const dx = x - ctx.px;
      const dy = y - ctx.py;
      const d2 = dx * dx + dy * dy;
      const R2 = ctx.pR * ctx.pR;
      if (d2 < R2) {
        const f = (1 - d2 / R2) * (1 - d2 / R2);
        const d = Math.sqrt(d2) + 1e-3;
        const P = D.pointer;
        vx += (dx / d) * P.push * f + ctx.pvx * P.follow * f;
        vy += (dy / d) * P.push * f + ctx.pvy * P.follow * f;
        vz += P.push * 0.35 * f; // billow toward the viewer
      }
    }
    AIR[0] = vx;
    AIR[1] = vy;
    AIR[2] = vz;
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
    const tl = (sp.tiltDeg * Math.PI) / 180;
    const c = Math.cos(tl);
    s.wdir[0] = ux * c;
    s.wdir[1] = uy * c;
    s.wdir[2] = Math.sin(tl);
    const e = (sp.exitDeg * Math.PI) / 180;
    s.exit[0] = ax[0] * Math.cos(e) + ux * Math.sin(e);
    s.exit[1] = ax[1] * Math.cos(e) + uy * Math.sin(e);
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
    const { pos, prev, w, rowN, P } = s;
    const h2 = h * h;
    const keep = 1 - D.damping;
    const kI = D.drag.iso;
    const kN = D.drag.normal;
    const maxD = D.maxSpeed * h;
    const zRest = s.root[2];
    const F = D.flutter;
    const fk = s.fK;
    const fw = Math.PI * 2 * F.hz * t + sp.seed * 2.1;
    rowNormals(s);
    for (let i = 2; i < P; i++) {
      if (w[i] === 0) continue;
      const o = i * 3;
      const x = pos[o];
      const y = pos[o + 1];
      const z = pos[o + 2];
      const vx = (x - prev[o]) / h;
      const vy = (y - prev[o + 1]) / h;
      const vz = (z - prev[o + 2]) / h;
      Q[0] = x;
      Q[1] = y;
      Q[2] = z;
      air(s);
      const rx = AIR[0] - vx;
      const ry = AIR[1] - vy;
      const rz = AIR[2] - vz;
      const no = (i >> 1) * 3;
      const nx = rowN[no];
      const ny = rowN[no + 1];
      const nz = rowN[no + 2];
      // pressure wave travelling down the cloth (strongest near the taut knot)
      const sr = (i >> 1) / s.N;
      const sk = F.knot > 0 ? Math.min(1, ((i >> 1) * s.seg) / F.knot) : 1;
      const q = s.fAmp * Math.sin(fk * (i >> 1) * s.seg - fw) * (F.tail + (1 - F.tail) * (1 - sr)) * sk * (2 - sk);
      const dn = (rx * nx + ry * ny + rz * nz) * kN + q;
      const accx = kI * rx + dn * nx;
      const accy = kI * ry + dn * ny - sp.gravity;
      const accz = kI * rz + dn * nz - D.plane * (z - zRest);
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
    pinRoot(s);

    const { cA, cB, cRest, cK } = s;
    const C = cA.length;
    const kE = D.stiffness.exit;
    const kT = s.kTwist;
    for (let it = 0; it < D.iterations; it++) {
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
      // torsion: silk resists twisting a little. Each row's width direction relaxes
      // toward the previous row's (tangent component removed, so bending is free);
      // rails move symmetrically about the centre line, so no net force is added.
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
    const { pos, railRest, wr, N } = s;
    const lim = D.strainLimit;
    if (!(lim > 0)) return;
    // branch-free on purpose: rarely-taken branches would deopt the JIT the first time
    // they fire (and box doubles until it re-optimizes)
    for (let r = 0; r < N; r++) {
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
    ST[T_CPR] = c > 0 && Number.isFinite(c) ? c : 1;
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

  function finite(s) {
    const p = s.pos;
    for (let i = 0; i < p.length; i++) if (!Number.isFinite(p[i])) return false;
    return true;
  }

  // ---- mesh writing --------------------------------------------------------
  function writeMesh(s, mesh) {
    const { pos, n, wr } = s;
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
      let wx = pos[o + 3] - pos[o];
      let wy = pos[o + 4] - pos[o + 1];
      let wz = pos[o + 5] - pos[o + 2];
      let nx = ty * wz - tz * wy;
      let ny = tz * wx - tx * wz;
      let nz = tx * wy - ty * wx;
      let l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= l;
      ny /= l;
      nz /= l;
      l = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
      tx /= l;
      ty /= l;
      tz /= l;
      l = Math.sqrt(wx * wx + wy * wy + wz * wz) || 1;
      wx /= l;
      wy /= l;
      wz /= l;
      const v = r * 9;
      for (let c = 0; c < 3; c++) {
        const q = v + c * 3;
        if (c === 1) {
          P[q] = ((pos[o] + pos[o + 3]) * 0.5 + nx * cup) * S;
          P[q + 1] = ((pos[o + 1] + pos[o + 4]) * 0.5 + ny * cup) * S;
          P[q + 2] = ((pos[o + 2] + pos[o + 5]) * 0.5 + nz * cup) * S;
          Nn[q] = nx;
          Nn[q + 1] = ny;
          Nn[q + 2] = nz;
        } else {
          const k = c === 0 ? 0 : 3;
          const sg = c === 0 ? -1 : 1;
          P[q] = pos[o + k] * S;
          P[q + 1] = pos[o + k + 1] * S;
          P[q + 2] = pos[o + k + 2] * S;
          // edge normals lean outward (convex cup)
          const ex = nx + wx * sg * 0.35;
          const ey = ny + wy * sg * 0.35;
          const ez = nz + wz * sg * 0.35;
          const el = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1;
          Nn[q] = ex / el;
          Nn[q + 1] = ey / el;
          Nn[q + 2] = ez / el;
        }
        Tt[q] = tx;
        Tt[q + 1] = ty;
        Tt[q + 2] = tz;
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

  function settle(seconds) {
    const steps = Math.round(seconds * D.hz);
    for (let k = 0; k < steps; k++) {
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

  // translate the whole cloth rigidly with the knot (no velocity change)
  function followKnot() {
    for (let k = 0; k < strips.length; k++) {
      const s = strips[k];
      for (let i = 0; i < s.pos.length; i += 3) {
        for (let c = 0; c < 3; c++) {
          const j = anc[c] - ancPrev[c];
          s.pos[i + c] += j;
          s.prev[i + c] += j;
        }
      }
    }
    ancPrev.set(anc);
  }

  // ---- public API ----------------------------------------------------------
  function validInputs(anchor, axis, pxToWorld) {
    return (
      Number.isFinite(anchor.x + anchor.y + anchor.z) &&
      Number.isFinite(axis.x + axis.y) &&
      Number.isFinite(pxToWorld) &&
      pxToWorld > 0
    );
  }

  function reset(anchor, axis, pxToWorld) {
    if (!validInputs(anchor, axis, pxToWorld)) return;
    readInputs(anchor, axis, pxToWorld);
    ST[T_SIM] = D.phase;
    ST[T_ACC] = 0;
    ctx.gust = 0;
    ctx.lift = 0;
    ctx.pOn = false;
    ctx.pHad = false;
    for (const s of strips) {
      knotFrame(s, anc);
      poseStrip(s);
    }
    settle(D.prewarm);
    ancPrev.set(anc);
    ready = true;
    writeAll();
  }

  function update(frame, anchor, axis, pxToWorld) {
    if (!validInputs(anchor, axis, pxToWorld)) return; // keep the last good pose
    if (!ready) {
      reset(anchor, axis, pxToWorld);
      return;
    }
    readInputs(anchor, axis, pxToWorld);
    // layout jumps (resize, re-layout) teleport the cloth instead of whipping it
    if (frame.reduced || knotJumped()) {
      followKnot();
      if (frame.reduced) {
        // settled pose stays static (rigidly follows the knot)
        writeAll();
        return;
      }
    }

    let dt = frame.dt;
    if (!(dt > 0)) dt = 0;
    dt = Math.min(dt, D.maxFrameDt);

    // inputs → air: scroll gust (fast attack, slow release) and pointer
    const sv = Number.isFinite(frame.scrollVel) ? frame.scrollVel : 0;
    const tg = Math.min(1.5, Math.abs(sv) * D.scroll.gust);
    const kg = 1 - Math.exp(-dt * (tg > ctx.gust ? D.scroll.attack : D.scroll.release));
    ctx.gust += (tg - ctx.gust) * kg;
    const tl = -Math.sign(sv) * Math.min(1, Math.abs(sv) * D.scroll.gust) * D.scroll.lift;
    ctx.lift += (tl - ctx.lift) * kg;
    const p = frame.pointer;
    const cpr = ST[T_CPR];
    if (p && p.inside && Number.isFinite(p.x) && Number.isFinite(p.y)) {
      const W = globalThis.innerWidth || REF.w;
      const Hh = globalThis.innerHeight || REF.h;
      const px = (p.x - W / 2) / cpr;
      const py = (Hh / 2 - p.y) / cpr;
      if (ctx.pHad && dt > 0) {
        const mv = D.pointer.maxVel;
        const kv = 1 - Math.exp(-dt * 10);
        ctx.pvx += (Math.max(-mv, Math.min(mv, (px - ctx.pLastX) / dt)) - ctx.pvx) * kv;
        ctx.pvy += (Math.max(-mv, Math.min(mv, (py - ctx.pLastY) / dt)) - ctx.pvy) * kv;
      }
      ctx.pLastX = ctx.px = px;
      ctx.pLastY = ctx.py = py;
      ctx.pR = D.pointer.radiusCss / cpr;
      ctx.pOn = true;
      ctx.pHad = true;
    } else {
      ctx.pOn = false;
      ctx.pHad = false;
      ctx.pvx = ctx.pvy = 0;
    }

    // fixed-rate sub-steps; the knot moves smoothly across them
    ST[T_ACC] += dt;
    const steps = Math.floor(ST[T_ACC] / H + 1e-9);
    ST[T_ACC] -= steps * H;
    for (let k = 0; k < steps; k++) {
      const f = (k + 1) / steps;
      ancSub[0] = ancPrev[0] + (anc[0] - ancPrev[0]) * f;
      ancSub[1] = ancPrev[1] + (anc[1] - ancPrev[1]) * f;
      ancSub[2] = ancPrev[2] + (anc[2] - ancPrev[2]) * f;
      for (let i = 0; i < strips.length; i++) {
        knotFrame(strips[i], ancSub);
        stepStrip(strips[i]);
      }
      ST[T_SIM] += H;
    }
    if (steps > 0) ancPrev.set(anc);

    // never let a bad input poison the cloth: re-lay it out if anything went non-finite
    for (let i = 0; i < strips.length; i++) {
      const s = strips[i];
      if (!finite(s)) {
        nanResets++;
        knotFrame(s, anc);
        poseStrip(s);
      }
    }
    writeAll();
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

  return {
    group,
    reset,
    update,
    dispose,
    get segments() {
      return N;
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
