// Katana geometry builders. Model units = reference px (the reference image is 1456 px wide).
// x runs along the sword (0 = kashira tip, 245 = blade tip), y is up, z faces the viewer.
// Every round part is swept along one smooth centreline, so the whole sword shares the
// same gentle curve that the reference shows.
import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Centreline: cubic Hermite through measured control points [x, y].
// ---------------------------------------------------------------------------
export function makeCenterline(pts) {
  const n = pts.length;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const m = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(n - 1, i + 1);
    m[i] = (ys[b] - ys[a]) / (xs[b] - xs[a]);
  }
  function y(x) {
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = (x - xs[i]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  }
  const slope = (x) => (y(x + 0.01) - y(x - 0.01)) / 0.02;
  // f = { px, py, tx, ty, nx, ny }: point, unit tangent, unit normal (up side)
  function frame(x, f) {
    const s = slope(x);
    const l = Math.hypot(1, s);
    f.px = x;
    f.py = y(x);
    f.tx = 1 / l;
    f.ty = s / l;
    f.nx = -s / l;
    f.ny = 1 / l;
    return f;
  }
  return { y, slope, frame, angle: (x) => Math.atan(slope(x)) };
}

/** Maps v ∈ [0,1] to the oval angle so that equal v steps cover equal arc length. */
export function ovalArcMap(ry, rz, n = 512) {
  const acc = new Float64Array(n + 1);
  for (let i = 1; i <= n; i++) {
    const a = (i - 0.5) / n * Math.PI * 2;
    acc[i] = acc[i - 1] + Math.hypot(ry * Math.cos(a), rz * Math.sin(a)) * ((Math.PI * 2) / n);
  }
  const C = acc[n];
  return {
    circumference: C,
    angle(v) {
      const target = v * C;
      let lo = 0;
      let hi = n;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (acc[mid] < target) lo = mid;
        else hi = mid;
      }
      const f = (target - acc[lo]) / Math.max(1e-9, acc[hi] - acc[lo]);
      return ((lo + f) / n) * Math.PI * 2;
    },
  };
}

