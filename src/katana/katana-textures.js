// Procedural katana textures, generated at runtime as DataTextures (no image files).
// All maps are written as explicit RGBA bytes (alpha 255). Colour maps are sRGB,
// normal / roughness / metalness maps are linear. Heights are in model px (reference px).
import * as THREE from 'three';
import { rng } from '../shared/brush.js';
import { makeNoise2, fbm2 } from '../shared/noise.js';

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;

export function dataTexture(data, w, h, { srgb = false, repeat = false } = {}) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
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

function blur(H, w, h, wrapU, wrapV) {
  const o = new Float32Array(H.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) {
        let yy = y + dy;
        yy = wrapV ? (yy + h) % h : Math.min(h - 1, Math.max(0, yy));
        for (let dx = -1; dx <= 1; dx++) {
          let xx = x + dx;
          xx = wrapU ? (xx + w) % w : Math.min(w - 1, Math.max(0, xx));
          s += H[yy * w + xx];
        }
      }
      o[y * w + x] = s / 9;
    }
  }
  return o;
}

function put(arr, i, r, g, b) {
  arr[i] = r < 0 ? 0 : r > 255 ? 255 : r;
  arr[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
  arr[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  arr[i + 3] = 255;
}

// Jittered-grid nearest-feature lookup (for samegawa nodules and tsuchime dimples).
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
      ph -= 0.25 * (1 - smooth(0.0, 0.25, Math.abs(Math.sin(a * 2.5)))) * smooth(0.3, 0.9, t); // petal parting
      if (t < 0.25) ph = 0.8 + 0.25 * (1 - t / 0.25); // stamen boss
      h = Math.max(h, ph);
    }
  }
  return h;
}

