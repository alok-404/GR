// Build-time procedural SVG generation (enso logo, stars, button frame, seigaiha).
// Deterministic (seeded) so dev and prod output are identical. Inlined into
// index.html by the vite plugin in vite.config.js → zero extra requests, instant paint.
import { bristleStroke, ensoPath, polysToSvgPath, splatter } from '../src/shared/brush.js';
import { PALETTE } from '../src/config.js';

const INK = PALETTE.ink;

export const STAR_D = 'M0 -1Q0.17 -0.17 0.9 0Q0.17 0.17 0 1Q-0.17 0.17 -0.9 0Q-0.17 -0.17 0 -1Z';

export function starSymbol() {
  return `<symbol id="i-star" viewBox="-1 -1 2 2"><path d="${STAR_D}"/></symbol>`;
}

export function ensoLogo() {
  const path = ensoPath({ cx: 50, cy: 50, r: 37, start: -30, sweep: -272, wobble: 0.03, seed: 11 });
  const sm = (a, b, x) => Math.min(1, Math.max(0, (x - a) / (b - a)));
  const polys = bristleStroke(path, {
    width: 18,
    bristles: 34,
    steps: 72,
    seed: 4,
    dryStart: 0.3,
    dryAmount: 1.05,
    roughness: 0.45,
    // pressed blunt head, full body over the top/left, thinning dry tail at the bottom
    profile: (t) => (0.75 + 0.25 * sm(0, 0.1, t)) * (1 - 0.55 * sm(0.5, 1, t)),
  });
  const buckets = new Map();
  for (const p of polys) {
    const a = Math.round(p.alpha * 5) / 5;
    if (!buckets.has(a)) buckets.set(a, []);
    buckets.get(a).push(p);
  }
  let g = '';
  for (const [a, ps] of [...buckets].sort((x, y) => x[0] - y[0])) {
    g += `<path fill-opacity="${(a * 0.85).toFixed(2)}" d="${polysToSvgPath(ps).join('')}"/>`;
  }
  const dots = splatter((t) => path(0.0 + t * 0.12), { count: 5, spread: 11, size: [0.4, 1.2], seed: 21 })
    .map(([x, y, r]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}"/>`)
    .join('');
  return `<svg class="logo-enso" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><defs><linearGradient id="enso-g" x1="0.75" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="${INK}"/><stop offset="0.5" stop-color="#22355a"/><stop offset="1" stop-color="#7d8fae"/></linearGradient></defs><g fill="url(#enso-g)">${g}${dots}</g></svg>`;
}

// Japanese seigaiha (blue ocean wave) mound in the JOIN button's right corner.
// Hand-placed centers form a stepped wave silhouette like the reference; drawn
// back-to-front so lower scales overlap upper ones.
const SG_CENTERS = [
  [222, 9], [236, 13],
  [205, 20], [225, 24],
  [186, 31], [207, 33], [228, 36],
  [166, 41], [187, 43], [208, 45], [229, 46],
  [147, 51], [168, 53], [189, 54], [210, 55], [231, 56],
];
function seigaiha({ R = 11.5, rings = 6, clipId }) {
  let s = '';
  for (const [x, y] of SG_CENTERS) {
    s += `<circle class="sg-bg" cx="${x}" cy="${y}" r="${R}"/>`;
    for (let k = 0; k < rings; k++) s += `<circle cx="${x}" cy="${y}" r="${((R * (rings - k)) / rings - 0.7).toFixed(2)}"/>`;
  }
  return `<g class="sg" clip-path="url(#${clipId})" mask="url(#sg-mask)">${s}</g>`;
}

export function joinButtonSvg() {
  const frame = '0,23.5 20,0 212,0 232,23.5 212,47 20,47';
  return `<svg class="join-svg" viewBox="-62 -6 334 59" aria-hidden="true" focusable="false">
<defs>
<clipPath id="jb-clip"><polygon points="${frame}"/></clipPath>
<linearGradient id="sg-fade" x1="125" x2="160" y1="0" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff"/></linearGradient>
<mask id="sg-mask" maskUnits="userSpaceOnUse" x="-10" y="-10" width="260" height="70"><rect x="-10" y="-10" width="260" height="70" fill="url(#sg-fade)"/></mask>
<linearGradient id="lead-l" x1="-60" x2="0" y1="0" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${INK}" stop-opacity="0"/><stop offset="1" stop-color="${INK}" stop-opacity="0.8"/></linearGradient>
<linearGradient id="lead-r" x1="232" x2="262" y1="0" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${INK}" stop-opacity="0.45"/><stop offset="1" stop-color="${INK}" stop-opacity="0"/></linearGradient>
<linearGradient id="shine-g" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.95"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
</defs>
<polygon class="jb-bg" points="${frame}"/>
<g clip-path="url(#jb-clip)"><rect class="jb-fill" x="-2" y="-2" width="236" height="51"/></g>
${seigaiha({ clipId: 'jb-clip' })}
<g clip-path="url(#jb-clip)"><rect class="sg-shine" x="-60" y="-4" width="50" height="56" fill="url(#shine-g)"/></g>
<line x1="-60" y1="23.5" x2="0" y2="23.5" stroke="url(#lead-l)" stroke-width="1"/>
<path d="M-12 23.5l2.4-1.6 2.4 1.6-2.4 1.6z" fill="${INK}" opacity="0.8"/>
<line x1="232" y1="23.5" x2="262" y2="23.5" stroke="url(#lead-r)" stroke-width="0.8"/>
<polygon class="jb-frame" points="${frame}"/>
<g class="jb-dots" fill="${INK}"><circle cx="0" cy="23.5" r="1.7"/><circle cx="20" cy="0" r="1.6"/><circle cx="20" cy="47" r="1.6"/><circle cx="232" cy="23.5" r="1.7"/></g>
</svg>`;
}

export function navIndicatorSvg() {
  return `<svg class="nav-ind-svg" viewBox="-46 -7 92 14" aria-hidden="true" focusable="false">
<defs><linearGradient id="ni-g" x1="-46" x2="46" gradientUnits="userSpaceOnUse">
<stop offset="0" stop-color="${INK}" stop-opacity="0"/><stop offset="0.3" stop-color="${INK}" stop-opacity="0.75"/><stop offset="0.5" stop-color="${INK}"/><stop offset="0.7" stop-color="${INK}" stop-opacity="0.75"/><stop offset="1" stop-color="${INK}" stop-opacity="0"/></linearGradient></defs>
<path d="M-46 0Q0 -1.5 46 0Q0 1.5 -46 0Z" fill="url(#ni-g)"/>
<path transform="scale(6.2,6.6)" d="${STAR_D}" fill="${INK}"/></svg>`;
}

// M7: thin ink-brush rule under the section headings (drawn on reveal) — one dry stroke
export function brushRuleSymbol() {
  const W = 240;
  const path = (t) => [6 + t * (W - 12), 7 + Math.sin(t * 3.1) * 1.2 - t * 1.5];
  const polys = bristleStroke(path, {
    width: 5.2, bristles: 11, steps: 44, dryStart: 0.35, dryAmount: 0.85, seed: 41, roughness: 0.25,
    profile: (t) => Math.min(1, t / 0.04) * (1 - 0.75 * Math.max(0, (t - 0.45) / 0.55)),
  });
  return `<symbol id="i-brush-rule" viewBox="0 0 ${W} 14"><path fill="${INK}" d="${polysToSvgPath(polys, 1).join("")}"/></symbol>`;
}

// M7: small seigaiha mound for the cards' corner accent (same scales as the JOIN button)
export function seigaihaCornerSymbol() {
  const C = [[44, 9], [56, 13], [32, 18], [48, 21], [20, 27], [36, 29], [52, 30]];
  const R = 9;
  let s = '';
  for (const [x, y] of C) {
    s += `<circle cx="${x}" cy="${y}" r="${R}" fill="#f4f6f9" stroke="none"/>`;
    for (let k = 0; k < 4; k++) s += `<circle cx="${x}" cy="${y}" r="${((R * (4 - k)) / 4 - 0.6).toFixed(2)}"/>`;
  }
  return `<symbol id="i-seigaiha" viewBox="10 0 56 40"><g fill="none" stroke="#7488aa" stroke-width="0.8">${s}</g></symbol>`;
}

export const SVG_PARTS = {
  'sprite': () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${starSymbol()}${brushRuleSymbol()}${seigaihaCornerSymbol()}</defs></svg>`,
  'enso-logo': ensoLogo,
  'join-button': joinButtonSvg,
  'nav-indicator': navIndicatorSvg,
};