// ---------------------------------------------------------------------------
// Generic sweep along the centreline.
//   stations: ascending x positions
//   section(x, v, out): writes out[0] = offset along the centreline normal (up), out[1] = z
//   v runs around the section: 0 = back (−z), 0.25 = bottom, 0.5 = front (+z), 0.75 = top.
//   uRepeat/vRepeat scale the uvs (u = 0..1 over the part length, v = 0..1 around).
// ---------------------------------------------------------------------------
export function sweep(cl, { stations, nv, section, uRepeat = 1, vRepeat = 1, capStart = false, capEnd = false }) {
  const nu = stations.length - 1;
  const ring = nv + 1;
  const count = (nu + 1) * ring + (capStart ? ring + 1 : 0) + (capEnd ? ring + 1 : 0);
  const pos = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const idx = [];
  const f = {};
  const s = [0, 0];
  const x0 = stations[0];
  const x1 = stations[nu];
  let k = 0;
  for (let i = 0; i <= nu; i++) {
    const x = stations[i];
    cl.frame(x, f);
    for (let j = 0; j <= nv; j++) {
      const v = j / nv;
      section(x, v, s);
      pos[k * 3] = f.px + f.nx * s[0];
      pos[k * 3 + 1] = f.py + f.ny * s[0];
      pos[k * 3 + 2] = s[1];
      uvs[k * 2] = ((x - x0) / (x1 - x0)) * uRepeat;
      uvs[k * 2 + 1] = v * vRepeat;
      k++;
    }
  }
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const a = i * ring + j;
      const b = a + ring;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  // flat end caps with their own vertices (crisp edge, flat normal)
  const cap = (i, end) => {
    const x = stations[i];
    cl.frame(x, f);
    const c = k++;
    pos[c * 3] = f.px;
    pos[c * 3 + 1] = f.py;
    pos[c * 3 + 2] = 0;
    uvs[c * 2] = end ? uRepeat : 0;
    uvs[c * 2 + 1] = 0.5 * vRepeat;
    const base = k;
    for (let j = 0; j <= nv; j++) {
      const src = i * ring + j;
      pos[k * 3] = pos[src * 3];
      pos[k * 3 + 1] = pos[src * 3 + 1];
      pos[k * 3 + 2] = pos[src * 3 + 2];
      uvs[k * 2] = uvs[src * 2];
      uvs[k * 2 + 1] = uvs[src * 2 + 1];
      k++;
    }
    for (let j = 0; j < nv; j++) {
      if (end) idx.push(c, base + j + 1, base + j);
      else idx.push(c, base + j, base + j + 1);
    }
  };
  if (capStart) cap(0, false);
  if (capEnd) cap(nu, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Evenly spaced stations, optionally with extra density near the ends. */
export function stationsLinear(x0, x1, n) {
  const out = [];
  for (let i = 0; i <= n; i++) out.push(x0 + ((x1 - x0) * i) / n);
  return out;
}

// ---------------------------------------------------------------------------
// BLADE: real shinogi-zukuri cross-section swept along the curve.
// Per side (±z) three strips: hira (edge → shinogi ridge, convex niku), shinogi-ji
// (ridge → mune shoulder, flat and slightly thinner) and the iori-mune roof. Body and
// kissaki are separate grids so the yokote reads as a crisp crease. uv = (along, across):
// along 0 at the machi (habaki front) → 1 at the tip, across 0 at the edge → 1 at the mune ridge.
// ---------------------------------------------------------------------------
export function bladeGeometry(cl, o) {
  const {
    xRoot, // where the visible blade starts (habaki front)
    xHidden, // geometry starts inside the habaki
    xTip,
    width0, // mune → edge at the machi
    widthY, // at the yokote
    yokote, // fraction along the blade where the kissaki starts
    kasane0, // thickness at the shinogi, machi
    kasaneY,
    shinogi = 0.6, // ridge height as a fraction of the width, measured from the edge
    muneH = 0.09,
    tipDip = 0.22, // the mune line dips this fraction of widthY toward the point
    nBody = 80,
    nKissaki = 26,
    nHira = 8,
  } = o;
  const len = xTip - xRoot;
  const f = {};
  // section parameters at blade fraction s (may be < 0 inside the habaki)
  const P = { yM: 0, yE: 0, hs: 0, hm: 0, ts: 0, tm: 0 };
  function params(s) {
    const sy = yokote;
    if (s <= sy) {
      const q = Math.max(0, s) / sy;
      const w = width0 + (widthY - width0) * q;
      P.yM = w / 2;
      P.yE = -w / 2;
      P.ts = kasane0 + (kasaneY - kasane0) * q;
      P.hs = shinogi * w;
    } else {
      const t = Math.min(1, (s - sy) / (1 - sy));
      // fukura: the edge sweeps up to meet the (slightly dipping) mune line at the point
      const yM = widthY / 2 - tipDip * widthY * t * t;
      const wk = widthY * Math.pow(Math.max(0, 1 - Math.pow(t, 2.1)), 0.62);
      P.yM = yM;
      P.yE = yM - wk;
      // the kissaki is ground thinner than the body → crease at the yokote
      P.ts = kasaneY * (1 - 0.3 * t) * Math.pow(1 - t, 0.45);
      P.hs = (shinogi + (0.86 - shinogi) * t) * wk;
    }
    const w = P.yM - P.yE;
    P.hm = w * (1 - muneH);
    P.tm = P.ts * 0.7;
    return P;
  }
  // across-section profile: k ∈ [0, nHira + 4] → (y from edge, half thickness)
  const nSj = 4;
  const nAcross = nHira + nSj + 2; // hira + shinogi-ji + mune
  const strips = [
    { k0: 0, k1: nHira },
    { k0: nHira, k1: nHira + nSj },
    { k0: nHira + nSj, k1: nAcross },
  ];
  const prof = [0, 0];
  function profile(k, p) {
    const w = p.yM - p.yE;
    if (k <= nHira) {
      const a = k / nHira;
      const y = a * p.hs;
      // niku: convex hira, finite edge angle, meets the ridge tangentially
      prof[0] = y;
      prof[1] = (p.ts / 2) * (1 - Math.pow(1 - a, 1.8));
    } else if (k <= nHira + nSj) {
      // shinogi-ji: thins toward the mune with a slight crown, so its upper part faces
      // a little more skyward than the ridge (reads as light → grey like the reference)
      const a = (k - nHira) / nSj;
      prof[0] = p.hs + (p.hm - p.hs) * a;
      prof[1] = p.ts / 2 - (p.ts / 2 - p.tm / 2) * Math.pow(a, 1.7);
    } else {
      const a = (k - nHira - nSj) / 2;
      prof[0] = p.hm + (w - p.hm) * a;
      prof[1] = (p.tm / 2) * (1 - a * a * 0.15 - a * 0.85);
    }
    return prof;
  }

  const positions = [];
  const uvs = [];
  const index = [];
  function grid(s0, s1, nS) {
    for (const side of [1, -1]) {
      for (const st of strips) {
        const nk = st.k1 - st.k0;
        const base = positions.length / 3;
        for (let i = 0; i <= nS; i++) {
          // denser stations toward the point
          const a = i / nS;
          const s = s0 + (s1 - s0) * (s1 > yokote + 1e-6 ? 1 - Math.pow(1 - a, 1.35) : a);
          const x = xRoot + s * len;
          cl.frame(x, f);
          const p = params(s);
          const w = p.yM - p.yE;
          for (let k = st.k0; k <= st.k1; k++) {
            profile(k, p);
            const yy = p.yE + prof[0];
            positions.push(f.px + f.nx * yy, f.py + f.ny * yy, side * prof[1]);
            uvs.push(s, w > 1e-6 ? prof[0] / w : 0.5);
          }
        }
        const row = nk + 1;
        for (let i = 0; i < nS; i++) {
          for (let k = 0; k < nk; k++) {
            const a = base + i * row + k;
            const b = a + row;
            if (side > 0) index.push(a, b, a + 1, b, b + 1, a + 1);
            else index.push(a, a + 1, b, b, a + 1, b + 1);
          }
        }
      }
    }
  }
  const sHidden = (xHidden - xRoot) / len;
  grid(sHidden, yokote, nBody);
  grid(yokote, 1, nKissaki);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  g.userData.nAcross = nAcross;
  return g;
}

// ---------------------------------------------------------------------------
// TSUBA: oval iron plate with real openings (nakago-ana, kozuka/kogai hitsu-ana,
// sukashi motifs), extruded and bevelled, plus a raised rounded rim (mimi).
// Built in its own frame: plate in the y–z plane, thickness along x, centred at 0.
// ---------------------------------------------------------------------------
function ellipsePath(path, cx, cy, rx, ry, n, reverse = false) {
  for (let i = 0; i <= n; i++) {
    const a = ((reverse ? -i : i) / n) * Math.PI * 2;
    const x = cx + Math.cos(a) * rx;
    const y = cy + Math.sin(a) * ry;
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  }
}

function heartPath(cx, cy, s, rot) {
  // inome (boar's eye): heart-shaped opening pointing toward the centre
  const p = new THREE.Path();
  const c = Math.cos(rot);
  const sn = Math.sin(rot);
  const pts = [];
  const n = 14;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const hx = 16 * Math.pow(Math.sin(t), 3);
    const hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    const x = (hx / 17) * s;
    const y = (hy / 17) * s;
    pts.push([cx + x * c - y * sn, cy + x * sn + y * c]);
  }
  p.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) p.lineTo(pts[i][0], pts[i][1]);
  p.closePath();
  return p;
}

