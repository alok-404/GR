import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from '../shared/brush.js';
import { GLSL_NOISE } from '../shared/noise.js';
import { pxToWorld, hToWorld, designToWorld } from './space.js';

// ===========================================================================
// 1) Instanced sumi-e tree MARKS for the ridges and slopes (thousands, 1 draw/layer)
// ===========================================================================
const CELL = 64;
const ACOLS = 8;
const AROWS = 2;
let atlasTex = null;

function dab(ctx, x, y, rx, ry, a) {
  ctx.globalAlpha = a;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawPineMark(ctx, ox, r) {
  const cx = ox + CELL / 2 + (r() - 0.5) * 6;
  const by = CELL - 2;
  const h = CELL * (0.72 + r() * 0.24);
  const lean = (r() - 0.5) * 10;
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1.6 + r();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.moveTo(cx, by);
  ctx.quadraticCurveTo(cx + lean * 0.3, by - h * 0.5, cx + lean, by - h * 0.92);
  ctx.stroke();
  const tiers = 3 + Math.floor(r() * 3);
  for (let k = 0; k < tiers; k++) {
    const t = k / (tiers - 1);
    const y = by - h * (0.32 + 0.6 * t);
    const x = cx + lean * (0.3 + 0.7 * t) + (r() - 0.5) * 6;
    const w = (CELL * 0.42) * (1 - 0.55 * t) * (0.7 + r() * 0.5);
    for (let m = 0; m < 26; m++) {
      const u = (r() - 0.5) * 2;
      dab(ctx, x + u * w * 0.5, y + (r() - 0.6) * 4 * (1 - Math.abs(u) * 0.6), 2 + r() * 3, 1.2 + r() * 2, 0.55 + r() * 0.45);
    }
  }
}

function drawConiferMark(ctx, ox, r) {
  const cx = ox + CELL / 2;
  const by = CELL - 2;
  const h = CELL * (0.75 + r() * 0.2);
  const w = CELL * (0.28 + r() * 0.12);
  for (let m = 0; m < 90; m++) {
    const t = r();
    const y = by - h * 0.12 - t * h * 0.86;
    const half = w * (1 - t) * 0.5 + 1;
    dab(ctx, cx + (r() - 0.5) * 2 * half, y, 1.5 + r() * 2.5, 1 + r() * 1.6, 0.6 + r() * 0.4);
  }
  ctx.fillRect(cx - 1, by - h * 0.15, 2, h * 0.15);
}

function drawRoundMark(ctx, ox, r) {
  const cx = ox + CELL / 2;
  const by = CELL - 2;
  const h = CELL * (0.55 + r() * 0.3);
  const w = CELL * (0.35 + r() * 0.25);
  ctx.fillRect(cx - 1, by - h * 0.35, 2, h * 0.35);
  for (let m = 0; m < 70; m++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r());
    dab(ctx, cx + Math.cos(a) * d * w * 0.5, by - h * 0.62 + Math.sin(a) * d * h * 0.36, 2 + r() * 3.5, 2 + r() * 3, 0.5 + r() * 0.5);
  }
}

export function getTreeAtlas() {
  if (atlasTex) return atlasTex;
  const c = document.createElement('canvas');
  c.width = CELL * ACOLS;
  c.height = CELL * AROWS;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  const r = rng(555);
  for (let i = 0; i < ACOLS * AROWS; i++) {
    ctx.save();
    ctx.translate(0, Math.floor(i / ACOLS) * CELL);
    const ox = (i % ACOLS) * CELL;
    ctx.beginPath();
    ctx.rect(ox, 0, CELL, CELL);
    ctx.clip();
    if (i % 3 === 0) drawPineMark(ctx, ox, r);
    else if (i % 3 === 1) drawConiferMark(ctx, ox, r);
    else drawRoundMark(ctx, ox, r);
    ctx.restore();
  }
  atlasTex = new THREE.CanvasTexture(c);
  atlasTex.colorSpace = THREE.NoColorSpace;
  atlasTex.generateMipmaps = true;
  atlasTex.minFilter = THREE.LinearMipmapLinearFilter;
  atlasTex.anisotropy = 4;
  return atlasTex;
}

