// Procedural katana textures, generated at runtime as DataTextures (no image files).
// All maps are written as explicit RGBA bytes (alpha 255). Colour maps are sRGB,
// normal / roughness / metalness maps are linear. Heights are in model px (reference px).
//
// Sizes follow the on-screen footprint (1 ref px ≈ 2.6 device px at 2560 CSS × DPR 1.5):
// detail that matters at that scale is baked SUPERSAMPLED (ss × ss samples per texel, colour
// averaged in linear light like the GPU's own filtering) instead of shipping 4–16× larger maps.
import * as THREE from 'three';
import { rng } from '../shared/brush.js';
import { makeNoise2, fbm2 } from '../shared/noise.js';

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;

export const TEX_ANISOTROPY = 4;

export function dataTexture(data, w, h, { srgb = false, repeat = false } = {}) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = TEX_ANISOTROPY;
  t.needsUpdate = true;
  return t;
}

/** Height field (model px) → tangent-space normal map (x along u, y along v). */
export function heightToNormal(H, w, h, texelU, texelV, wrapU = false, wrapV = true) {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const yu = wrapV ? (y - 1 + h) % h : Math.max(0, y - 1);
    const yd = wrapV ? (y + 1) % h : Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const xl = wrapU ? (x - 1 + w) % w : Math.max(0, x - 1);
      const xr = wrapU ? (x + 1) % w : Math.min(w - 1, x + 1);
      const sx = (H[y * w + xr] - H[y * w + xl]) / (2 * texelU);
      const sy = (H[yd * w + x] - H[yu * w + x]) / (2 * texelV);
      const l = Math.hypot(sx, sy, 1);
      const i = (y * w + x) * 4;
      out[i] = (-sx / l * 0.5 + 0.5) * 255;
      out[i + 1] = (-sy / l * 0.5 + 0.5) * 255;
      out[i + 2] = (1 / l * 0.5 + 0.5) * 255;
      out[i + 3] = 255;
    }
  }
  return out;
}

// sRGB byte value (0..255, fractional ok) ↔ linear light, via a LUT (fast in the bake loops)
const LIN = new Float32Array(1025);
for (let i = 0; i <= 1024; i++) {
  const c = i / 1024;
  LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
const toLin = (v) => LIN[v <= 0 ? 0 : v >= 255 ? 1024 : (v * 4.0157) | 0];
const toSrgb8 = (l) => (l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055) * 255;

/**
 * Supersampled bake. fn(u, v, o) gets texture coordinates in [0,1)² and writes
 * o[0] height (model px), o[1..3] sRGB colour 0..255, o[4] roughness, o[5] metalness.
 * Each of the w×h texels is the box average of ss×ss samples.
 */
function bake(w, h, ss, fn) {
  const W = w * ss;
  const HH = h * ss;
  const acc = new Float32Array(w * h * 6);
  const o = [0, 0, 0, 0, 0, 0];
  for (let j = 0; j < HH; j++) {
    const v = (j + 0.5) / HH;
    const row = ((j / ss) | 0) * w;
    for (let i = 0; i < W; i++) {
      fn((i + 0.5) / W, v, o);
      const k = (row + ((i / ss) | 0)) * 6;
      acc[k] += o[0];
      acc[k + 1] += toLin(o[1]);
      acc[k + 2] += toLin(o[2]);
      acc[k + 3] += toLin(o[3]);
      acc[k + 4] += o[4];
      acc[k + 5] += o[5];
    }
  }
  const n = 1 / (ss * ss);
  const H = new Float32Array(w * h);
  const col = new Uint8Array(w * h * 4);
  const orm = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const k = i * 6;
    H[i] = acc[k] * n;
    put(col, i * 4, toSrgb8(acc[k + 1] * n), toSrgb8(acc[k + 2] * n), toSrgb8(acc[k + 3] * n));
    put(orm, i * 4, 255, acc[k + 4] * n * 255, acc[k + 5] * n * 255);
  }
  return { H, col, orm };
}

