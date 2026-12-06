// GREVIX M5: title masks. Every language becomes one RG texture over the title box:
//   R = ink coverage (0..255, soft bristle edges)
//   G = paint time (0 = first, 254 = last; 255 = never painted). The roll-out reveals the ink
//       where G < the moving front, so the letters appear in the order they are painted.
// Latin: the hand-authored stroke skeletons (TITLE.strokes, reference px) are painted with the
// shared bristle-brush model (src/shared/brush.js): pressure taper, 40–80 bristles with their
// own ink load, dry-brush gaps and streaks along the stroke. Paint time follows the stroke
// order and runs along each stroke, mostly left to right like the reveal front.
// Non-Latin: the subset brush font for the script, drawn with the same tilt and slant, made a
// little heavier (stroked outline), with paint time sweeping in the reading direction.
// Both get 30–60 splatter droplets near the strokes. The ink shader (title.js) then gives
// all 15 the same material.
import { TITLE } from '../config.js';
import { bristleStroke, rng } from '../shared/brush.js';

const T = TITLE;

export function texSize() {
  const bw = T.box.x1 - T.box.x0;
  const bh = T.box.y1 - T.box.y0;
  const w = T.tex.w;
  const h = Math.round((w * bh) / bw / 4) * 4;
  return { w, h, s: w / bw }; // s = texels per reference px
}

function canvas(w, h) {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

// centripetal-ish Catmull-Rom through the points, arc-length-ish parameter t ∈ [0, 1]
function spline(pts) {
  const P = pts;
  const n = P.length;
  if (n === 2) return (t) => [P[0][0] + (P[1][0] - P[0][0]) * t, P[0][1] + (P[1][1] - P[0][1]) * t];
  const L = [0];
  for (let i = 1; i < n; i++) L.push(L[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const total = L[n - 1] || 1;
  return (t) => {
    const d = t * total;
    let i = 0;
    while (i < n - 2 && L[i + 1] < d) i++;
    const u = (d - L[i]) / (L[i + 1] - L[i] || 1);
    const p0 = P[Math.max(0, i - 1)];
    const p1 = P[i];
    const p2 = P[i + 1];
    const p3 = P[Math.min(n - 1, i + 2)];
    const u2 = u * u;
    const u3 = u2 * u;
    const f = (a, b, c, e) => 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - e) * u2 + (-a + 3 * b - 3 * c + e) * u3);
    return [f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])];
  };
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// paint time of a point: mostly its x across the fitted box (the reveal front travels
// across), plus a little of its position along its own stroke
function timeAt(x, along, rtl) {
  const xn = (x - T.fit.x0) / (T.fit.x1 - T.fit.x0);
  const v = 0.84 * (rtl ? 1 - xn : xn) + 0.14 * along;
  return Math.min(1, Math.max(0, v));
}

// pack the coverage canvas and the time canvas into the RG texture data
function pack(covCtx, timeCtx, w, h) {
  const cov = covCtx.getImageData(0, 0, w, h).data;
  const tim = timeCtx.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h * 2);
  for (let i = 0, j = 0; i < w * h; i++, j += 4) {
    out[i * 2] = cov[j + 3];
    out[i * 2 + 1] = tim[j + 3] > 0 ? Math.min(254, tim[j]) : 255;
  }
  return out;
}

// splatter droplets near the ink: round dots and small elongated flicks, painted with their
// own time (just after the ink beside them)
function splatter(covCtx, timeCtx, sources, s, seed, rtl) {
  const r = rng(seed);
  const n = T.splatter.count;
  for (let k = 0; k < n && sources.length; k++) {
    const src = sources[Math.floor(r() * sources.length)];
    const ang = src.dir + (r() < 0.5 ? 1 : -1) * (Math.PI / 2) * (0.6 + r() * 0.8);
    const dist = src.w * (0.7 + r() * 1.8);
    const x = src.x + Math.cos(ang) * dist;
    const y = src.y + Math.sin(ang) * dist;
    const rad = (0.6 + Math.pow(r(), 2.2) * 3.2) * s;
    const elong = r() < 0.35 ? 1.8 + r() * 2.5 : 1;
    const t = Math.min(0.995, timeAt(x / s + T.box.x0, src.along, rtl) + 0.01);
    for (const [ctx, style] of [
      [covCtx, `rgba(0,0,0,${0.75 + r() * 0.25})`],
      [timeCtx, `rgb(${Math.round(t * 254)},0,0)`],
    ]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(src.dir);
      ctx.beginPath();
      ctx.ellipse(0, 0, rad * elong, rad, 0, 0, Math.PI * 2);
      ctx.fillStyle = style;
      if (ctx === timeCtx) ctx.globalCompositeOperation = 'destination-over';
      ctx.fill();
      ctx.restore();
    }
  }
}

