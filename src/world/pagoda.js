import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PAGODA } from '../config.js';
import { GLSL_NOISE } from '../shared/noise.js';
import { designToWorld, hToWorld } from './space.js';
import { createPines } from './trees.js';

// Concave hip roof with up-swept corners (unit-agnostic). Square grid over the
// footprint; r = Chebyshev distance gives the hip creases along the diagonals.
function roofGeometry({ a, b, h, up, N = 24 }) {
  const pos = [];
  const idx = [];
  for (let j = 0; j <= N; j++)
    for (let i = 0; i <= N; i++) {
      const x = (i / N) * 2 - 1;
      const z = (j / N) * 2 - 1;
      const r = Math.max(Math.abs(x), Math.abs(z));
      const rt = b / a;
      const t = Math.max(0, (r - rt) / (1 - rt));
      let y = h * Math.pow(1 - t, 1.8); // concave sweep
      const corner = Math.pow(Math.min(Math.abs(x), Math.abs(z)), 4);
      y += up * corner * Math.pow(t, 2.5);
      pos.push(x * a, y, z * a);
    }
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const p = j * (N + 1) + i;
      idx.push(p, p + N + 1, p + 1, p + 1, p + N + 1, p + N + 2);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function kind(g, k) {
  g = g.index ? g.toNonIndexed() : g;
  if (g.getAttribute('uv')) g.deleteAttribute('uv');
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  g.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(k), 1));
  return g;
}

/** Unit pagoda: height 1, base centred at the origin. Kinds: 0 roof, 1 wall, 2 base/rail, 3 finial */
export function pagodaGeometry() {
  const parts = [];
  const box = (w, h, y, k, d = w) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(0, y + h / 2, 0);
    parts.push(kind(g, k));
  };
  // stone podium + steps
  box(0.66, 0.035, 0, 2);
  box(0.58, 0.03, 0.035, 2);
  const tiers = [
    { w: 0.40, h: 0.15, roofA: 0.36, roofH: 0.07, up: 0.05 },
    { w: 0.32, h: 0.11, roofA: 0.30, roofH: 0.065, up: 0.045 },
    { w: 0.25, h: 0.10, roofA: 0.25, roofH: 0.11, up: 0.04, top: true },
  ];
  let y = 0.065;
  for (const t of tiers) {
    box(t.w, t.h, y, 1);
    // balcony rail: a thin pale band around the body
    box(t.w + 0.06, 0.012, y + 0.012, 2);
    y += t.h;
    const roof = roofGeometry({ a: t.roofA, b: t.top ? 0.002 : t.w * 0.42, h: t.roofH, up: t.up });
    roof.translate(0, y - 0.01, 0);
    parts.push(kind(roof, 0));
    y += t.top ? t.roofH : t.roofH * 0.55;
  }
  // sorin (finial): mast, rings, jewel
  const mast = new THREE.CylinderGeometry(0.009, 0.012, 0.2, 6);
  mast.translate(0, y + 0.08, 0);
  parts.push(kind(mast, 3));
  for (let i = 0; i < 5; i++) {
    const ring = new THREE.TorusGeometry(0.022 - i * 0.002, 0.005, 4, 10);
    ring.rotateX(Math.PI / 2);
    ring.translate(0, y + 0.03 + i * 0.028, 0);
    parts.push(kind(ring, 3));
  }
  const jewel = new THREE.SphereGeometry(0.016, 8, 6);
  jewel.translate(0, y + 0.2, 0);
  parts.push(kind(jewel, 3));
  const g = mergeGeometries(parts, false);
  g.computeBoundingBox();
  const s = 1 / g.boundingBox.max.y;
  g.scale(s, s, s);
  return g;
}

const VERT = /* glsl */ `
attribute float aKind;
varying float vKind;
varying vec3 vN;
varying vec3 vObj;
varying vec3 vView;
void main(){
  vKind = aKind; vObj = position;
  vN = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform vec3 uInk, uWall, uPale3, uMist;
uniform float uHaze, uPale, uReveal;
varying float vKind;
varying vec3 vN;
varying vec3 vObj;
varying vec3 vView;
${GLSL_NOISE}
void main(){
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 L = normalize(vec3(-0.6, 0.7, 0.45));
  float lit = smoothstep(-0.2, 0.95, dot(N, L));
  vec3 col;
  if (vKind < 0.5) {               // roofs: dark ink, lighter tops, darkest undersides
    col = mix(uInk * 0.8, uWall, lit * 0.55 * smoothstep(-0.2, 0.6, N.y));
  } else if (vKind < 1.5) {        // walls: columns + dark openings
    float cols = step(0.55, fract((vObj.x + vObj.z) * 42.0));
    float band = step(0.35, fract(vObj.y * 9.0));
    col = mix(uWall, uInk, cols * 0.5 + band * 0.15);
    col = mix(col * 0.75, col, lit);
  } else if (vKind < 2.5) {        // podium + balcony rails: pale
    col = mix(uWall, uPale3, lit);
  } else {
    col = mix(uInk, uWall, lit * 0.6);
  }
  float rim = pow(1.0 - clamp(dot(N, normalize(vView)), 0.0, 1.0), 3.0);
  col += rim * 0.16 * vec3(0.82, 0.87, 0.95);               // slight cool rim light
  col = mix(col, uMist, uHaze + uPale);
  gl_FragColor = vec4(col, uReveal);
  #include <colorspace_fragment>
}`;

export function createPagoda() {
  const group = new THREE.Group();
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthTest: true,
    depthWrite: true,
    side: THREE.DoubleSide,
    uniforms: {
      uInk: { value: new THREE.Color('#1F2D4A') },
      uWall: { value: new THREE.Color('#52668A') },
      uPale3: { value: new THREE.Color('#8496B0') },
      uMist: { value: new THREE.Color('#F2F4F7') },
      uHaze: { value: 0.06 },
      uPale: { value: 0 },
      uReveal: { value: 1 },
    },
  });
  const mesh = new THREE.Mesh(pagodaGeometry(), mat);
  const p = designToWorld(PAGODA.x, PAGODA.y, PAGODA.D);
  const s = hToWorld(PAGODA.height, PAGODA.D);
  mesh.scale.setScalar(s);
  mesh.position.set(p[0], p[1], p[2]);
  mesh.rotation.y = Math.PI / 4 + 0.12; // three-quarter view, like the reference
  mesh.rotation.x = 0.06;
  mesh.renderOrder = -PAGODA.D;
  mesh.frustumCulled = false;
  group.add(mesh);
  const pines = createPines(PAGODA.pines, PAGODA.D - 1, 900, { fogY: [0.62, 0.72], dark: '#2A3B5C', lit: '#7C8FAD', trunk: '#3A4B6A' });
  pines.group.children.forEach((m, i) => (m.renderOrder = -PAGODA.D + 0.5 + i * 0.1));
  group.add(pines.group);
  return { group, material: mat, pines };
}
