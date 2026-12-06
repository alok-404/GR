// GREVIX M4: the cherry branch (top right). All procedural:
//   hand-placed branch skeletons (BLOSSOM.branches, reference px) → tapered tubes with bark
//   noise and knots at the forks; one twig per flower cluster (BLOSSOM.clusters) from the
//   nearest point of its branch; short bare sprigs (some carry buds); a pedicel per flower.
// Everything is merged into ONE mesh (one draw) whose vertices carry the wind-sway inputs
// (aFlex: 0 at the root → 1 at the main tip, more on twigs; aPhase per twig), so the shader
// bends the branch exactly like the flowers (same sway()).
// buildBranch() also returns the flower spots: where each flower / bud sits and faces.
import * as THREE from 'three';
import { BLOSSOM, PALETTE, REF } from '../config.js';
import { designToWorld, pxToWorld, A0, TAN } from '../world/space.js';
import { SWAY_GLSL, rand } from './shared.js';

const B = BLOSSOM;

// reference px [x, y, dz] → world (un-projected at D − dz so it lands on the same screen point)
function refToWorld(x, y, dz, out = new THREE.Vector3()) {
  const a = designToWorld(x / REF.w, y / REF.h, B.D - dz);
  return out.set(a[0], a[1], a[2]);
}
const px = (v) => pxToWorld(v, B.D);