/** Latin lettering from the stroke skeletons. seed varies bristles, timing jitter and splatter. */
export function bakeLatin(seed = 1) {
  const { w, h, s } = texSize();
  const [, cov] = canvas(w, h);
  const [, tim] = canvas(w, h);
  const r = rng(seed * 31 + 7);
  const sources = [];
  const segs = []; // [time, x0, y0, x1, y1, width]
  T.strokes.forEach(([pts, width, o], si) => {
    const tp = pts.map(([x, y]) => [(x - T.box.x0) * s, (y - T.box.y0) * s]);
    const path = spline(tp);
    const taper = o.taper || [0.06, 0.25];
    const prof = (t) => smooth(0, taper[0], t) * (1 - 0.92 * smooth(1 - taper[1], 1, t)) * (0.9 + 0.1 * Math.sin(t * 9 + si));
    const polys = bristleStroke(path, {
      width: width * s * 1.08,
      profile: prof,
      bristles: T.bristles,
      steps: Math.max(40, Math.round((width * s) / 2 + 60)),
      dryStart: 0.5 - (o.dry || 0) * 0.3,
      dryAmount: 0.35 + (o.dry || 0) * 0.55,
      roughness: 0.22,
      seed: seed * 100 + si * 7 + 1,
    });
    cov.fillStyle = '#000';
    for (const p of polys) {
      cov.globalAlpha = p.alpha;
      cov.beginPath();
      cov.moveTo(p.pts[0][0], p.pts[0][1]);
      for (let i = 1; i < p.pts.length; i++) cov.lineTo(p.pts[i][0], p.pts[i][1]);
      cov.closePath();
      cov.fill();
    }
    cov.globalAlpha = 1;
    // timing segments and splatter sources along the centre line
    const K = 40;
    const jit = (r() - 0.5) * 0.03; // per-variant stroke timing
    let prev = path(0);
    for (let k = 1; k <= K; k++) {
      const u = k / K;
      const p = path(u);
      const xm = (prev[0] + p[0]) / 2 / s + T.box.x0;
      segs.push([Math.min(0.995, Math.max(0, timeAt(xm, u, false) + jit)), prev[0], prev[1], p[0], p[1], width * s * 1.5]);
      const pr = prof(u);
      if (pr > 0.3) sources.push({ x: p[0], y: p[1], w: width * s * 0.5 * pr, dir: Math.atan2(p[1] - prev[1], p[0] - prev[0]), along: u });
      prev = p;
    }
  });
  // first painted wins: draw the segments in time order, never over already-timed texels
  segs.sort((a, b) => a[0] - b[0]);
  tim.globalCompositeOperation = 'destination-over';
  tim.lineCap = 'round';
  for (const [t, x0, y0, x1, y1, lw] of segs) {
    tim.strokeStyle = `rgb(${Math.round(t * 254)},0,0)`;
    tim.lineWidth = lw;
    tim.beginPath();
    tim.moveTo(x0, y0);
    tim.lineTo(x1, y1);
    tim.stroke();
  }
  tim.globalCompositeOperation = 'source-over';
  splatter(cov, tim, sources, s, seed * 13 + T.splatter.seed, false);
  return { data: pack(cov, tim, w, h), w, h };
}

/**
 * A non-Latin script from its subset brush font (already loaded as `family`). The text is
 * fitted into TITLE.fit with the title's tilt and slant, thickened, and timed in reading order.
 */