// ---------------------------------------------------------------------------
// TSUKA-ITO: hishimaki diamond wrap over samegawa, with menuki under the wrap.
//   len: wrap length (px), circ: circumference (px). u along, v around:
//   v = 0 back, 0.25 bottom, 0.5 front, 0.75 top (matches the sweep).
// ---------------------------------------------------------------------------
// cordHalf = half cord width (fraction of the pitch); windowH = how far up the face the windows reach
// (1 = to the top/bottom edges, < 1 = the folded cords there are broader)
export function makeWrapMaps({ w = 1024, h = 512, len, circ, diamonds = 11, cordHalf = 0.21, windowH = 1, menuki = [], seed = 11 }) {
  const p = len / diamonds;
  const k = (2 * p) / circ; // cords cross on the face centre lines and over the top/bottom edges
  const half = cordHalf; // half cord width as a fraction of the pitch (along u)
  const capS = (windowH * circ) / 4; // windows end this far from the face centre line
  const cordH = 0.55;
  const H = new Float32Array(w * h);
  const col = new Uint8Array(w * h * 4);
  const orm = new Uint8Array(w * h * 4);
  const n2 = makeNoise2(seed);
  const cells = makeCells(seed + 3, 64, 48);
  const kn = Math.hypot(1, k);
  for (let j = 0; j < h; j++) {
    const s = ((j + 0.5) / h) * circ;
    const ds = s - circ / 2;
    for (let i = 0; i < w; i++) {
      const u = ((i + 0.5) / w) * len;
      const a = (u - k * ds) / p;
      const b = (u + k * ds) / p;
      const ra = Math.round(a);
      const rb = Math.round(b);
      const da = Math.abs(a - ra);
      const db = Math.abs(b - rb);
      const inA = da < half;
      const inB = db < half;
      // folded cords over the top/bottom edges (|ds| = circ/4), widened when windowH < 1
      const edgeCell = ((Math.floor(b) - Math.floor(a)) & 1) !== 0 || Math.abs(Math.abs(ds) - circ / 4) < circ / 4 - capS;
      const idx = j * w + i;
      const o = idx * 4;
      // silk weave: fine ribs across each cord (twill), slight fibre noise
      const fib = n2(u * 9.0, s * 9.0);
      let height;
      let cr;
      let cg;
      let cb;
      let rough;
      let metal = 0;
      if (inA || inB || edgeCell) {
        let which; // 0 = A, 1 = B
        if (inA && inB) which = ((ra + rb) >> 1) & 1;
        else if (inA) which = 0;
        else if (inB) which = 1;
        else which = 2; // folded over the top/bottom edge
        let prof;
        let along;
        let fold = 0;
        if (which === 2) {
          // the two cords twist over the edge: a soft ridge running around the handle
          const ce = Math.min(Math.abs(a - Math.floor(a) - 0.5), Math.abs(b - Math.floor(b) - 0.5));
          prof = 0.82 + 0.18 * Math.cos(Math.min(1, ce / 0.5) * Math.PI * 0.5);
          along = s;
        } else {
          const d = which === 0 ? da : db;
          prof = Math.pow(Math.max(0, 1 - (d / half) * (d / half)), 0.3);
          // hineri: the cord is folded/twisted along its window-side edge → a raised lit ridge
          if (!(inA && inB)) fold = Math.exp(-(((d / half) - 0.78) ** 2) / 0.03);
          along = which === 0 ? (k * u + ds) / kn : (-k * u + ds) / kn;
          if (inA && inB) prof += 0.22; // top cord bulges over the crossing
        }
        const rib = 0.5 + 0.5 * Math.cos((along / 0.36) * Math.PI * 2 + (which === 0 ? a : b) * 9.0);
        height = cordH * prof + 0.05 * rib + 0.03 * fib + 0.08 * fold;
        const shade = 0.8 + 0.16 * prof + 0.1 * rib + 0.12 * (fib - 0.5);
        // dark navy silk; the folded edge shows a pale silvery sheen
        cr = mix(24 * shade, 170, fold * 0.75);
        cg = mix(37 * shade, 178, fold * 0.75);
        cb = mix(64 * shade, 192, fold * 0.75);
        rough = 0.6 - 0.08 * rib - 0.12 * fold;
      } else {
        // window: samegawa (ray skin) nodules, recessed below the cords
        const edgeDist = (Math.min(da, db) - half) * p; // px to the nearest cord edge
        const ao = smooth(0.0, 0.4, edgeDist);
        const c = cells(u / 0.62, s / 0.62);
        const nod = Math.max(0, 1 - (c[0] / 0.42) * (c[0] / 0.42));
        height = -0.12 + 0.12 * Math.sqrt(nod) * (0.7 + 0.3 * c[1]);
        let lum = mix(226, 255, 0.3 + 0.7 * Math.sqrt(nod)) * mix(0.8, 1, ao);
        cr = lum * 0.96;
        cg = lum * 0.975;
        cb = lum * 1.0;
        rough = 0.42 - 0.1 * nod;
        // menuki showing through the window
        for (const m of menuki) {
          const mx = (u - m.u) / (m.len / 2);
          const my = (s - m.s) / (m.hgt / 2);
          if (Math.abs(mx) < 1 && Math.abs(my) < 1) {
            const mh = menukiRelief(mx, my);
            if (mh > 0.02) {
              height = -0.06 + 0.16 * mh;
              // silver menuki (satin, partly lit like a diffuse relief so it never mirrors black)
              const cav = 0.62 + 0.38 * smooth(0.1, 0.8, mh);
              const l2 = 236 * cav * mix(0.8, 1, ao);
              cr = l2 * 0.97;
              cg = l2 * 0.985;
              cb = l2;
              rough = 0.32 + 0.15 * (1 - cav);
              metal = 0.55;
            }
          }
        }
      }
      H[idx] = height;
      put(col, o, cr, cg, cb);
      put(orm, o, 255, rough * 255, metal * 255);
    }
  }
  const nrm = heightToNormal(H, w, h, len / w, circ / h, false, true);
  return {
    map: dataTexture(col, w, h, { srgb: true }),
    normalMap: dataTexture(nrm, w, h),
    ormMap: dataTexture(orm, w, h),
    pitch: p,
  };
}