function put(arr, i, r, g, b) {
  arr[i] = r < 0 ? 0 : r > 255 ? 255 : r;
  arr[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
  arr[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  arr[i + 3] = 255;
}

// Jittered-grid nearest-feature lookup (samegawa nodules, speckles, tsuchime dimples).
function makeCells(seed, cols, rows) {
  const r = rng(seed);
  const pts = new Float32Array(cols * rows * 3);
  for (let i = 0; i < cols * rows; i++) {
    pts[i * 3] = 0.2 + r() * 0.6;
    pts[i * 3 + 1] = 0.2 + r() * 0.6;
    pts[i * 3 + 2] = r();
  }
  // returns [distance in cell units, cell random]
  const res = [0, 0];
  return (x, y) => {
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    let best = 9;
    let rv = 0;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const gx = cx + i;
        const gy = cy + j;
        const k = (((gy % rows) + rows) % rows) * cols + (((gx % cols) + cols) % cols);
        const dx = gx + pts[k * 3] - x;
        const dy = gy + pts[k * 3 + 1] - y;
        const d = dx * dx + dy * dy;
        if (d < best) {
          best = d;
          rv = pts[k * 3 + 2];
        }
      }
    }
    res[0] = Math.sqrt(best);
    res[1] = rv;
    return res;
  };
}

// ---------------------------------------------------------------------------
// MENUKI relief: a spray of three sakura blossoms on a branch, in [-1,1]².
// Returns height 0..1 (0 outside the ornament).
// ---------------------------------------------------------------------------
const BLOSSOMS = [[-0.55, 0.1, 0.5], [0.02, -0.12, 0.56], [0.58, 0.12, 0.48]];
function menukiRelief(x, y) {
  let h = 0;
  for (const [cx, cy, R] of BLOSSOMS) {
    const dx = (x - cx) * 1.0;
    const dy = (y - cy) * 1.6; // blossoms are foreshortened across the handle
    const r = Math.hypot(dx, dy);
    const a = Math.atan2(dy, dx);
    // five notched petals
    const pet = R * (0.72 + 0.28 * Math.abs(Math.cos(a * 2.5))) * (1 - 0.12 * Math.pow(Math.abs(Math.sin(a * 5)), 8));
    if (r < pet) {
      const t = r / pet;
      let ph = 0.55 + 0.45 * Math.sqrt(1 - t * t);
      ph -= 0.3 * (1 - smooth(0.0, 0.25, Math.abs(Math.sin(a * 2.5)))) * smooth(0.3, 0.9, t); // petal parting
      if (t < 0.25) ph = 0.8 + 0.25 * (1 - t / 0.25); // stamen boss
      h = Math.max(h, ph);
    }
  }
  return h;
}