export function bakeFont(lang, family, seed = 1) {
  const { w, h, s } = texSize();
  const [, cov] = canvas(w, h);
  const [, tim] = canvas(w, h);
  const rtl = !!lang.rtl;
  // 1) draw the text large and centred on a scratch canvas (heavier: fill + stroked outline;
  //    thin brush fonts get a wider outline), and find its real ink box by scanning pixels.
  //    Canvas text metrics are unreliable for right-to-left and complex scripts.
  const px = 260;
  const SW = 3200;
  const SH = 900;
  const [scratch, sc] = canvas(SW, SH);
  sc.font = `${px}px "${family}"`;
  sc.direction = rtl ? 'rtl' : 'ltr';
  sc.textAlign = 'center';
  sc.textBaseline = 'middle';
  sc.fillStyle = '#000';
  sc.strokeStyle = '#000';
  sc.lineJoin = 'round';
  sc.lineWidth = px * (T.fontBold[lang.font] ?? T.fontBold.default);
  sc.fillText(lang.text, SW / 2, SH / 2);
  sc.strokeText(lang.text, SW / 2, SH / 2);
  const sd = sc.getImageData(0, 0, SW, SH).data;
  let bx0 = SW;
  let by0 = SH;
  let bx1 = 0;
  let by1 = 0;
  for (let y = 0; y < SH; y += 2) {
    for (let x = 0; x < SW; x += 2) {
      if (sd[(y * SW + x) * 4 + 3] > 24) {
        if (x < bx0) bx0 = x;
        if (x > bx1) bx1 = x;
        if (y < by0) by0 = y;
        if (y > by1) by1 = y;
      }
    }
  }
  bx0 = Math.max(0, bx0 - 4);
  by0 = Math.max(0, by0 - 4);
  const tw = Math.min(SW, bx1 + 6) - bx0;
  const th = Math.min(SH, by1 + 6) - by0;
  // 2) fit that box into TITLE.fit with the title's tilt and slant
  const fx0 = (T.fit.x0 - T.box.x0) * s;
  const fx1 = (T.fit.x1 - T.box.x0) * s;
  const fy0 = (T.fit.y0 - T.box.y0) * s;
  const fy1 = (T.fit.y1 - T.box.y0) * s;
  const fh = (fy1 - fy0) * (T.fontFit[lang.font] ?? 1);
  const k = Math.min((fx1 - fx0) / (tw + th * T.slant), fh / th) * 0.96;
  const cx = (fx0 + fx1) / 2;
  const cy = (fy0 + fy1) / 2;
  const tilt = (T.tiltDeg * Math.PI) / 180;
  cov.save();
  cov.translate(cx, cy);
  cov.rotate(tilt);
  cov.transform(1, 0, -T.slant, 1, 0, 0);
  cov.scale(k, k);
  cov.imageSmoothingQuality = 'high';
  cov.drawImage(scratch, bx0, by0, tw, th, -tw / 2, -th / 2, tw, th);
  cov.restore();
  // paint time: reading order across the fitted box, a little top to bottom
  const covData = cov.getImageData(0, 0, w, h).data;
  const tdat = tim.createImageData(w, h);
  const sources = [];
  const r = rng(seed * 17 + 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (covData[i + 3] < 8) continue;
      const t = timeAt(x / s + T.box.x0, (y - fy0) / (fy1 - fy0), rtl);
      tdat.data[i] = Math.round(t * 254);
      tdat.data[i + 3] = 255;
      // splatter sources on the edge
      if (covData[i + 3] > 128 && x % 7 === 0 && y % 7 === 0 && r() < 0.06) {
        const e = covData[i + 3 + 4 * 6] < 40 || covData[i + 3 - 4 * 6] < 40 || covData[i + 3 + w * 4 * 6] < 40 || covData[i + 3 - w * 4 * 6] < 40;
        if (e) sources.push({ x, y, w: 5 * s, dir: tilt + (rtl ? Math.PI : 0), along: 0.5 });
      }
    }
  }
  tim.putImageData(tdat, 0, 0);
  splatter(cov, tim, sources, s, seed * 13 + T.splatter.seed, rtl);
  return { data: pack(cov, tim, w, h), w, h };
}

