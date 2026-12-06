// Procedural bristle-brush geometry. Pure JS, no DOM: runs in Node (build-time SVG
// generation) and in the browser (canvas textures for the WebGL enso / title).

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function noise1(seed) {
  const r = rng(seed);
  const tbl = new Float32Array(512);
  for (let i = 0; i < 512; i++) tbl[i] = r();
  return (x) => {
    const i = Math.floor(x);
    const f = x - i;
    const u = f * f * (3 - 2 * f);
    const a = tbl[i & 511];
    const b = tbl[(i + 1) & 511];
    return a + (b - a) * u;
  };
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Build a bristle-brush stroke along a centerline.
 * @param {(t:number)=>[number,number]} path   centerline, t in 0..1
 * @param {object} o
 *   width      max stroke width
 *   profile    (t)=>0..1 pressure profile
 *   bristles   bristle count
 *   steps      samples along the stroke
 *   dryStart   t where the brush begins running dry
 *   dryAmount  0..1 how dry it gets at the end
 *   seed
 * @returns {Array<{pts:number[][], alpha:number}>} ribbon polygons (closed)
 */
export function bristleStroke(path, o) {
  const {
    width = 10,
    profile = (t) => smooth(0, 0.08, t) * (1 - 0.6 * smooth(0.5, 1, t)),
    bristles = 24,
    steps = 56,
    dryStart = 0.45,
    dryAmount = 0.75,
    seed = 1,
    roughness = 0.18,
  } = o;
  const r = rng(seed);
  const nGap = noise1(seed * 7 + 3);
  const nEdge = noise1(seed * 13 + 5);

  // centerline + normals
  const C = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const [x, y] = path(t);
    C.push([x, y, t]);
  }
  const N = C.map((p, i) => {
    const a = C[Math.max(0, i - 1)];
    const b = C[Math.min(C.length - 1, i + 1)];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    return [-dy / l, dx / l];
  });

  const out = [];
  for (let b = 0; b < bristles; b++) {
    const off = -1 + (2 * (b + 0.5)) / bristles + (r() - 0.5) * (1.4 / bristles);
    const load = 0.55 + 0.45 * r(); // ink load
    const freq = 3 + r() * 9;
    const phase = r() * 100;
    const bw = (2.1 / bristles) * (0.8 + 0.5 * r());
    const edgeBias = Math.abs(off); // outer bristles dry first
    let seg = null;
    for (let i = 0; i <= steps; i++) {
      const [x, y, t] = C[i];
      const p = profile(t);
      if (p <= 0.002) {
        if (seg) out.push(close(seg, load)), (seg = null);
        continue;
      }
      const dry = smooth(dryStart, 1, t) * dryAmount + edgeBias * 0.25 * smooth(dryStart * 0.6, 1, t);
      const ink = nGap(phase + t * freq) * load + (1 - dry) * 0.65;
      // outermost bristles fall off where pressure is low (taper)
      const inside = Math.abs(off) <= p * 1.02 + 0.02;
      const on = ink > 0.62 && inside;
      if (!on) {
        if (seg) out.push(close(seg, load)), (seg = null);
        continue;
      }
      const w = width * 0.5;
      const jitter = (nEdge(phase * 3 + t * 20) - 0.5) * roughness * (1 + edgeBias);
      const o2 = off * p * w + jitter * w * 0.25;
      const half = bw * w * (0.6 + 0.6 * p);
      const [nx, ny] = N[i];
      const cx = x + nx * o2;
      const cy = y + ny * o2;
      if (!seg) seg = { l: [], r: [] };
      seg.l.push([cx + nx * half, cy + ny * half]);
      seg.r.push([cx - nx * half, cy - ny * half]);
    }
    if (seg) out.push(close(seg, load));
  }
  return out.filter(Boolean);

  function close(seg, load) {
    if (seg.l.length < 2) return null;
    return { pts: seg.l.concat(seg.r.reverse()), alpha: Math.min(1, 0.65 + load * 0.4) };
  }
}

/** Enso arc helper: angles in degrees, screen space (y down). */
export function ensoPath({ cx, cy, r, start = -45, sweep = -255, wobble = 0.03, seed = 3 }) {
  const n = noise1(seed);
  return (t) => {
    const a = ((start + sweep * t) * Math.PI) / 180;
    const rr = r * (1 + (n(t * 6) - 0.5) * 2 * wobble);
    return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr];
  };
}

export function polysToSvgPath(polys, precision = 1) {
  const f = (v) => +v.toFixed(precision);
  return polys.map((p) => 'M' + p.pts.map(([x, y]) => f(x) + ' ' + f(y)).join('L') + 'Z');
}

/** Small splatter droplets near a path. */
export function splatter(path, { count = 12, spread = 8, size = [0.4, 1.6], seed = 9 }) {
  const r = rng(seed);
  const out = [];
  for (let i = 0; i < count; i++) {
    const [x, y] = path(r());
    const a = r() * Math.PI * 2;
    const d = spread * (0.3 + r());
    out.push([x + Math.cos(a) * d, y + Math.sin(a) * d, size[0] + (size[1] - size[0]) * r() ** 2]);
  }
  return out;
}