// ---------------------------------------------------------------------------
// TSUKA-ITO: hishimaki wrap read the way the reference paints it at 1x — dark navy cords with a
// single row of white samegawa diamonds in the upper part of the visible face (crossing knots
// between them on the band centre line), a solid dark lower third, and a sparse speckled fade-in
// toward the lacquer.
//   len: wrap length (px), circ: circumference (px). u along, v around:
//   v = 0 back, 0.25 bottom, 0.5 front, 0.75 top (matches the sweep).
//   cordHalf: cord half width at the crossings (fraction of the pitch);
//   bandC / bandH: the window band's centre above the front centre line and its half height (arc px);
//   fade: length (px) over which the windows emerge, nodule by nodule.
// Also returns the window centres (u, px) so a menuki can be centred in one.
// ---------------------------------------------------------------------------
// The visible marks follow the reference's hishimaki as painted: a row of crisp white X /
// bow-tie marks (one per pitch) on the upper face. Each mark is a tall lens-shaped core plus
// two upper arms that reach armReach × pitch out at markTop (a dark notch is left between
// neighbours' arm tips) and a grey half-tone bridge at mid height; between marks that leaves two dark
// crossing knots (above and below the bridge), and everything below markBottom is solid cord. Distances in px on the wrap surface
// (u along the handle, s around it; centre bandC px above the front centre line).
export function makeWrapMaps({ w = 256, h = 128, ss = 2, len, circ, diamonds = 10, cordHalf = 0.19, bandC = 0.9, bandH = 3.2, markTop = 3.3, markBottom = 2.9, armHalf = 0.75, armReach = 0.5, coreHalf = 1.2, fade = 17, menuki = [], seed = 11 }) {
  const p = len / diamonds;
  const lim = 0.5 - cordHalf; // window half extent in lattice units
  const k = (lim * p) / bandH; // cord slope: a diamond spans ±bandH around the band centre
  const kn = Math.hypot(1, k);
  const cordH = 0.5;
  const n2 = makeNoise2(seed);
  const nod = makeCells(seed + 3, 97, 61);
  const spk = makeCells(seed + 7, 83, 47);
  const { H, col, orm } = bake(w, h, ss, (U, V, o) => {
    const u = U * len;
    const s = V * circ;
    const ds = s - circ / 2; // + toward the top
    const dd = ds - bandC;
    const a = (u - k * dd) / p;
    const b = (u + k * dd) / p;
    // X mark: signed distance (px, > 0 inside) to the nearest mark of this pitch cell
    const xl = u - (Math.floor(u / p) + 0.5) * p;
    const yb = dd >= 0 ? markTop : markBottom;
    const vy = Math.min(markTop - dd, dd + markBottom); // vertical bound
    const m = markTop / (armReach * p); // upper arms end armReach × pitch from the centre (top edge)
    const ml = Math.hypot(1, m);
    // upper arms only (the lower half of the mark is the narrowing core); a faint mid-height
    // bridge joins neighbouring marks between their two dark crossing knots
    const arm = dd > 0 ? armHalf - Math.min(Math.abs(dd - m * xl), Math.abs(dd + m * xl)) / ml : -1;
    const core = coreHalf * Math.max(0, 1 - (dd / yb) * (dd / yb)) - Math.abs(xl);
    const bridge = 0.45 - Math.abs(dd + 0.15);
    const win = Math.min(vy, Math.max(arm, core, bridge));
    const dim = bridge > Math.max(arm, core) ? 0.55 : 1; // the bridge is a grey half-tone
    const band = 1 - smooth(bandH * 0.9, bandH * 1.5, Math.abs(dd)); // the upper face (windows' rows)
    // emerging windows near the lacquer: nodules appear one by one along the first diamonds
    const emerge = smooth(fade * 0.3, fade, u);
    const fib = n2(u * 9.0, s * 9.0);
    if (win > 0) {
      const c = nod(u / 0.55, s / 0.55);
      if (emerge >= 1 || c[1] < emerge * 1.15 - 0.1) {
        const ao = smooth(0.0, 0.3, win);
        const nd = Math.max(0, 1 - (c[0] / 0.42) * (c[0] / 0.42));
        let height = -0.1 + 0.1 * Math.sqrt(nd);
        const lum = mix(212, 246, 0.25 + 0.75 * Math.sqrt(nd)) * mix(0.7, 1, ao) * dim;
        let cr = lum * 0.965;
        let cg = lum * 0.98;
        let cb = lum;
        let rough = 0.48 - 0.1 * nd;
        let metal = 0;
        // menuki under the wrap, showing through this window
        for (const m of menuki) {
          const mx = (u - m.u) / (m.len / 2);
          const my = (s - m.s) / (m.hgt / 2);
          if (Math.abs(mx) < 1 && Math.abs(my) < 1) {
            const mh = menukiRelief(mx, my);
            if (mh > 0.02) {
              height = -0.04 + 0.2 * mh;
              const cav = 0.4 + 0.6 * smooth(0.15, 0.85, mh); // dark recesses so the petals read
              const l2 = 232 * cav * mix(0.75, 1, ao);
              cr = l2 * 0.975;
              cg = l2 * 0.985;
              cb = l2;
              rough = 0.34 + 0.25 * (1 - cav);
              metal = 0.5;
            }
          }
        }
        o[0] = height;
        o[1] = cr;
        o[2] = cg;
        o[3] = cb;
        o[4] = rough;
        o[5] = metal;
        return;
      }
    }
    // cord: dark navy silk. Inside the band the two cord layers cross between the windows
    // (the top one bulges); elsewhere the folded cords lie side by side as a solid dark surface.
    const da = Math.abs(a - Math.round(a));
    const db = Math.abs(b - Math.round(b));
    const onA = da < db;
    const dc = onA ? da : db;
    const prof = Math.pow(Math.max(0, 1 - (dc / 0.5) * (dc / 0.5)), 0.35);
    const along = onA ? (k * u + ds) / kn : (-k * u + ds) / kn;
    const rib = 0.5 + 0.5 * Math.cos((along / 0.34) * Math.PI * 2 + (onA ? a : b) * 9.0);
    const cross = Math.max(0, 1 - Math.max(da, db) / 0.35) * band; // crossing knot
    // hineri: the cord edge folded toward the window catches a faint (still dark) highlight
    const fold = win > -0.6 && win <= 0 ? Math.exp(-(((win + 0.22) / 0.16) ** 2)) * band * emerge : 0;
    o[0] = cordH * mix(0.8, prof, band) + 0.12 * cross + 0.04 * rib + 0.02 * fib + 0.04 * fold;
    const shade = 0.82 + 0.12 * mix(0.8, prof, band) + 0.1 * rib + 0.12 * (fib - 0.5) - 0.12 * cross;
    let cr = mix(21 * shade, 58, fold * 0.3);
    let cg = mix(29 * shade, 68, fold * 0.3);
    let cb = mix(52 * shade, 92, fold * 0.3);
    // sparse pale speckles in the fade-in zone (the reference's dotted start of the wrap)
    if (emerge < 1) {
      const c = spk(u / 0.75, s / 0.75);
      const dens = 0.6 * smooth(0, fade * 0.6, u) * (1 - emerge) * band;
      if (c[1] < dens && c[0] < 0.3) {
        const t = 1 - c[0] / 0.3;
        cr = mix(cr, 168, t);
        cg = mix(cg, 176, t);
        cb = mix(cb, 192, t);
      }
    }
    o[1] = cr;
    o[2] = cg;
    o[3] = cb;
    o[4] = 0.66 - 0.08 * rib;
    o[5] = 0;
  });
  const nrm = heightToNormal(H, w, h, len / w, circ / h, false, true);
  const windows = [];
  for (let i = 0; i < diamonds; i++) windows.push((i + 0.5) * p);
  return {
    map: dataTexture(col, w, h, { srgb: true }),
    normalMap: dataTexture(nrm, w, h),
    ormMap: dataTexture(orm, w, h),
    pitch: p,
    windows,
  };
}