// ---------------------------------------------------------------------------
// LACQUER (urushi) section with raden (mother-of-pearl) inlaid dots.
//   dots: [{ u, s, ru, rs, crescent }] in px.
// ---------------------------------------------------------------------------
export function makeLacquerMaps({ w = 1024, h = 256, len, circ, dots = [], seed = 5 }) {
  const H = new Float32Array(w * h);
  const col = new Uint8Array(w * h * 4);
  const orm = new Uint8Array(w * h * 4);
  const n2 = makeNoise2(seed);
  for (let j = 0; j < h; j++) {
    const s = ((j + 0.5) / h) * circ;
    for (let i = 0; i < w; i++) {
      const u = ((i + 0.5) / w) * len;
      const idx = j * w + i;
      const o = idx * 4;
      const deep = fbm2(n2, u * 0.12, s * 0.2, 3);
      // deep navy urushi with a faint polished depth variation
      let r = 16 * (0.9 + 0.2 * deep);
      let g = 38 * (0.9 + 0.2 * deep);
      let b = 70 * (0.92 + 0.18 * deep);
      let hgt = 0;
      let rough = 0.3 + 0.06 * deep;
      for (const d of dots) {
        const dx = (u - d.u) / d.ru;
        const dy = (s - d.s) / d.rs;
        let q = dx * dx + dy * dy;
        if (d.crescent) {
          const ex = (u - d.u + d.ru * 0.55) / (d.ru * 0.95);
          const ey = (s - d.s) / (d.rs * 0.85);
          if (ex * ex + ey * ey < 1) q = 2; // carve the inner disc out → crescent moon
        }
        if (q < 1.3) {
          const inside = 1 - smooth(0.82, 1.0, q);
          // nacre: cool white with a faint blue-violet shimmer
          const sh = n2(u * 6 + d.u, s * 6);
          r = mix(r, 214 + 18 * sh, inside);
          g = mix(g, 222 + 14 * sh, inside);
          b = mix(b, 238 + 10 * sh, inside);
          hgt = Math.max(hgt, 0.05 * inside);
          rough = mix(rough, 0.2, inside);
        }
      }
      H[idx] = hgt;
      put(col, o, r, g, b);
      put(orm, o, 255, rough * 255, 0);
    }
  }
  const nrm = heightToNormal(H, w, h, len / w, circ / h, false, true);
  return { map: dataTexture(col, w, h, { srgb: true }), normalMap: dataTexture(nrm, w, h), ormMap: dataTexture(orm, w, h) };
}

