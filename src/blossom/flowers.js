// GREVIX M4: sakura flowers on the branch, ONE InstancedMesh (one draw) for all flowers,
// half-open flowers and buds.
// The flower mesh (local radius 1, facing +z): 5 cupped petals cut by the shared notched
// petal outline (PETAL_GLSL), a receptacle disc, a pistil, ~20 stamens with anther dots and a
// 5-sepal calyx behind. Per instance: iOpen (0 = closed bud … 1 = fully open: the vertex shader
// folds the petals up about their base hinge and hides the stamens), iFlex/iPhase (wind sway,
// identical to the branch's), iSeed (independent flutter), iFade (atmospheric fade).
import * as THREE from 'three';
import { BLOSSOM, PALETTE } from '../config.js';
import { PETAL_GLSL, SWAY_GLSL, petalGrid, rand } from './shared.js';

const B = BLOSSOM;
const PETAL_R0 = 0.07; // petals start this far from the centre (hinge)
const PETAL_L = 0.93;

// parts: 0 petal, 1 stamen / pistil filament, 2 anther, 3 receptacle, 4 calyx
function flowerGeometry() {
  const pos = [];
  const nrm = [];
  const uv = [];
  const part = [];
  const ang = []; // petal angle (petals) / stamen tip radius share
  const idx = [];
  const rnd = rand(99);
  const push = (x, y, z, nx, ny, nz, u, v, pt, a) => {
    pos.push(x, y, z);
    nrm.push(nx, ny, nz);
    uv.push(u, v);
    part.push(pt);
    ang.push(a);
    return pos.length / 3 - 1;
  };
  // petals
  const g = petalGrid({ nx: 6, ny: 8, margin: 0.02, cup: 0.32, curl: -0.1, ruffle: 0.03 });
  for (let k = 0; k < 5; k++) {
    const phi = (k / 5) * Math.PI * 2 + Math.PI / 2;
    const ax = Math.cos(phi);
    const ay = Math.sin(phi);
    const bx = -ay;
    const by = ax;
    const base = pos.length / 3;
    for (let i = 0; i < g.pos.length / 3; i++) {
      const x = g.pos[i * 3];
      const y = g.pos[i * 3 + 1];
      const z = g.pos[i * 3 + 2] * PETAL_L + 0.012 * k + 0.05 * y * y; // petals rise slightly outward
      const r = PETAL_R0 + y * PETAL_L;
      const nx0 = g.nrm[i * 3];
      const ny0 = g.nrm[i * 3 + 1];
      const nz0 = g.nrm[i * 3 + 2];
      push(ax * r + bx * x * PETAL_L * 0.92, ay * r + by * x * PETAL_L * 0.92, z, ax * ny0 + bx * nx0, ay * ny0 + by * nx0, nz0, g.uv[i * 2], g.uv[i * 2 + 1], 0, phi); // uv stays petal space (outline widened with the mesh)
    }
    for (const j of g.idx) idx.push(base + j);
  }
  // receptacle disc (dark blue-violet centre)
  {
    const c = push(0, 0, 0.03, 0, 0, 1, 0, 0, 3, 0);
    const n = 10;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      push(Math.cos(a) * 0.13, Math.sin(a) * 0.13, 0.025, 0, 0, 1, 1, 0, 3, 0);
    }
    for (let i = 0; i < n; i++) idx.push(c, c + 1 + i, c + 2 + i);
  }
  // thin quad from a to b (width w), facing +z-ish
  const strip = (a, b, w, pt, sh) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    const px = (-dy / l) * w;
    const py = (dx / l) * w;
    const i0 = push(a[0] - px, a[1] - py, a[2], 0, 0, 1, 0, 0, pt, sh);
    push(a[0] + px, a[1] + py, a[2], 0, 0, 1, 1, 0, pt, sh);
    push(b[0] - px, b[1] - py, b[2], 0, 0, 1, 0, 1, pt, sh);
    push(b[0] + px, b[1] + py, b[2], 0, 0, 1, 1, 1, pt, sh);
    idx.push(i0, i0 + 2, i0 + 1, i0 + 1, i0 + 2, i0 + 3);
  };
  const dot = (c, s, pt) => {
    const i0 = push(c[0] - s, c[1] - s, c[2], 0, 0, 1, 0, 0, pt, 1);
    push(c[0] + s, c[1] - s, c[2], 0, 0, 1, 1, 0, pt, 1);
    push(c[0] - s, c[1] + s, c[2], 0, 0, 1, 0, 1, pt, 1);
    push(c[0] + s, c[1] + s, c[2], 0, 0, 1, 1, 1, pt, 1);
    idx.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2);
  };
  // stamens: ~20 filaments fanning out of the centre, anther dots at their tips
  const NS = 20;
  for (let i = 0; i < NS; i++) {
    const a = (i / NS) * Math.PI * 2 + rnd() * 0.25;
    const r = 0.26 + rnd() * 0.16;
    const z = 0.12 + rnd() * 0.08;
    const tip = [Math.cos(a) * r, Math.sin(a) * r, z];
    strip([Math.cos(a) * 0.04, Math.sin(a) * 0.04, 0.04], tip, 0.009, 1, r);
    dot(tip, 0.026, 2);
  }
  // pistil
  strip([0, 0, 0.04], [0.02, 0.05, 0.24], 0.014, 1, 0.1);
  dot([0.02, 0.05, 0.24], 0.022, 2);
  // calyx: 5 small sepals behind, between the petals
  for (let k = 0; k < 5; k++) {
    const phi = ((k + 0.5) / 5) * Math.PI * 2 + Math.PI / 2;
    const ax = Math.cos(phi);
    const ay = Math.sin(phi);
    const i0 = push(-ay * 0.07, ax * 0.07, -0.03, 0, 0, -1, 0, 0, 4, 0);
    push(ay * 0.07, -ax * 0.07, -0.03, 0, 0, -1, 1, 0, 4, 0);
    push(ax * 0.3, ay * 0.3, -0.07, 0, 0, -1, 0.5, 1, 4, 0);
    idx.push(i0, i0 + 2, i0 + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  geo.setAttribute('aAng', new THREE.Float32BufferAttribute(ang, 1));
  geo.setIndex(idx);
  return geo;
}

const VERT = /* glsl */ `
${SWAY_GLSL}
attribute float aPart, aAng;
attribute float iOpen, iFlex, iPhase, iSeed, iFade, iBlur;
varying vec2 vUv; varying vec3 vN; varying vec3 vView; varying float vPart, vOpen, vFade, vSeed, vBlur;
vec3 rotX(vec3 v, float a){ float c = cos(a), s = sin(a); return vec3(v.x, c * v.y - s * v.z, s * v.y + c * v.z); }
vec3 rotY(vec3 v, float a){ float c = cos(a), s = sin(a); return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z); }
void main(){
  vec3 p = position;
  vec3 n = normal;
  float open = iOpen;
  if (aPart < 0.5) {
    // fold the petal up about its base hinge: (along, z) rotated by alpha toward +z
    vec2 a = vec2(cos(aAng), sin(aAng));
    vec2 b = vec2(-a.y, a.x);
    float along = dot(p.xy, a) - ${PETAL_R0.toFixed(3)};
    float across = dot(p.xy, b);
    float len = mix(0.6, 1.0, open);
    along *= len;
    across *= mix(0.75, 1.0, open);
    float al = (1.0 - open) * 1.35;
    float c = cos(al), s = sin(al);
    float al2 = along * c - p.z * s;
    float z2 = along * s + p.z * c;
    p = vec3(a * (al2 + ${PETAL_R0.toFixed(3)}) + b * across, z2);
    float na = dot(n.xy, a), nb = dot(n.xy, b);
    n = vec3(a * (na * c - n.z * s) + b * nb, na * s + n.z * c);
  } else if (aPart < 2.5) {
    p *= smoothstep(0.35, 0.85, open); // stamens tucked inside a bud
  }
  // independent flutter of each flower, stronger toward the twig tips
  float t = uTime * 6.2832;
  float fa = (0.05 + 0.06 * iFlex) * (sin(1.1 * t + iSeed * 40.0) + 0.5 * sin(1.9 * t + iSeed * 17.0));
  float fb = (0.04 + 0.05 * iFlex) * sin(1.4 * t + iSeed * 23.0);
  p = rotY(rotX(p, fa), fb);
  n = rotY(rotX(n, fa), fb);
  vec4 wp = instanceMatrix * vec4(p, 1.0);
  wp.xyz += sway(iFlex, iPhase);
  vec4 mv = modelViewMatrix * wp;
  vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * n);
  vView = -mv.xyz;
  vUv = uv; vPart = aPart; vOpen = open; vFade = iFade; vSeed = iSeed; vBlur = iBlur;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform vec3 uBase, uMid, uTip, uBud, uStamen, uAnther, uCalyx, uSky, uL;
uniform float uNotch, uBinary;
varying vec2 vUv; varying vec3 vN; varying vec3 vView; varying float vPart, vOpen, vFade, vSeed, vBlur;
${PETAL_GLSL}
void main(){
  vec3 N = normalize(vN);
  vec3 V = normalize(vView);
  if (!gl_FrontFacing) N = -N;
  float a = 1.0;
  vec3 col;
  if (vPart < 0.5) {
    float d = petalSdf(vUv, uNotch);
    float w = max(max(fwidth(d), 1e-4) * 0.75, vBlur);
    a = smoothstep(-w, w, d);
    float t = mix(vUv.y, 0.55, clamp(vBlur * 4.0, 0.0, 1.0)); // out of focus: details smear
    col = mix(uBase, uMid, smoothstep(0.0, 0.3, t)); // the deep centre stays a small star
    col = mix(col, uTip, smoothstep(0.38, 0.92, t));
    // fine veins fanning from the base, fading toward the tip
    float hw = max(petalHalfWidth(t), 0.05);
    float vein = abs(sin(vUv.x / hw * 3.1416 * 2.5));
    col *= 1.0 - 0.06 * (1.0 - smoothstep(0.0, 0.25, vein)) * (1.0 - t * 0.7);
    col = mix(col, uBud, (1.0 - smoothstep(0.2, 0.8, vOpen)) * 0.75);
    // a slightly deeper rim separates overlapping petals; per-flower tone variation
    col *= mix(0.84, 1.0, smoothstep(0.0, 0.07, d));
    col *= 0.94 + 0.12 * vSeed;
  } else if (vPart < 1.5) col = uStamen;
  else if (vPart < 2.5) { col = uAnther; a = 1.0 - smoothstep(0.35, 0.5, length(vUv - 0.5)); }
  else if (vPart < 3.5) col = uBase * 0.8;
  else col = uCalyx;
  if (vPart > 0.5 && vPart < 2.5) a *= 1.0 - clamp(vBlur * 6.0, 0.0, 0.85); // stamens dissolve when blurred
  if (a < 0.02) discard;
  // light: wrapped key, translucency when lit from behind, pale fresnel rim
  float ndl = dot(N, uL);
  vec3 lit = col * (0.78 + 0.3 * clamp(ndl * 0.5 + 0.5, 0.0, 1.0));
  if (vPart < 0.5) {
    float trans = clamp(-ndl, 0.0, 1.0);
    lit = mix(lit, uMid * 1.06, trans * 0.3);
    float fr = pow(1.0 - abs(dot(N, V)), 3.0);
    lit = mix(lit, uMid, fr * 0.15);
  }
  lit = mix(lit, uSky, vFade);
  if (uBinary > 0.5 && a < 0.5) discard;
  gl_FragColor = vec4(lit, a);
  #include <colorspace_fragment>
}`;

/**
 * spots: from buildBranch(). msaa: composer multisampling (> 0 → alpha-to-coverage edges, so
 * the instances need no sorting; 0 → alpha-tested edges).
 */
export function createFlowers(spots, { msaa = 4 } = {}) {
  const C = B.colors;
  const geo = flowerGeometry();
  const n = spots.length;
  const open = new Float32Array(n);
  const flex = new Float32Array(n);
  const phase = new Float32Array(n);
  const seed = new Float32Array(n);
  const fade = new Float32Array(n);
  const blur = new Float32Array(n);
  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uTime: { value: 0 },
      uSway: { value: new THREE.Vector4() },
      uBase: { value: new THREE.Color(C.base) },
      uMid: { value: new THREE.Color(C.mid) },
      uTip: { value: new THREE.Color(C.tip) },
      uBud: { value: new THREE.Color(C.bud) },
      uStamen: { value: new THREE.Color(C.stamen) },
      uAnther: { value: new THREE.Color(C.anther) },
      uCalyx: { value: new THREE.Color(C.barkDark) },
      uSky: { value: new THREE.Color(PALETTE.paper) },
      uL: { value: new THREE.Vector3(...B.light).normalize() },
      uNotch: { value: 0.1 },
      uBinary: { value: msaa > 0 ? 0 : 1 },
    },
    side: THREE.DoubleSide,
    transparent: true, // painter's list (after the mountains); depth-tested against the branch
    depthTest: true,
    depthWrite: true,
    // alpha-to-coverage cuts the edge per sample (depth stays right without sorting); normal
    // blending keeps the stored alpha at 1 (NoBlending would leave alpha < 1 at the edges, which
    // the post chain composites as a bright rim)
    blending: THREE.NormalBlending,
    alphaToCoverage: msaa > 0,
  });
  const mesh = new THREE.InstancedMesh(geo, material, n);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const qs = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const z = new THREE.Vector3(0, 0, 1);
  spots.forEach((sp, i) => {
    q.setFromUnitVectors(z, sp.n);
    qs.setFromAxisAngle(z, sp.spin);
    q.multiply(qs);
    s.setScalar(sp.size);
    m.compose(sp.p, q, s);
    mesh.setMatrixAt(i, m);
    open[i] = sp.open;
    flex[i] = sp.flex;
    phase[i] = sp.phase;
    seed[i] = sp.seed;
    fade[i] = sp.fade;
    blur[i] = sp.blur ?? 0;
  });
  geo.setAttribute('iOpen', new THREE.InstancedBufferAttribute(open, 1));
  geo.setAttribute('iFlex', new THREE.InstancedBufferAttribute(flex, 1));
  geo.setAttribute('iPhase', new THREE.InstancedBufferAttribute(phase, 1));
  geo.setAttribute('iSeed', new THREE.InstancedBufferAttribute(seed, 1));
  geo.setAttribute('iFade', new THREE.InstancedBufferAttribute(fade, 1));
  geo.setAttribute('iBlur', new THREE.InstancedBufferAttribute(blur, 1));
  mesh.frustumCulled = false;
  mesh.renderOrder = -B.D + 0.6;
  mesh.name = 'blossom-flowers';
  return { mesh, material, count: n, open: spots.filter((s) => s.open > 0.5).length, buds: spots.filter((s) => s.open <= 0.2).length };
}