// ---------------------------------------------------------------------------
// LACQUER (urushi) section with raden (mother-of-pearl) inlaid dots.
//   dots: [{ u, s, ru, rs, crescent }] in px.
// ---------------------------------------------------------------------------
export function makeLacquerMaps({ w = 256, h = 128, ss = 2, len, circ, dots = [], seed = 5 }) {
  const n2 = makeNoise2(seed);
  const { H, col, orm } = bake(w, h, ss, (U, V, o) => {
    const u = U * len;
    const s = V * circ;
    const deep = fbm2(n2, u * 0.12, s * 0.2, 3);
    // deep navy urushi with a faint polished depth variation
    let r = 13 * (0.9 + 0.2 * deep);
    let g = 31 * (0.9 + 0.2 * deep);
    let b = 66 * (0.92 + 0.18 * deep);
    let hgt = 0;
    let rough = 0.24 + 0.05 * deep;
    for (const d of dots) {
      const dx = (u - d.u) / d.ru;
      const dy = (s - d.s) / d.rs;
      let q = dx * dx + dy * dy;
      if (q > 1.3) continue;
      if (d.crescent) {
        const ex = (u - d.u + d.ru * 0.55) / (d.ru * 0.95);
        const ey = (s - d.s) / (d.rs * 0.85);
        if (ex * ex + ey * ey < 1) q = 2; // carve the inner disc out → crescent moon
      }
      if (q < 1.3) {
        const inside = 1 - smooth(0.7, 1.0, q);
        // nacre: soft blue-grey with a faint shimmer (inlaid under the lacquer, never paper-white)
        const sh = n2(u * 6 + d.u, s * 6);
        r = mix(r, 150 + 16 * sh, inside);
        g = mix(g, 162 + 12 * sh, inside);
        b = mix(b, 186 + 10 * sh, inside);
        hgt = Math.max(hgt, 0.04 * inside);
        rough = mix(rough, 0.3, inside);
      }
    }
    o[0] = hgt;
    o[1] = r;
    o[2] = g;
    o[3] = b;
    o[4] = rough;
    o[5] = 0;
  });
  const nrm = heightToNormal(H, w, h, len / w, circ / h, false, true);
  return { map: dataTexture(col, w, h, { srgb: true }), normalMap: dataTexture(nrm, w, h), ormMap: dataTexture(orm, w, h) };
}