// ---------------------------------------------------------------------------
// ENGRAVED SILVER (fuchi / kashira): dense karakusa scrolls with leaves cut into the
// metal, darkened recesses (ibushi), bead rims and a fine stipple ground.
// Drawn on a canvas in part-px space and read back as ALPHA.
//   u along the part (0..1), v around (the texture repeats around the circumference).
// ---------------------------------------------------------------------------
export function makeEngraveMaps({ w = 256, h = 512, seed = 3, lenPx = 11.5, circPx = 17 } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.scale(w / lenPx, h / circPx); // draw in model px
  ctx.strokeStyle = '#fff';
  ctx.fillStyle = '#fff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const r = rng(seed);
  // rims: a groove and a bead line at each end
  ctx.lineWidth = 0.32;
  for (const x of [0.95, lenPx - 0.95]) {
    ctx.beginPath();
    ctx.moveTo(x, -1);
    ctx.lineTo(x, circPx + 1);
    ctx.stroke();
  }
  for (const x of [0.35, lenPx - 0.35]) {
    for (let v = 0; v < circPx; v += 0.55) {
      ctx.beginPath();
      ctx.arc(x, v, 0.16, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const scroll = (cx, cy, R, dir, rot) => {
    ctx.beginPath();
    const turns = 1.15;
    for (let t = 0; t <= 1.0001; t += 0.025) {
      const a = rot + dir * t * turns * Math.PI * 2;
      const rr = R * (1 - t * 0.82);
      const x = cx + Math.cos(a) * rr;
      const y = cy + Math.sin(a) * rr;
      if (t === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.lineWidth = 0.55;
    ctx.stroke();
    // leaves budding outward from the outer whorl
    for (let L = 0; L < 3; L++) {
      const t = 0.08 + L * 0.2;
      const a = rot + dir * t * turns * Math.PI * 2;
      const rr = R * (1 - t * 0.82);
      ctx.save();
      ctx.translate(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      ctx.rotate(a + dir * 0.9);
      ctx.beginPath();
      ctx.ellipse(0.7, 0, 0.8 + r() * 0.2, 0.36, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  };
  // staggered scrolls on a vine, tiled around (draw ±circPx copies for a seamless wrap)
  const rows = 5;
  for (const off of [-circPx, 0, circPx]) {
    ctx.beginPath();
    for (let v = -0.5; v <= circPx + 0.5; v += 0.2) {
      const x = lenPx / 2 + 1.7 * Math.sin((v / circPx) * rows * Math.PI);
      if (v === -0.5) ctx.moveTo(x, v + off);
      else ctx.lineTo(x, v + off);
    }
    ctx.lineWidth = 0.45;
    ctx.stroke();
    for (let n = 0; n < rows; n++) {
      const cy = ((n + 0.5) / rows) * circPx + off;
      const side = n % 2 ? 1 : -1;
      scroll(lenPx / 2 + side * 2.3, cy, 1.55, side, n * 1.7);
    }
  }
  const img = ctx.getImageData(0, 0, w, h).data;
  // takabori: the karakusa stands in relief, the ground between is cut down and darkened
  let H = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) H[i] = -0.12 * (1 - img[i * 4 + 3] / 255);
  H = blur(H, w, h, false, true);
  const n2 = makeNoise2(seed + 9);
  const col = new Uint8Array(w * h * 4);
  const orm = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const cav = clamp01(-H[i] / 0.1);
      const st = n2(x * 0.9, y * 0.9);
      H[i] += 0.01 * st * cav; // nanako-like stipple on the ground
      const l = mix(252, 96, Math.pow(cav, 0.8)) * (0.94 + 0.08 * st);
      put(col, i * 4, l * 0.985, l * 0.99, l);
      put(orm, i * 4, 255, (0.2 + 0.4 * cav + 0.05 * st) * 255, 255);
    }
  }
  const nrm = heightToNormal(H, w, h, lenPx / w, circPx / h, false, true);
  return { map: dataTexture(col, w, h, { srgb: true, repeat: true }), normalMap: dataTexture(nrm, w, h, { repeat: true }), ormMap: dataTexture(orm, w, h, { repeat: true }) };
}

// ---------------------------------------------------------------------------
// HABAKI: seigaiha (overlapping wave fans) engraved over fine neko-gaki file marks,
// border grooves at both ends. Cool silver with darkened recesses.
// ---------------------------------------------------------------------------
export function makeHabakiMaps({ w = 256, h = 256, seed = 21, lenPx = 17, circPx = 26, R = 2.3 } = {}) {
  const H = new Float32Array(w * h);
  const col = new Uint8Array(w * h * 4);
  const orm = new Uint8Array(w * h * 4);
  const n2 = makeNoise2(seed);
  const dy = R * 0.5; // row spacing
  // keep the pattern seamless around: an integer number of rows and columns
  const nRows = Math.round(circPx / dy);
  const rowH = circPx / nRows;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const up = u * lenPx;
      const vp = (y / h) * circPx;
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
      const groove = Math.pow(clamp01((ring - 0.6) / 0.4), 1.5) + Math.pow(clamp01((dist - 0.8) / 0.2), 1.5);
      const t = (up * 0.82 + vp * 0.57) / 0.4 + 2.5 * n2(up * 0.6, vp * 0.6);
      const sc = Math.pow(Math.abs(Math.sin(t * Math.PI)), 6) * 0.35;
      const border = Math.max(1 - smooth(0.0, 0.05, Math.abs(u - 0.06)), 1 - smooth(0.0, 0.04, Math.abs(u - 0.95)));
      const cav = clamp01(Math.max(groove, border, sc));
      H[y * w + x] = -0.07 * cav;
      const l = mix(246, 70, Math.pow(cav, 0.8)) * (0.93 + 0.1 * n2(up * 3, vp * 3));
      put(col, (y * w + x) * 4, l * 0.985, l * 0.99, l);
      put(orm, (y * w + x) * 4, 255, (0.38 + 0.3 * cav) * 255, 255); // satin finish picks up the sky
    }
  }
  const nrm = heightToNormal(H, w, h, lenPx / w, circPx / h, false, true);
  return { map: dataTexture(col, w, h, { srgb: true, repeat: true }), normalMap: dataTexture(nrm, w, h, { repeat: true }), ormMap: dataTexture(orm, w, h, { repeat: true }) };
}

// ---------------------------------------------------------------------------
// TSUBA IRON: tsuchime (hammered) dimples + fine ishime grain, dark cool patina.
// Tile ≈ 6 px; repeat it via texture.repeat.
// ---------------------------------------------------------------------------
export function makeIronMaps({ w = 256, h = 256, seed = 31, tilePx = 6 } = {}) {
  const H = new Float32Array(w * h);
  const col = new Uint8Array(w * h * 4);
  const orm = new Uint8Array(w * h * 4);
  const cells = makeCells(seed, 6, 6);
  const n2 = makeNoise2(seed + 1);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const c = cells((x / w) * 6, (y / h) * 6);
      const dimple = -0.07 * Math.max(0, 1 - c[0] * c[0] * 1.8);
      // ishime: fine stone-like grain, tileable via wrapped noise lookups
      const g = n2((x % w) * 0.25, (y % h) * 0.25);
      H[i] = dimple + 0.01 * g;
      const l = (40 + 14 * g + 10 * c[1]) * (1 + dimple * 2);
      put(col, i * 4, l * 0.92, l * 0.97, l * 1.1);
      put(orm, i * 4, 255, (0.48 + 0.12 * g) * 255, 0.55 * 255);
    }
  }
  const nrm = heightToNormal(H, w, h, tilePx / w, tilePx / h, true, true);
  return { map: dataTexture(col, w, h, { srgb: true, repeat: true }), normalMap: dataTexture(nrm, w, h, { repeat: true }), ormMap: dataTexture(orm, w, h, { repeat: true }) };
}

// ---------------------------------------------------------------------------
// BLADE: hamon (temper line) + polish zones. u along (0 machi → 1 tip), v across
// (0 edge → 1 mune ridge). Colour map (sRGB) + roughness/metalness map.
// ---------------------------------------------------------------------------
export function makeBladeMaps({ w = 1024, h = 128, yokote = 0.876, shinogi = 0.6, seed = 41 } = {}) {
  const col = new Uint8Array(w * h * 4);
  const orm = new Uint8Array(w * h * 4);
  const n2 = makeNoise2(seed);
  const r = rng(seed);
  // nie: scattered martensite crystals along the habuchi (precomputed sparkle points)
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
  const hvCol = new Float32Array(w);
  for (let x = 0; x < w; x++) hvCol[x] = hamonV((x + 0.5) / w);
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const i = y * w + x;
      const hv = hvCol[x];
      const d = v - hv; // < 0 inside the hardened edge zone
      // habuchi: soft misty boundary (nioi) with ashi streaks toward the edge
      const ashi = Math.pow(Math.abs(Math.sin(u * 160 + 2.0 * n2(u * 40, 1.0))), 30) * (1 - smooth(-0.14, -0.02, d)) * smooth(-0.2, -0.08, d);
      const inHamon = 1 - smooth(-0.025, 0.02, d);
      const nioi = Math.exp(-((d + 0.004) * (d + 0.004)) / 0.0005);
      const nie = sparkle[i] * Math.exp(-(d * d) / 0.002);
      // jihada: faint itame (wood-grain) forging pattern in the body steel
      const ji = fbm2(n2, u * 60 + 4 * n2(u * 8, v * 3), v * 7, 3);
      let lum;
      let rough;
      let metal;
      if (v > 1 - 0.09) {
        // mune
        lum = 214;
        rough = 0.1;
        metal = 1;
      } else if (v > shinogi) {
        // shinogi-ji: burnished (migaki) → darker, glassier mirror
        lum = 210 + 6 * ji;
        rough = 0.045;
        metal = 1;
      } else {
        lum = 226 + 8 * ji;
        rough = 0.07 + 0.02 * ji;
        metal = 1;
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
      // yokote: thin bright ridge line across the blade
      const yk = Math.exp(-((u - yokote) * (u - yokote)) / 0.000004) * (v < shinogi ? 1 : 0.4);
      lum = mix(lum, 252, yk * 0.8);
      put(col, i * 4, lum * 0.965, lum * 0.98, lum);
      put(orm, i * 4, 255, rough * 255, metal * 255);
    }
  }
  return { map: dataTexture(col, w, h, { srgb: true }), ormMap: dataTexture(orm, w, h) };
}