class Builder {
  constructor() {
    this.pos = [];
    this.nrm = [];
    this.uv = [];
    this.flex = [];
    this.phase = [];
    this.fade = [];
    this.kind = []; // 0 bark, 1 twig / pedicel (finer, a touch lighter)
    this.idx = [];
  }
  // tube along `curve` (THREE.Curve), radius r(t) (world), flex(t), constant phase
  tube(curve, { seg, ring, radius, flex, phase, fade = 0, kind = 0 }) {
    const frames = curve.computeFrenetFrames(seg, false);
    const base = this.pos.length / 3;
    const len = curve.getLength();
    const p = new THREE.Vector3();
    for (let i = 0; i <= seg; i++) {
      const t = i / seg;
      curve.getPointAt(t, p);
      const N = frames.normals[i];
      const Bn = frames.binormals[i];
      const r = radius(t);
      const f = flex(t);
      for (let j = 0; j <= ring; j++) {
        const a = (j / ring) * Math.PI * 2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const nx = N.x * c + Bn.x * s;
        const ny = N.y * c + Bn.y * s;
        const nz = N.z * c + Bn.z * s;
        this.pos.push(p.x + nx * r, p.y + ny * r, p.z + nz * r);
        this.nrm.push(nx, ny, nz);
        this.uv.push(t * len, j / ring);
        this.flex.push(f);
        this.phase.push(phase);
        this.fade.push(fade);
        this.kind.push(kind);
      }
    }
    for (let i = 0; i < seg; i++) {
      for (let j = 0; j < ring; j++) {
        const a = base + i * (ring + 1) + j;
        const b = a + ring + 1;
        this.idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aFlex', new THREE.Float32BufferAttribute(this.flex, 1));
    g.setAttribute('aPhase', new THREE.Float32BufferAttribute(this.phase, 1));
    g.setAttribute('aFade', new THREE.Float32BufferAttribute(this.fade, 1));
    g.setAttribute('aKind', new THREE.Float32BufferAttribute(this.kind, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

// world → reference px (inverse of designToWorld at the point's own depth) and its dz
function worldToRef(v) {
  const hh = -v.z * TAN;
  return { x: (v.x / (2 * hh * A0) + 0.5) * REF.w, y: (0.5 - v.y / (2 * hh)) * REF.h, dz: B.D + v.z };
}

// a branch: curve + screen-space samples of the SAME arc-length parameter the tube uses
// (ref px position, on-screen arc length, world point, dz) for nearest points and flex
function makeBranch(spec, i, rnd) {
  const pts = spec.pts.map(([x, y, dz]) => refToWorld(x, y, dz));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
  const S = 160;
  const scr = [];
  let acc = 0;
  for (let k = 0; k <= S; k++) {
    const t = k / S;
    const p = curve.getPointAt(t);
    const r = worldToRef(p);
    if (k) acc += Math.hypot(r.x - scr[k - 1].x, r.y - scr[k - 1].y);
    scr.push({ x: r.x, y: r.y, dz: r.dz, s: acc, t, p });
  }
  return { spec, i, curve, scr, lenPx: acc, phase: rnd() * 6.28, forks: [], flex0: 0, flexK: 0, fade: spec.fade ?? 0 };
}

// nearest sample of branch br to the ref point (x, y) (screen distance)
function nearest(br, x, y, tMin = 0) {
  let best = null;
  let bd = Infinity;
  for (const s of br.scr) {
    if (s.t < tMin) continue;
    const d = Math.hypot(s.x - x, s.y - y);
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return { ...best, d: bd };
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Builds the branch mesh and the flower spots. */
export function buildBranch() {
  const rnd = rand(B.seed);
  const branches = B.branches.map((s, i) => makeBranch(s, i, rnd));
  const main = branches[0];
  // flex normalisation: the main branch's on-screen length from the right edge to its tip
  const Lref = main.lenPx;
  const flexOf = (br, t) => br.flex0 + (br.scr[Math.round(t * 160)].s / Lref) * br.flexK;
  main.flexK = 1;
  for (const br of branches) {
    if (br === main) continue;
    if (br.spec.parent !== undefined) {
      const par = branches[br.spec.parent];
      const p0 = br.spec.pts[0];
      const n = nearest(par, p0[0], p0[1]);
      br.flex0 = flexOf(par, n.t);
      br.flexK = 1.3;
      br.phase = par.phase + 0.8;
      par.forks.push(n.t);
    } else {
      // separate branches entering from the edge: their own root off-screen
      br.flexK = (br.lenPx / Lref) * 0.0 + 1.0;
    }
  }

  const geo = new Builder();
  const spots = []; // flowers / buds
  let curBranch = null; // the branch whose spots are being added (per-branch blur)
  const tmp = new THREE.Vector3();

  // ---- branches -----------------------------------------------------------
  for (const br of branches) {
    const [r0, r1] = br.spec.r;
    const seg = Math.max(12, Math.round(br.lenPx / 6));
    const knot = (t) => {
      let k = 0;
      for (const f of br.forks) k += Math.exp(-(((t - f) / 0.025) ** 2)) * 0.35;
      return k;
    };
    const wob = (t) => 0.1 * Math.sin(t * 37 + br.i * 3) + 0.06 * Math.sin(t * 91 + 1.3);
    geo.tube(br.curve, {
      seg,
      ring: 8,
      radius: (t) => px(r0 + (r1 - r0) * Math.pow(t, br.spec.taper ?? 0.75)) * (1 + wob(t) + knot(t)),
      flex: (t) => flexOf(br, t),
      phase: br.phase,
      fade: br.spec.barkFade ?? br.fade, // the wood can recede further than its flowers
    });
  }

  // flower width (ref px) by screen x: wide on the right, small and delicate toward the tips
  const FP = B.flowerPx;
  const sizeAt = (x) => {
    const k = smooth(FP.xTip, FP.xRight, x);
    const lo = FP.tip[0] + (FP.right[0] - FP.tip[0]) * k;
    const hi = FP.tip[1] + (FP.right[1] - FP.tip[1]) * k;
    return lo + (hi - lo) * rnd();
  };
  // depth offset (dz) of the branch at parameter t
  const dzAt = (br, t) => br.scr[Math.round(t * 160)].dz;

  // a flower or bud at ref (x, y, dz), its stem from `from` (world), facing ~ the viewer
  function addSpot(x, y, dz, fromIn, flex, phase, fade, open, outward) {
    let from = fromIn;
    const p = refToWorld(x, y, dz);
    // pedicel: at most B.pedicel px long, from the flower back toward its stem point
    const pl = px(B.pedicel[0] + rnd() * (B.pedicel[1] - B.pedicel[0]));
    if (from.distanceTo(p) > pl) from = p.clone().addScaledVector(from.clone().sub(p).normalize(), pl);
    const mid = from.clone().lerp(p, 0.5);
    mid.y += px(2.5);
    const ped = new THREE.QuadraticBezierCurve3(from.clone(), mid, p.clone());
    geo.tube(ped, { seg: 4, ring: 3, radius: () => px(0.42), flex: (t) => flex + t * 0.08, phase, fade, kind: 1 });
    const w = sizeAt(x);
    // facing: toward the camera, tilted away from the stem (outward) and at random
    const n = new THREE.Vector3(0, 0, 1);
    const tilt = open < 0.5 ? 1.15 : 0.25 + rnd() * 0.65;
    n.addScaledVector(outward, Math.tan(Math.min(1.2, tilt))).normalize();
    n.x += (rnd() - 0.5) * 0.5;
    n.y += (rnd() - 0.5) * 0.5;
    n.normalize();
    // depth of field like the reference: the upper branch and the flowers at the right edge
    // are out of focus (blur in petal-length units: the soft-edge width of the petal outline)
    const blur = (curBranch?.spec.blur ?? 0) + B.edgeBlur * smooth(B.edgeBlurX[0], B.edgeBlurX[1], x);
    spots.push({ p, n, size: px(w * 0.5) * (open < 0.5 ? 0.75 : 1), open, flex: flex + 0.08, phase, fade, blur, seed: rnd(), spin: rnd() * 6.283 });
  }

  // ---- cluster twigs + flowers ------------------------------------------------
  for (const [cx, cy, nFl, bi] of B.clusters) {
    const br = branches[bi];
    curBranch = br;
    // attach a little toward the root, so the twig leaves at an acute angle toward the tip
    const n0 = nearest(br, cx, cy);
    const sBack = Math.max(0, n0.s - Math.min(22, n0.d * 0.55));
    const nr = { ...br.scr.find((q) => q.s >= sBack), d: n0.d };
    const dz = dzAt(br, nr.t) + 0.6;
    const from = nr.p.clone();
    // a short spur twig reaches part of the way; the flowers clump around the cluster centre on
    // their pedicels (the reference's flowers sit close to the wood)
    let ccx = cx;
    let ccy = cy;
    if (nr.d < 7) ccy -= 7; // cluster on the branch: lift it a little
    const reach = Math.min(1, 14 / Math.max(1, Math.hypot(ccx - nr.x, ccy - nr.y)));
    const spur = Math.max(0.7, Math.min(0.85, reach + 0.2));
    const tx = nr.x + (ccx - nr.x) * spur;
    const ty = nr.y + (ccy - nr.y) * spur;
    const to = refToWorld(tx, ty, dz);
    const flex0 = flexOf(br, nr.t);
    const twLen = Math.max(8, Math.hypot(tx - nr.x, ty - nr.y));
    const flex1 = flex0 + (twLen / Lref) * 1.8;
    const phase = br.phase + rnd() * 2.0;
    const ctrl = from.clone().lerp(to, 0.5);
    const perp = new THREE.Vector3(-(to.y - from.y), to.x - from.x, 0).normalize();
    ctrl.addScaledVector(perp, px(twLen * (0.12 + rnd() * 0.14) * (rnd() < 0.5 ? -1 : 1)));
    const twig = new THREE.QuadraticBezierCurve3(from, ctrl, to);
    geo.tube(twig, {
      seg: 6,
      ring: 5,
      radius: (t) => px(B.twigR[0] + (B.twigR[1] - B.twigR[0]) * t),
      flex: (t) => flex0 + (flex1 - flex0) * t,
      phase,
      fade: br.fade,
      kind: 1,
    });
    br.forks.push(nr.t);
    const out = new THREE.Vector3(tx - nr.x, -(ty - nr.y), 0);
    if (out.lengthSq() < 1e-6) out.set(0, 1, 0);
    out.normalize();
    for (let k = 0; k < nFl; k++) {
      // the first flower crowns the twig; the others sit around it on short stems
      const ang = rnd() * Math.PI * 2;
      const rr = k === 0 ? 2 : 6 + rnd() * (4 + nFl * 2.2);
      const fx = ccx + Math.cos(ang) * rr;
      const fy = ccy + Math.sin(ang) * rr * 0.8;
      const stemT = k === 0 ? 1 : 0.55 + rnd() * 0.45;
      twig.getPoint(stemT, tmp);
      const open = rnd() < B.halfOpen ? 0.45 + rnd() * 0.2 : 0.88 + rnd() * 0.12;
      const o2 = new THREE.Vector3(fx - tx + out.x * 4, -(fy - ty) + out.y * 4, 0).normalize();
      addSpot(fx, fy, dz + (rnd() - 0.3) * 1.2, tmp.clone(), flex0 + (flex1 - flex0) * stemT, phase, br.fade, open, o2);
    }
  }

  // ---- bare sprigs along the branches (some end in a bud) ----------------------
  const sprigs = [];
  for (const br of branches) {
    const sp = B.sprigs.spacing * (br.i === 0 ? 1 : 1.3);
    let side = rnd() < 0.5 ? 1 : -1;
    for (let s = 30; s < br.lenPx - 6; s += sp * (0.7 + rnd() * 0.6)) {
      const smp = br.scr.find((q) => q.s >= s);
      if (!smp || smp.x > REF.w + 10) continue; // off-screen root part
      sprigs.push({ br, smp, side });
      side = -side;
    }
  }
  // spread the buds over the sprigs nearest the tips first
  const budIdx = new Set();
  const order = sprigs.map((s, i) => [s.smp.s / s.br.lenPx + rnd() * 0.6, i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; k < Math.min(B.buds, order.length); k++) budIdx.add(order[k][1]);
  sprigs.forEach(({ br, smp, side }, i) => {
    curBranch = br;
    const k = Math.min(159, Math.round(smp.t * 160));
    const a = br.scr[k];
    const b = br.scr[k + 1];
    const tx = b.x - a.x;
    const ty = b.y - a.y;
    const tl = Math.hypot(tx, ty) || 1;
    // perpendicular in screen space, biased upward (y down: up = −y), leaning toward the tip
    let nx = (-ty / tl) * side;
    let ny = (tx / tl) * side;
    if (ny > 0.3) {
      nx = -nx;
      ny = -ny;
    }
    const L = B.sprigs.len[0] + rnd() * (B.sprigs.len[1] - B.sprigs.len[0]);
    const ex = smp.x + (nx * 0.8 + (tx / tl) * 0.5) * L;
    const ey = smp.y + (ny * 0.8 + (ty / tl) * 0.5) * L - 2;
    const dz0 = dzAt(br, smp.t);
    const from = smp.p.clone();
    const to = refToWorld(ex, ey, dz0 + 0.3);
    const ctrl = from.clone().lerp(to, 0.5);
    ctrl.y += px(1.5);
    const f0 = flexOf(br, smp.t);
    const f1 = f0 + (L / Lref) * 2;
    const phase = br.phase + rnd() * 1.5;
    geo.tube(new THREE.QuadraticBezierCurve3(from, ctrl, to), {
      seg: 4,
      ring: 4,
      radius: (t) => px(0.75 - 0.4 * t),
      flex: (t) => f0 + (f1 - f0) * t,
      phase,
      fade: br.fade,
      kind: 1,
    });
    br.forks.push(smp.t);
    if (budIdx.has(i)) {
      const out = new THREE.Vector3(ex - smp.x, -(ey - smp.y), 0).normalize();
      addSpot(ex + nx * 2, ey + ny * 2, dz0 + 0.4, to.clone(), f1, phase, br.fade, 0.05 + rnd() * 0.12, out);
    }
  });

  const material = makeBarkMaterial();
  const mesh = new THREE.Mesh(geo.geometry(), material);
  mesh.name = 'blossom-branch';
  mesh.frustumCulled = false; // the shader sways it
  mesh.renderOrder = -B.D + 0.5;
  return { mesh, material, spots };
}

function makeBarkMaterial() {
  const C = B.colors;
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSway: { value: new THREE.Vector4() },
      uBark: { value: new THREE.Color(C.bark) },
      uDark: { value: new THREE.Color(C.barkDark) },
      uLit: { value: new THREE.Color(C.barkLit) },
      uLichen: { value: new THREE.Color(C.lichen) },
      uSky: { value: new THREE.Color(PALETTE.paper) },
      uL: { value: new THREE.Vector3(...B.light).normalize() },
      uPx: { value: px(1) },
    },
    vertexShader: /* glsl */ `
      ${SWAY_GLSL}
      attribute float aFlex, aPhase, aFade, aKind;
      varying vec3 vN; varying vec3 vView; varying vec2 vUv; varying float vFade, vKind;
      void main(){
        vec3 p = position + sway(aFlex, aPhase);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vView = -mv.xyz;
        vUv = uv; vFade = aFade; vKind = aKind;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uBark, uDark, uLit, uLichen, uSky, uL;
      uniform float uPx;
      varying vec3 vN; varying vec3 vView; varying vec2 vUv; varying float vFade, vKind;
      float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y); }
      void main(){
        vec3 N = normalize(vN);
        // bark: lengthwise fissures, horizontal cherry lenticels, sparse pale lichen
        vec2 q = vec2(vUv.x / uPx, vUv.y * 6.0);           // along (ref px), around
        float fis = vn(vec2(q.x * 0.35, q.y * 1.7)) * 0.6 + vn(vec2(q.x * 0.9, q.y * 3.3)) * 0.4;
        vec3 col = mix(uDark, uBark, smoothstep(0.25, 0.7, fis));
        float len = smoothstep(0.86, 0.95, vn(vec2(q.x * 0.55, q.y * 0.25 + 3.0))) * step(0.5, vn(vec2(q.x * 0.2, q.y * 2.0)));
        col = mix(col, uLit, len * 0.5 * (1.0 - vKind));
        float li = smoothstep(0.83, 0.9, vn(q * vec2(0.5, 1.4) + 9.0)) * smoothstep(0.0, 0.6, N.y);
        col = mix(col, uLichen, li * 0.45 * (1.0 - vKind));
        col = mix(col, uBark * 1.15, vKind * 0.3);         // fine twigs read a touch lighter
        // light: soft top-left key, cool rim from behind
        float ndl = dot(N, uL);
        col *= 0.55 + 0.55 * clamp(ndl * 0.6 + 0.4, 0.0, 1.0);
        float rim = pow(1.0 - abs(dot(N, normalize(vView))), 3.0);
        col = mix(col, uLit * 1.25, rim * 0.35);
        col = mix(col, uSky, vFade);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
    transparent: true, // painter's list: after the mountains (renderOrder −D)
    depthTest: true,
    depthWrite: true,
  });
}