// ---------------------------------------------------------------------------
// ENGRAVED SILVER (fuchi / kashira): bright polished silver with karakusa scrolls CUT into it as
// fine dark grooves (ibushi-darkened), groove + bead line at each end.
// Drawn on a canvas in part-px space (ss× oversampled), read back as ALPHA.
//   u along the part (0..1), v around (the texture repeats around the circumference).
// ---------------------------------------------------------------------------
export function makeEngraveMaps({ w = 64, h = 128, ss = 2, seed = 3, lenPx = 11.5, circPx = 17 } = {}) {
  const W = w * ss;
  const HH = h * ss;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = HH;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.scale(W / lenPx, HH / circPx); // draw in model px
  ctx.strokeStyle = '#fff';
  ctx.fillStyle = '#fff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const r = rng(seed);
  // end grooves and a dotted bead line next to each
  ctx.lineWidth = 0.34;
  for (const x of [0.9, lenPx - 0.9]) {
    ctx.beginPath();
    ctx.moveTo(x, -1);
    ctx.lineTo(x, circPx + 1);
    ctx.stroke();
  }
  for (const x of [0.38, lenPx - 0.38]) {
    for (let v = 0; v < circPx; v += 0.6) {
      ctx.beginPath();
      ctx.arc(x, v, 0.12, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const scroll = (cx, cy, R, dir, rot) => {
    ctx.beginPath();
    const turns = 1.1;
    for (let t = 0; t <= 1.0001; t += 0.025) {
      const a = rot + dir * t * turns * Math.PI * 2;
      const rr = R * (1 - t * 0.8);
      const x = cx + Math.cos(a) * rr;
      const y = cy + Math.sin(a) * rr;
      if (t === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.lineWidth = 0.3;
    ctx.stroke();
    // leaf outlines budding from the outer whorl
    for (let L = 0; L < 2; L++) {
      const t = 0.1 + L * 0.25;
      const a = rot + dir * t * turns * Math.PI * 2;
      const rr = R * (1 - t * 0.8);
      ctx.save();
      ctx.translate(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      ctx.rotate(a + dir * 0.9);
      ctx.beginPath();
      ctx.ellipse(0.6, 0, 0.65 + r() * 0.15, 0.28, 0, 0, Math.PI * 2);
      ctx.lineWidth = 0.22;
      ctx.stroke();
      ctx.restore();
    }
  };
  // staggered scrolls on a vine, tiled around (draw ±circPx copies for a seamless wrap)
  const rows = 4;
  for (const off of [-circPx, 0, circPx]) {
    ctx.beginPath();
    for (let v = -0.5; v <= circPx + 0.5; v += 0.2) {
      const x = lenPx / 2 + 1.6 * Math.sin((v / circPx) * rows * Math.PI);
      if (v === -0.5) ctx.moveTo(x, v + off);
      else ctx.lineTo(x, v + off);
    }
    ctx.lineWidth = 0.3;
    ctx.stroke();
    for (let n = 0; n < rows; n++) {
      const cy = ((n + 0.5) / rows) * circPx + off;
      const side = n % 2 ? 1 : -1;
      scroll(lenPx / 2 + side * 2.2, cy, 1.5, side, n * 1.7);
    }
  }
  const img = ctx.getImageData(0, 0, W, HH).data;
  const G = new Float32Array(w * h); // groove coverage per texel
  for (let y = 0; y < HH; y++) {
    const row = ((y / ss) | 0) * w;
    for (let x = 0; x < W; x++) G[row + ((x / ss) | 0)] += img[(y * W + x) * 4 + 3] / 255;
  }
  const n2 = makeNoise2(seed + 9);
  const H = new Float32Array(w * h);
  const col = new Uint8Array(w * h * 4);
  const orm = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const g = G[i] / (ss * ss);
      const st = n2(x * 0.7, y * 0.7);
      H[i] = -0.08 * g + 0.006 * st;
      // polished ground stays bright; the cut lines are darkened (ibushi) and rougher
      const l = mix(238, 58, Math.pow(g, 0.85)) * (0.95 + 0.07 * st);
      put(col, i * 4, l * 0.99, l * 0.995, l);
      put(orm, i * 4, 255, mix(0.34, 0.72, g) * 255, mix(0.8, 0.3, g) * 255);
    }
  }
  const nrm = heightToNormal(H, w, h, lenPx / w, circPx / h, false, true);
  return { map: dataTexture(col, w, h, { srgb: true, repeat: true }), normalMap: dataTexture(nrm, w, h, { repeat: true }), ormMap: dataTexture(orm, w, h, { repeat: true }) };
}

// ---------------------------------------------------------------------------
// HABAKI: dark silver collar — seigaiha (overlapping wave fans) engraving over a mottled,
// partly patinated ground (dark recesses, silver flecks), border grooves at both ends.
// ---------------------------------------------------------------------------
export function makeHabakiMaps({ w = 128, h = 128, ss = 2, seed = 21, lenPx = 17, circPx = 26, R = 2.3 } = {}) {
  const n2 = makeNoise2(seed);
  const dy = R * 0.5; // row spacing
  // keep the pattern seamless around: an integer number of rows
  const nRows = Math.round(circPx / dy);
  const rowH = circPx / nRows;
  const { H, col, orm } = bake(w, h, ss, (u, v, o) => {
    const up = u * lenPx;
    const vp = v * circPx;
    // visible fan = the containing circle with the lowest centre (drawn last)
    let best = 1e9;
    let dist = 2;
    const j0 = Math.floor(vp / rowH);
    for (let j = j0 - 1; j <= j0 + 3; j++) {
      const cy = j * rowH;
      const ox = (((j % 2) + 2) % 2) * R;
      const i0 = Math.round((up - ox) / (2 * R));
      for (let i = i0 - 1; i <= i0 + 1; i++) {
        const cx = i * 2 * R + ox;
        const d = Math.hypot(up - cx, vp - cy) / R;
        if (d < 1 && cy < best) {
          best = cy;
          dist = d;
        }
      }
    }
    const ring = Math.abs(((dist * 2.2) % 1) - 0.5) * 2; // 1 on the ring lines
    const groove = Math.pow(clamp01((ring - 0.55) / 0.45), 1.3) + Math.pow(clamp01((dist - 0.78) / 0.22), 1.3);
    const border = Math.max(1 - smooth(0.0, 0.06, Math.abs(u - 0.05)), 1 - smooth(0.0, 0.05, Math.abs(u - 0.96)));
    // patina: soft dark blotches at ~2–3 px (the reference's mottled grey-black collar)
    const pat = fbm2(n2, up * 0.42 + 3.1, vp * 0.42, 3);
    const blot = 1 - smooth(0.36, 0.5, pat);
    const cav = clamp01(Math.max(groove * 0.85, border, blot * 0.95));
    o[0] = -0.07 * cav;
    const l = mix(232, 34, Math.pow(cav, 0.75)) * (0.9 + 0.16 * n2(up * 3, vp * 3));
    o[1] = l * 0.985;
    o[2] = l * 0.99;
    o[3] = l;
    o[4] = 0.36 + 0.34 * cav;
    o[5] = mix(0.9, 0.35, cav);
  });
  const nrm = heightToNormal(H, w, h, lenPx / w, circPx / h, false, true);
  return { map: dataTexture(col, w, h, { srgb: true, repeat: true }), normalMap: dataTexture(nrm, w, h, { repeat: true }), ormMap: dataTexture(orm, w, h, { repeat: true }) };
}

// ---------------------------------------------------------------------------
// TSUBA IRON: tsuchime (hammered) dimples + fine ishime grain, near-black cool patina.
// Tile ≈ 6 px; repeat it via texture.repeat (rim uvs are pre-scaled to the same tile).
// ---------------------------------------------------------------------------
export function makeIronMaps({ w = 64, h = 64, ss = 2, seed = 31, tilePx = 6 } = {}) {
  const cells = makeCells(seed, 6, 6);
  const n2 = makeNoise2(seed + 1);
  const { H, col, orm } = bake(w, h, ss, (u, v, o) => {
    const c = cells(u * 6, v * 6);
    const dimple = -0.07 * Math.max(0, 1 - c[0] * c[0] * 1.8);
    // ishime: fine stone-like grain, tileable via wrapped noise lookups
    const g = n2(((u * w * 4) % (w * 4)) * 0.25, ((v * h * 4) % (h * 4)) * 0.25);
    o[0] = dimple + 0.01 * g;
    const l = (27 + 12 * g + 8 * c[1]) * (1 + dimple * 2.5);
    o[1] = l * 0.94;
    o[2] = l * 0.98;
    o[3] = l * 1.1;
    o[4] = 0.5 + 0.12 * g;
    o[5] = 0.55;
  });
  const nrm = heightToNormal(H, w, h, tilePx / w, tilePx / h, true, true);
  return { map: dataTexture(col, w, h, { srgb: true, repeat: true }), normalMap: dataTexture(nrm, w, h, { repeat: true }), ormMap: dataTexture(orm, w, h, { repeat: true }) };
}

// ---------------------------------------------------------------------------
// BLADE: hamon (temper line) + polish zones. u along (0 machi → 1 tip), v across
// (0 edge → 1 mune ridge). Colour map (sRGB) + roughness/metalness map.
//   kissaki (u > yokote): pale boshi polish across the whole width (no dark shinogi-ji past the
//   yokote), a short dark hook on the ha side of the yokote, a matte grey mune (no halo).
// ---------------------------------------------------------------------------
export function makeBladeMaps({ w = 512, h = 64, ss = 1, yokote = 0.876, shinogi = 0.6, seed = 41 } = {}) {
  const n2 = makeNoise2(seed);
  const r = rng(seed);
  // nie: scattered martensite crystals along the habuchi (sparkle points on the output grid)
  const sparkle = new Float32Array(w * h);
  for (let n = 0; n < w * 3; n++) {
    const x = Math.floor(r() * w);
    const y = Math.floor(r() * h);
    sparkle[y * w + x] = 0.5 + r() * 0.5;
  }
  const hamonV = (u) => {
    // notare base with gunome undulation; straight yakidashi at the machi
    let v = 0.3 + 0.055 * Math.sin(u * 31 + 0.7) + 0.03 * Math.sin(u * 77 + 1.9) + 0.035 * (fbm2(n2, u * 14, 3.3, 3) - 0.5);
    v = mix(0.22, v, smooth(0.0, 0.08, u));
    // boshi: in the kissaki the hamon runs parallel to the fukura and turns back near the point
    if (u > yokote) v = mix(v, 0.34, smooth(yokote, yokote + 0.04, u));
    return v;
  };
  const hookW = 0.0055; // ≈ 0.45 ref px along the blade
  const { col, orm } = bake(w, h, ss, (u, v, o) => {
    const xi = Math.min(w - 1, (u * w) | 0);
    const yi = Math.min(h - 1, (v * h) | 0);
    const hv = hamonV(u);
    const d = v - hv; // < 0 inside the hardened edge zone
    // habuchi: soft misty boundary (nioi) with ashi streaks toward the edge
    const ashi = Math.pow(Math.abs(Math.sin(u * 160 + 2.0 * n2(u * 40, 1.0))), 30) * (1 - smooth(-0.14, -0.02, d)) * smooth(-0.2, -0.08, d);
    const inHamon = 1 - smooth(-0.025, 0.02, d);
    const nioi = Math.exp(-((d + 0.004) * (d + 0.004)) / 0.0005);
    const nie = sparkle[yi * w + xi] * Math.exp(-(d * d) / 0.002);
    // jihada: faint itame (wood-grain) forging pattern in the body steel
    const ji = fbm2(n2, u * 60 + 4 * n2(u * 8, v * 3), v * 7, 3);
    const kis = smooth(yokote, yokote + 0.012, u); // past the yokote
    let lum;
    let rough;
    let metal;
    if (v > 1 - 0.09) {
      // mune: satin grey, never brighter than the paper behind it
      lum = 196;
      rough = 0.3;
      metal = 0.85;
    } else if (v > shinogi) {
      // shinogi-ji: burnished (migaki) → darker, glassier mirror; pale boshi polish in the kissaki
      lum = mix(210 + 6 * ji, 236, kis);
      rough = mix(0.045, 0.17, kis);
      metal = mix(1, 0.7, kis);
    } else {
      lum = mix(226 + 8 * ji, 238, kis);
      rough = mix(0.07 + 0.02 * ji, 0.15, kis);
      metal = mix(1, 0.75, kis);
    }
    // hardened edge zone: frosty white, rougher, partly dielectric (hazuya polish)
    const hz = Math.max(inHamon, ashi * 0.6);
    lum = mix(lum, 246, hz * 0.92);
    rough = mix(rough, 0.3, hz);
    metal = mix(metal, 0.55, hz);
    lum += 10 * nioi + 14 * nie;
    rough = mix(rough, 0.22, Math.min(1, nioi * 0.8));
    // the ground edge (ha) itself catches a hair-line of light
    const edge = 1 - smooth(0.0, 0.03, v);
    lum = mix(lum, 250, edge * 0.6);
    // yokote hook: a short dark accent on the ha side of the yokote line
    const yk = Math.exp(-((u - yokote) * (u - yokote)) / (hookW * hookW)) * smooth(0.12, 0.3, v) * (1 - smooth(shinogi - 0.02, shinogi + 0.08, v));
    lum = mix(lum, 96, yk * 0.85);
    rough = mix(rough, 0.45, yk);
    metal = mix(metal, 0.4, yk);
    o[0] = 0;
    o[1] = lum * 0.965;
    o[2] = lum * 0.98;
    o[3] = lum;
    o[4] = rough;
    o[5] = metal;
  });
  return { map: dataTexture(col, w, h, { srgb: true }), ormMap: dataTexture(orm, w, h) };
}