function crescentPath(cx, cy, r, flip) {
  // mikazuki (crescent moon) = outer disc minus an inner disc shifted toward the horns.
  // Outer r=1 at (0,0); inner r=0.85 at (0,0.55); they intersect at (±0.85, 0.527).
  const p = new THREE.Path();
  const sy = flip ? -1 : 1;
  const sx = 1.3;
  const n = 10;
  const a0 = Math.atan2(0.527, 0.85);
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 - ((Math.PI + 2 * a0) * i) / n; // right horn → bottom → left horn
    pts.push([Math.cos(a), Math.sin(a)]);
  }
  const b0 = Math.atan2(-0.023, -0.85);
  const b1 = Math.atan2(-0.023, 0.85) + Math.PI * 2;
  for (let i = 1; i < n; i++) {
    const a = b0 + ((b1 - b0) * i) / n; // inner arc back: left → bottom → right
    pts.push([Math.cos(a) * 0.85, 0.55 + Math.sin(a) * 0.85]);
  }
  pts.forEach(([x, y], i) => {
    const X = cx + x * r * sx;
    const Y = cy + y * r * sy;
    if (i === 0) p.moveTo(X, Y);
    else p.lineTo(X, Y);
  });
  p.closePath();
  return p;
}

export function tsubaGeometry({ ry = 13.8, rz = 12.4, thick = 1.7, rim = 0.62, quality = 'high' } = {}) {
  const hi = quality !== 'low';
  const shape = new THREE.Shape();
  // the plate is seen almost edge-on (a 3–4 px sliver at 1x): modest outline / hole resolution
  ellipsePath(shape, 0, 0, rz, ry, hi ? 44 : 28);
  // nakago-ana (tang slot): wedge, wider at the mune side (top)
  const nak = new THREE.Path();
  nak.moveTo(-0.55, -5.0);
  nak.lineTo(0.55, -5.0);
  nak.lineTo(1.25, 4.6);
  nak.quadraticCurveTo(0, 5.6, -1.25, 4.6);
  nak.closePath();
  shape.holes.push(nak);
  // kozuka hitsu-ana (half-moon) and kogai hitsu-ana (cloud-notched half-moon)
  const hitsu = (side) => {
    const p = new THREE.Path();
    const cx = side * 6.6;
    const n = 8;
    p.moveTo(cx, -3.6);
    for (let i = 0; i <= n; i++) {
      const a = -Math.PI / 2 + (Math.PI * i) / n;
      const r = side > 0 ? 1.0 + 0.12 * Math.cos(a * 6) * Math.cos(a) : 1.0;
      p.lineTo(cx + side * Math.cos(a) * 2.0 * r, Math.sin(a) * 3.6);
    }
    p.closePath();
    return p;
  };
  shape.holes.push(hitsu(-1), hitsu(1));
  // sukashi: crescent moons above and below, four inome hearts on the diagonals
  shape.holes.push(crescentPath(0, 9.6, 2.4, false));
  shape.holes.push(crescentPath(0, -9.6, 2.4, true));
  for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const cx = sx * 5.9;
    const cy = sy * 8.1;
    const rot = Math.atan2(-cx, cy); // heart point (−y) toward the centre
    shape.holes.push(heartPath(cx, cy, 1.55, rot));
  }
  const plate = new THREE.ExtrudeGeometry(shape, {
    depth: thick,
    bevelEnabled: true,
    bevelThickness: 0.22,
    bevelSize: 0.22,
    bevelSegments: 1,
    curveSegments: hi ? 4 : 3,
  });
  plate.translate(0, 0, -thick / 2);
  // shape (x, y) → model (z, y); extrusion → model x
  plate.rotateY(Math.PI / 2);

  // mimi: raised rounded rim slightly thicker than the plate
  class Oval extends THREE.Curve {
    getPoint(t, out = new THREE.Vector3()) {
      const a = t * Math.PI * 2;
      return out.set(0, Math.sin(a) * (ry - rim * 0.55), Math.cos(a) * (rz - rim * 0.55));
    }
  }
  const rimGeo = new THREE.TubeGeometry(new Oval(), hi ? 48 : 32, rim + thick * 0.18, hi ? 6 : 5, true);
  rimGeo.scale(1.18, 1, 1); // a touch thicker across the plate than in the radial direction
  return { plate, rim: rimGeo };
}