const MARK_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec2 iSize;
attribute float iVar;
attribute float iDrop;
attribute vec2 iDesign;
uniform float uTime;
varying vec2 vUv;
varying float vDrop;
varying vec2 vDesign;
void main(){
  vUv = vec2((mod(iVar, ${ACOLS}.0) + uv.x) / ${ACOLS}.0, (floor(iVar / ${ACOLS}.0) + (1.0 - uv.y)) / ${AROWS}.0);
  vUv.y = 1.0 - vUv.y;
  vDrop = iDrop; vDesign = iDesign;
  vec3 p = iPos + vec3(position.x * iSize.x, position.y * iSize.y, 0.0);
  p.x += sin(uTime * 0.9 + iPos.x * 0.7) * 0.012 * iSize.x * position.y; // tiny sway at the crown
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const MARK_FRAG = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec3 uInk, uMist;
uniform vec2 uFade;
uniform float uOpacity, uPale, uReveal;
varying vec2 vUv;
varying float vDrop;
varying vec2 vDesign;
${GLSL_NOISE}
void main(){
  float a = texture2D(uAtlas, vUv).a;
  if (a < 0.02) discard;
  float fn = fbm(vec2(vDesign.x * 14.2, vDesign.y * 21.0));
  float fade = smoothstep(uFade.x, uFade.y, vDrop + (fn - 0.5) * (uFade.y - uFade.x) * 1.1);
  vec3 col = mix(uInk, uMist, fade * 0.9 + uPale);
  gl_FragColor = vec4(col, a * uOpacity * (1.0 - fade) * uReveal);
  #include <colorspace_fragment>
}`;

/** Scatter instanced tree marks along a mountain layer's ridge and slopes. */
export function createTreeMarks(layerObj, seed) {
  const L = layerObj.layer;
  const T = L.trees;
  if (!T || !T.n) return null;
  const r = rng(seed);
  const n = T.n;
  const iPos = new Float32Array(n * 3);
  const iSize = new Float32Array(n * 2);
  const iVar = new Float32Array(n);
  const iDrop = new Float32Array(n);
  const iDesign = new Float32Array(n * 2);
  const xs0 = Math.max(L.x[0], -0.25);
  const xs1 = Math.min(L.x[1], 1.25);
  const p = [0, 0, 0];
  let count = 0;
  for (let i = 0; i < n * 3 && count < n; i++) {
    const sx = xs0 + r() * (xs1 - xs0);
    const onRidge = r() < T.ridge;
    // clusters: ridge trees hug the crest; slope trees fill the upper body
    const drop = onRidge ? 0.0015 + Math.pow(r(), 2.5) * 0.014 : 0.01 + Math.pow(r(), 1.2) * L.fade[0] * 1.1;
    const slope = !onRidge;
    if (drop > L.fade[1] * 0.8) continue;
    const px = T.px[0] + (T.px[1] - T.px[0]) * Math.pow(r(), 1.5);
    const h = layerObj.sil(sx);
    layerObj.surface(sx, drop, p);
    const D = -p[2];
    const hw = pxToWorld(px, D);
    iPos[count * 3] = p[0];
    iPos[count * 3 + 1] = p[1] - hw * 0.12; // root slightly below the surface line
    iPos[count * 3 + 2] = p[2] + 0.01;
    const k2 = slope ? 0.7 : 1;
    iSize[count * 2] = hw * (0.8 + r() * 0.5) * k2;
    iSize[count * 2 + 1] = hw * k2;
    iVar[count] = Math.floor(r() * ACOLS * AROWS);
    iDrop[count] = drop;
    iDesign[count * 2] = sx;
    iDesign[count * 2 + 1] = h + drop;
    count++;
  }
  const base = new THREE.PlaneGeometry(1, 1);
  base.translate(0, 0.5, 0);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.getAttribute('position'));
  geo.setAttribute('uv', base.getAttribute('uv'));
  geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(iPos, 3));
  geo.setAttribute('iSize', new THREE.InstancedBufferAttribute(iSize, 2));
  geo.setAttribute('iVar', new THREE.InstancedBufferAttribute(iVar, 1));
  geo.setAttribute('iDrop', new THREE.InstancedBufferAttribute(iDrop, 1));
  geo.setAttribute('iDesign', new THREE.InstancedBufferAttribute(iDesign, 2));
  geo.instanceCount = count;
  const ink = new THREE.Color(L.dark).lerp(new THREE.Color('#1B2A47'), L.D < 400 ? 0.45 : 0.2);
  const mat = new THREE.ShaderMaterial({
    vertexShader: MARK_VERT,
    fragmentShader: MARK_FRAG,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uAtlas: { value: getTreeAtlas() },
      uInk: { value: ink },
      uMist: { value: new THREE.Color('#EFF2F7') },
      uFade: { value: layerObj.material.uniforms.uFade.value },
      uOpacity: { value: L.D > 500 ? 0.7 : 0.92 },
      uPale: layerObj.material.uniforms.uPale,
      uReveal: layerObj.material.uniforms.uReveal,
      uTime: { value: 0 },
    },
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -L.D + 0.5;
  mesh.name = 'trees:' + L.id;
  return { mesh, material: mat };
}

// ===========================================================================
// 2) Hero PINES: individually modelled 3D bonsai / sumi-e pines.
//    Trunk + branches are real tapered 3D tubes. Foliage = camera-facing
//    needle-tuft sprites placed on 3D cloud pads (classic stylized-tree
//    technique): true parallax and sway, with painterly jagged edges.
// ===========================================================================
function taperedTube(curve, seg, radial, r0, r1) {
  const g = new THREE.TubeGeometry(curve, seg, 1, radial, false);
  const pos = g.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const c = curve.getPointAt(t);
    const rad = r0 + (r1 - r0) * Math.pow(t, 0.8);
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      v.fromBufferAttribute(pos, k).sub(c).multiplyScalar(rad).add(c);
      pos.setXYZ(k, v.x, v.y, v.z);
    }
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g.toNonIndexed();
}

/** Skeleton of one pine (unit height, base at origin): tube geometries + foliage pads. */
export function pineSkeleton(seed, { spread = 1, tiers = 4, lean = 0 } = {}) {
  const r = rng(seed);
  const tubes = [];
  const pads = [];
  const pts = [];
  let x = 0;
  let z = 0;
  const lx = lean + (r() - 0.5) * 0.35;
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    x += lx * 0.12 + (r() - 0.5) * 0.07;
    z += (r() - 0.5) * 0.05;
    pts.push(new THREE.Vector3(x, t * 0.78, z));
  }
  const trunk = new THREE.CatmullRomCurve3(pts);
  tubes.push(taperedTube(trunk, 20, 6, 0.042, 0.01));
  const top = trunk.getPointAt(1);
  // crown: a few clumps around the leader
  for (let k = 0; k < 3; k++) {
    pads.push({ c: top.clone().add(new THREE.Vector3((r() - 0.5) * 0.16 * spread, 0.01 + r() * 0.04, (r() - 0.5) * 0.08)), R: (0.08 + r() * 0.04) * spread });
  }
  // horizontal branches; needle clumps sit along the outer half of each branch,
  // leaving the trunk and branch structure visible between them
  for (let k = 0; k < tiers; k++) {
    const t = 0.45 + (0.48 * k) / Math.max(1, tiers - 1) + (r() - 0.5) * 0.05;
    const s = trunk.getPointAt(Math.min(0.97, t));
    const dir = (k % 2 ? 1 : -1) * (0.6 + r() * 0.4);
    const len = (0.4 + r() * 0.25) * spread * (1.2 - t * 0.55);
    const end = new THREE.Vector3(s.x + dir * len, s.y - 0.02 + r() * 0.06, s.z + (r() - 0.5) * 0.16);
    const mid = new THREE.Vector3((s.x + end.x) / 2, s.y + 0.04 + r() * 0.03, (s.z + end.z) / 2);
    const bc = new THREE.QuadraticBezierCurve3(s, mid, end);
    tubes.push(taperedTube(bc, 8, 5, 0.018, 0.006));
    const nc = 3 + Math.floor(r() * 3);
    for (let j = 0; j < nc; j++) {
      const u = 0.4 + (0.6 * j) / Math.max(1, nc - 1);
      const c = bc.getPoint(u).add(new THREE.Vector3(0, 0.015 + r() * 0.02, (r() - 0.5) * 0.06));
      pads.push({ c, R: (0.065 + r() * 0.045) * spread * (j === nc - 1 ? 1.25 : 1) });
    }
  }
  return { tubes, pads, rand: r };
}

// ---- needle-cluster atlas ---------------------------------------------------
// Each cell is one foliage cluster painted the sumi-e way: 3–5 large radial
// needle fans over a dark connecting body. Fans are large relative to the cell
// so the bumpy silhouette survives at the ~15 px the clusters occupy on screen.
const TUFT_W = 256;
const TUFT_H = 128;
const TUFTS = 6;
let tuftTex = null;
function getTuftAtlas() {
  if (tuftTex) return tuftTex;
  const c = document.createElement('canvas');
  c.width = TUFT_W * TUFTS;
  c.height = TUFT_H;
  const ctx = c.getContext('2d');
  const r = rng(808);
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#fff';
  ctx.lineCap = 'round';
  for (let i = 0; i < TUFTS; i++) {
    const ox = i * TUFT_W;
    const base = TUFT_H * 0.7;
    const nf = 3 + Math.floor(r() * 3);
    const fans = [];
    for (let k = 0; k < nf; k++) {
      const fx = ox + TUFT_W * (0.16 + (0.68 * (k + 0.5 * r())) / nf);
      const fr = TUFT_W * (0.11 + r() * 0.07);
      fans.push([fx, base - r() * TUFT_H * 0.22, fr]);
    }
    // connecting body with an irregular underside
    for (let m = 0; m < 50; m++) {
      const [fx, fy, fr] = fans[Math.floor(r() * nf)];
      dab(ctx, fx + (r() - 0.5) * fr * 1.6, fy + r() * fr * 0.35, fr * (0.25 + r() * 0.3), fr * (0.12 + r() * 0.12), 0.55 + r() * 0.4);
    }
    // radial needle fans (upper arc), dense at the core, feathered at the tips
    for (const [fx, fy, fr] of fans) {
      dab(ctx, fx, fy, fr * 0.42, fr * 0.26, 0.95);
      for (let m = 0; m < 70; m++) {
        const ang = Math.PI * (1.08 + r() * 0.84); // ~195°..345°, pointing up and out
        const len = fr * (0.7 + r() * 0.4);
        ctx.globalAlpha = 0.55 + r() * 0.45;
        ctx.lineWidth = 2 + r() * 2.5;
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.lineTo(fx + Math.cos(ang) * len, fy + Math.sin(ang) * len * 0.8);
        ctx.stroke();
      }
    }
  }
  tuftTex = new THREE.CanvasTexture(c);
  tuftTex.colorSpace = THREE.NoColorSpace;
  tuftTex.anisotropy = 4;
  return tuftTex;
}

const TRUNK_VERT = /* glsl */ `
uniform float uTime;
attribute float aH;
varying vec3 vN;
varying float vScreenY;
void main(){
  vec3 p = position;
  p.x += sin(uTime * 0.8 + p.x * 0.4) * 0.02 * aH * aH;
  vN = normalize(normalMatrix * normal);
  vec4 c = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  vScreenY = 0.5 - 0.5 * c.y / c.w;
  gl_Position = c;
}`;
const TRUNK_FRAG = /* glsl */ `
uniform vec3 uTrunk, uLit, uMist;
uniform vec2 uFogY;
uniform float uPale, uReveal;
varying vec3 vN;
varying float vScreenY;
void main(){
  vec3 N = normalize(vN);
  float lit = smoothstep(-0.2, 0.9, dot(N, normalize(vec3(-0.6, 0.7, 0.45))));
  vec3 col = mix(uTrunk * 0.8, uLit, lit * 0.6);
  float fade = smoothstep(uFogY.x, uFogY.y, vScreenY);
  col = mix(col, uMist, clamp(fade + uPale, 0.0, 1.0));
  gl_FragColor = vec4(col, uReveal * (1.0 - smoothstep(0.9, 1.0, fade)));
  #include <colorspace_fragment>
}`;

const TUFT_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec2 iSize;
attribute float iVar;
attribute float iTop;
attribute float iH;
uniform float uTime;
varying vec2 vUv;
varying vec2 vLocal;
varying float vTop;
varying float vScreenY;
void main(){
  vLocal = uv;
  vUv = vec2((iVar + uv.x) / ${TUFTS}.0, uv.y);
  vTop = iTop;
  vec3 wp = iPos;
  wp.x += (sin(uTime * 0.8 + iPos.x * 0.4) * 0.02 + sin(uTime * 2.3 + iPos.y * 3.0) * 0.004) * iH * iH;
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  mv.xy += (uv - vec2(0.5, 0.3)) * iSize;
  vec4 c = projectionMatrix * mv;
  vScreenY = 0.5 - 0.5 * c.y / c.w;
  gl_Position = c;
}`;
const TUFT_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uDark, uLit, uMist;
uniform vec2 uFogY;
uniform float uPale, uReveal;
varying vec2 vUv;
varying vec2 vLocal;
varying float vTop;
varying float vScreenY;
void main(){
  float a = texture2D(uMap, vUv).a;
  if (a < 0.08) discard;
  // pad shading: lit crown, dark underside, key light from the left
  float l = clamp(vTop * 0.35 + (vLocal.y - 0.55) * 0.9 + (0.5 - vLocal.x) * 0.25, 0.0, 1.0);
  vec3 col = mix(uDark, uLit, l * l * 0.5);
  float fade = smoothstep(uFogY.x, uFogY.y, vScreenY);
  col = mix(col, uMist, clamp(fade + uPale, 0.0, 1.0));
  gl_FragColor = vec4(col, a * uReveal * (1.0 - smoothstep(0.9, 1.0, fade)));
  #include <colorspace_fragment>
}`;

/**
 * Places hero pines. `items` = [[sx, sy(base), height(design)]...] at depth D.
 */
export function createPines(items, D, seed, { fogY = [0.9, 1.05], dark = '#16223A', lit = '#6C809F', trunk = '#24324D' } = {}) {
  const group = new THREE.Group();
  const tubes = [];
  const tuftPos = [];
  const tuftSize = [];
  const tuftVar = [];
  const tuftTop = [];
  const tuftH = [];
  const p = [0, 0, 0];
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  items.forEach(([sx, sy, h], i) => {
    const d = D - (i % 3) * 0.6;
    designToWorld(sx, sy, d, p);
    const scale = hToWorld(h, d);
    const sk = pineSkeleton(seed + i * 13, { spread: 0.95 + (i % 3) * 0.15, tiers: 3 + (i % 3), lean: i % 2 ? 0.25 : -0.2 });
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (i * 1.7) % Math.PI);
    m4.compose(new THREE.Vector3(p[0], p[1], p[2]), q, new THREE.Vector3(scale, scale, scale));
    for (const g of sk.tubes) {
      const n = g.getAttribute('position').count;
      const hAttr = new Float32Array(n);
      for (let k = 0; k < n; k++) hAttr[k] = g.getAttribute('position').getY(k) * scale;
      g.setAttribute('aH', new THREE.BufferAttribute(hAttr, 1));
      g.applyMatrix4(m4);
      tubes.push(g);
    }
    const r = sk.rand;
    for (const pad of sk.pads) {
      const n = pad.R > 0.1 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const lx = (k - (n - 1) / 2) * pad.R * 1.1 + (r() - 0.5) * pad.R * 0.3;
        const lz = (r() - 0.5) * pad.R * 0.4;
        const ly = (r() - 0.3) * pad.R * 0.25;
        v.set(pad.c.x + lx, pad.c.y + ly, pad.c.z + lz).applyMatrix4(m4);
        tuftPos.push(v.x, v.y, v.z);
        const w = pad.R * (3.0 + r() * 0.8) * scale;
        tuftSize.push(w, w * 0.62);
        tuftVar.push(Math.floor(r() * TUFTS));
        tuftTop.push(Math.min(1, Math.max(0, 0.5 + ly / (pad.R * 0.4))));
        tuftH.push((pad.c.y + ly) * scale);
      }
    }
  });
  const trunkGeo = mergeGeometries(tubes, false);
  const uniforms = {
    uTime: { value: 0 },
    uPale: { value: 0 },
    uReveal: { value: 1 },
    uFogY: { value: new THREE.Vector2(fogY[0], fogY[1]) },
    uMist: { value: new THREE.Color('#EFF2F7') },
  };
  const trunkMat = new THREE.ShaderMaterial({
    vertexShader: TRUNK_VERT,
    fragmentShader: TRUNK_FRAG,
    transparent: true,
    uniforms: { ...uniforms, uTrunk: { value: new THREE.Color(trunk) }, uLit: { value: new THREE.Color(lit) } },
  });
  const trunkMesh = new THREE.Mesh(trunkGeo, trunkMat);
  trunkMesh.renderOrder = -D + 1;
  trunkMesh.frustumCulled = false;
  group.add(trunkMesh);

  const base = new THREE.PlaneGeometry(1, 1);
  const tg = new THREE.InstancedBufferGeometry();
  tg.index = base.index;
  tg.setAttribute('position', base.getAttribute('position'));
  tg.setAttribute('uv', base.getAttribute('uv'));
  tg.setAttribute('iPos', new THREE.InstancedBufferAttribute(new Float32Array(tuftPos), 3));
  tg.setAttribute('iSize', new THREE.InstancedBufferAttribute(new Float32Array(tuftSize), 2));
  tg.setAttribute('iVar', new THREE.InstancedBufferAttribute(new Float32Array(tuftVar), 1));
  tg.setAttribute('iTop', new THREE.InstancedBufferAttribute(new Float32Array(tuftTop), 1));
  tg.setAttribute('iH', new THREE.InstancedBufferAttribute(new Float32Array(tuftH), 1));
  tg.instanceCount = tuftVar.length;
  const tuftMat = new THREE.ShaderMaterial({
    vertexShader: TUFT_VERT,
    fragmentShader: TUFT_FRAG,
    transparent: true,
    depthWrite: false,
    uniforms: { ...uniforms, uMap: { value: getTuftAtlas() }, uDark: { value: new THREE.Color(dark) }, uLit: { value: new THREE.Color(lit) } },
  });
  // shared uniform objects so one update drives both materials
  for (const k of Object.keys(uniforms)) tuftMat.uniforms[k] = trunkMat.uniforms[k];
  const tuftMesh = new THREE.Mesh(tg, tuftMat);
  tuftMesh.renderOrder = -D + 1.1;
  tuftMesh.frustumCulled = false;
  group.add(tuftMesh);
  return { group, material: trunkMat, tuftMaterial: tuftMat, count: tuftVar.length };
}
