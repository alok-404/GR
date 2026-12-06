import * as THREE from 'three';
import { MOUNTAINS, PALETTE } from '../config.js';
import { noise1 } from '../shared/brush.js';
import { makeNoise2, ridged2, fbm2, GLSL_NOISE } from '../shared/noise.js';
import { A0, designToWorld } from './space.js';

// ---------------------------------------------------------------------------
// Silhouette: hand-placed anchors (sharp, linear-ish summits blended with a
// monotone cubic for natural shoulders) + 1D ridged multifractal crags.
function makeSilhouette(pts, crag, seed) {
  const n = pts.length;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  // Fritsch–Carlson monotone tangents
  const d = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  const m = new Array(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  const nA = noise1(seed);
  const nB = noise1(seed + 31);
  return (x) => {
    let i = 0;
    if (x <= xs[0]) i = 0;
    else if (x >= xs[n - 1]) i = n - 2;
    else while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = Math.min(1, Math.max(0, (x - xs[i]) / h));
    const lin = ys[i] + (ys[i + 1] - ys[i]) * t;
    const t2 = t * t;
    const t3 = t2 * t;
    const cub = (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
    let y = lin * 0.6 + cub * 0.4;
    // ridged multifractal crags (y is down, so subtract to raise crests)
    let r = 0;
    let a = 0.5;
    let f = 16;
    let w = 1;
    for (let o = 0; o < 6; o++) {
      const src = o % 2 ? nB : nA;
      let s = 1 - Math.abs(src(x * f + o * 7.1) * 2 - 1);
      s = Math.pow(s, 2.2) * w;
      w = Math.min(1, s * 1.7);
      r += s * a;
      a *= 0.52;
      f *= 2.13;
    }
    // fine fuzz: crowns of trees / broken rock on the crest
    const fuzz = (nB(x * 420) - 0.5) * 0.35 + (nA(x * 1100 + 3.3) - 0.5) * 0.2;
    return y - crag * ((r - 0.35) * 4.2 + fuzz);
  };
}

// ---------------------------------------------------------------------------
const VERT = /* glsl */ `
attribute vec2 aDesign;
attribute float aDrop;
attribute vec2 aFall;
attribute float aSpur;
varying vec2 vDesign;
varying float vDrop;
varying vec2 vFall;
varying vec3 vN;
varying float vSpur;
void main() {
  vDesign = aDesign; vDrop = aDrop; vFall = aFall; vSpur = aSpur;
  vN = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
uniform vec3 uLight, uDark, uSkyTop, uSkyBottom;
uniform vec2 uFade;
uniform float uRim, uCun, uSeed, uRock, uPale, uTex, uReveal;
varying vec2 vDesign;
varying float vDrop;
varying vec2 vFall;
varying vec3 vN;
varying float vSpur;
${GLSL_NOISE}
void main() {
  // fully dissolved into the mist (alpha is provably 0: the noisy fade offset below can lower
  // dd by at most 0.55 × the fade range) or not revealed yet: skip all the shading
  if (uReveal <= 0.0 || vDrop - 0.55 * (uFade.y - uFade.x) > uFade.y + 0.05) discard;
  vec2 p = vec2(vDesign.x * ${A0.toFixed(5)}, vDesign.y);
  vec3 N = normalize(vN);
  vec3 L = normalize(vec3(-0.6, 0.62, 0.5));          // key light: top-left
  float lit = smoothstep(-0.3 - 0.5 * uRock, 0.95 + 0.4 * uRock, dot(N, L)); // rock: wrapped, softer light
  float shadow = 1.0 - lit;

  // stroke frame aligned to the fall line (cun brush strokes follow the slope)
  vec2 f = normalize(vFall);
  vec2 o = vec2(-f.y, f.x);
  vec2 q = vec2(dot(p, o), dot(p, f)) * uTex;

  float wash = fbm3o(p * 4.5 * uTex + uSeed * 7.0);                          // large glaze patches
  float blot = fbm(p * 15.0 * uTex + uSeed * 2.3);                             // wet-in-wet blotches
  float crest = 1.0 - smoothstep(0.0, 0.065, vDrop);

  float dens = 0.08 + 0.55 * smoothstep(0.15, 0.92, shadow);
  dens += (wash - 0.5) * 0.42;
  dens += smoothstep(0.46, 0.74, blot) * 0.24 * uCun;                          // vegetation masses
  dens -= smoothstep(0.5, 0.85, lit) * (1.0 - smoothstep(0.25, 0.45, blot)) * 0.14; // pale lit faces
  float spurInk = smoothstep(0.45, 0.95, vSpur) * smoothstep(0.35, 0.6, vnoise(vec2(q.x * 30.0, q.y * 6.0) + uSeed));
  dens += spurInk * 0.15 * uCun * (1.0 - smoothstep(0.0, uFade.y, vDrop));        // ink on spur crests
  dens += crest * 0.26 * uCun * smoothstep(0.3, 0.62, blot);                   // dark foliage along the crest

  // soft foliage dabs (clustered) and short dry cun strokes along the fall line
  float strokes = smoothstep(0.6, 0.82, fbm3o(vec2(q.x * 105.0, q.y * (20.0 + 45.0 * uRock)) + uSeed));
  float breakup = smoothstep(0.5, 0.7, vnoise(vec2(q.x * 18.0, q.y * 7.0) + uSeed * 5.0));
  dens += strokes * breakup * uCun * (0.05 + 0.22 * shadow) * (1.0 - 0.85 * uRock);
  dens += (vnoise(p * 300.0 * uTex) - 0.5) * 0.07;                              // granulation

  // ridge ink: soft irregular wet edge along the silhouette
  float rw = 0.003 + 0.005 * vnoise(vec2(vDesign.x * 120.0 * uTex, uSeed));
  dens += uRim * 0.9 * (1.0 - smoothstep(0.0, rw, vDrop));

  // exposed pale rock faces + dark crevices (cliff)
  if (uRock > 0.0) { // the cliff only: skip these noise lookups on the other layers
    float rockMask = uRock * smoothstep(0.015, 0.05, vDrop);
    float crev = smoothstep(0.72, 0.92, 1.0 - abs(vnoise(vec2(q.x * 30.0, q.y * 13.0) + uSeed) * 2.0 - 1.0)) * smoothstep(0.45, 0.7, vnoise(p * 22.0 + 9.0));
    dens -= rockMask * 0.34 * smoothstep(0.42, 0.72, fbm3o(p * 7.0 + 4.0)) * (0.5 + 0.5 * lit);   // soft pale rock washes
    dens += rockMask * crev * 0.45 * smoothstep(0.3, 0.7, fbm3o(p * 9.0 + 1.0));
  }

  // atmospheric: pigment thins toward the misty base
  dens *= mix(1.12, 0.45, smoothstep(0.0, uFade.y, vDrop));
  dens = clamp(dens, 0.0, 1.0);
  vec3 col = mix(uLight, uDark, dens);

  // wet-on-wet dissolve into mist (exactly the sky color at this height → no seams)
  vec3 sky = mix(uSkyBottom, uSkyTop, smoothstep(0.0, 1.0, 1.0 - vDesign.y));
  float fn = fbm(vec2(p.x * 8.0, p.y * 12.0) * uTex + uSeed * 1.7);
  float dd = vDrop + (fn - 0.5) * (uFade.y - uFade.x) * 1.1;
  float fade = smoothstep(uFade.x, uFade.y, dd);
  float bloom = smoothstep(0.2, 0.42, fade) * (1.0 - smoothstep(0.42, 0.7, fade));
  col = mix(col, uDark, bloom * 0.06);
  col = mix(col, sky, fade);
  col = mix(col, sky, uPale);
  float alpha = (1.0 - smoothstep(uFade.y, uFade.y + 0.05, dd)) * uReveal;
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}`;

export const MIST = new THREE.Color('#F2F4F7');

/**
 * Builds one relief layer. Returns { mesh, surface(sx, drop) -> [x,y,z], sil(sx), layer }.
 */
export function buildLayer(L, index, quality = 'high') {
  const seed = 101 + index * 37;
  const sil = makeSilhouette(L.pts, L.crag, seed);
  const n2 = makeNoise2(seed);
  const n2b = makeNoise2(seed + 5);
  const span = L.x[1] - L.x[0];
  const density = quality === 'low' ? 0.55 : quality === 'medium' ? 0.75 : 1;
  const cols = Math.round(span * (L.D < 150 ? 330 : L.D < 400 ? 260 : 170) * density);
  const rows = Math.round((L.D < 150 ? 70 : 52) * density);
  const dMax = L.fade[1] + 0.09;
  const texScale = Math.sqrt(L.D / 260);

  // depth offset toward the camera for a point `drop` below the ridge at sx
  const spurF = 26 / texScale;
  function offset(sx, drop) {
    // spurs & gullies running downhill (elongated along the fall line). Fine crag
    // detail lives in the shader: geometry noise finer than the mesh aliases into stripes.
    const spur = spurAt(sx, drop) - 0.5;
    const mass = fbm2(n2b, sx * 6, drop * 4, 2) - 0.5;
    return L.D * L.relief * (drop + spur * Math.sqrt(drop) * (L.spurAmp ?? 0.17) + mass * drop * 0.25);
  }
  function spurAt(sx, drop) {
    return ridged2(n2, sx * spurF, drop * spurF * (L.spurAspect || 0.07), 3);
  }
  const tmp = [0, 0, 0];
  function surface(sx, drop, out = [0, 0, 0]) {
    const h = sil(sx);
    const off = offset(sx, drop);
    return designToWorld(sx, h + drop, L.D - off, out);
  }

  const vc = (cols + 1) * (rows + 1);
  const pos = new Float32Array(vc * 3);
  const design = new Float32Array(vc * 2);
  const drops = new Float32Array(vc);
  const fall = new Float32Array(vc * 2);
  const spurs = new Float32Array(vc);
  let k = 0;
  for (let i = 0; i <= cols; i++) {
    const sx = L.x[0] + (span * i) / cols;
    const e = 0.0015;
    const h = sil(sx);
    const s = (sil(sx + e) - sil(sx - e)) / (2 * e) / A0; // silhouette slope in aspect-correct space
    const sgn = Math.sign(s);
    const fx = sgn * Math.min(1, Math.abs(s) * 2);
    const fy = Math.abs(s) + 0.3;
    for (let j = 0; j <= rows; j++, k++) {
      const v = j / rows;
      const drop = dMax * Math.pow(v, 1.75);
      const off = j === 0 ? 0 : offset(sx, drop);
      designToWorld(sx, h + drop, L.D - off, tmp);
      pos[k * 3] = tmp[0];
      pos[k * 3 + 1] = tmp[1];
      pos[k * 3 + 2] = tmp[2];
      design[k * 2] = sx;
      design[k * 2 + 1] = h + drop;
      drops[k] = drop;
      spurs[k] = spurAt(sx, drop);
      // fall line: follows the silhouette tangent near the crest, turns vertical lower down
      const blend = Math.min(1, drop / (dMax * 0.55));
      let ax = fx * (1 - blend);
      let ay = fy * (1 - blend) + blend;
      if (L.strata) { ax = ax * 0.4 + L.strata[0] * 0.6; ay = ay * 0.4 + L.strata[1] * 0.6; }
      const l = Math.hypot(ax, ay) || 1;
      fall[k * 2] = ax / l;
      fall[k * 2 + 1] = ay / l;
    }
  }
  const idx = new Uint32Array(cols * rows * 6);
  let t = 0;
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const a = i * (rows + 1) + j;
      const b = a + rows + 1;
      idx[t++] = a; idx[t++] = b; idx[t++] = a + 1;
      idx[t++] = b; idx[t++] = b + 1; idx[t++] = a + 1;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aDesign', new THREE.BufferAttribute(design, 2));
  geo.setAttribute('aDrop', new THREE.BufferAttribute(drops, 1));
  geo.setAttribute('aFall', new THREE.BufferAttribute(fall, 2));
  geo.setAttribute('aSpur', new THREE.BufferAttribute(spurs, 1));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uLight: { value: new THREE.Color(L.light) },
      uDark: { value: new THREE.Color(L.dark) },
      uSkyTop: { value: new THREE.Color(PALETTE.paper) },
      uSkyBottom: { value: new THREE.Color(PALETTE.paperLow) },
      uFade: { value: new THREE.Vector2(L.fade[0], L.fade[1]) },
      uRim: { value: L.rim },
      uCun: { value: L.cun },
      uSeed: { value: (seed % 97) * 1.37 },
      uRock: { value: L.rock || 0 },
      uPale: { value: 0 },
      uTex: { value: texScale },
      uReveal: { value: 1 },
    },
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -L.D;
  mesh.frustumCulled = false;
  mesh.name = 'mountain:' + L.id;
  return { mesh, surface, sil, layer: L, material: mat, texScale };
}

export function createMountains(quality) {
  const layers = MOUNTAINS.map((L, i) => buildLayer(L, i, quality));
  const group = new THREE.Group();
  for (const l of layers) group.add(l.mesh);
  return {
    group,
    layers,
    setPale(v) {
      for (const l of layers) l.material.uniforms.uPale.value = v;
    },
  };
}

export { PALETTE };
