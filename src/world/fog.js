import * as THREE from 'three';
import { FOG_BANKS, QUALITY } from '../config.js';
import { rng } from '../shared/brush.js';
import { A0, designToWorld } from './space.js';

// ---------------------------------------------------------------------------
// Pre-generated tileable 3D noise (64³ RGBA8):
//   R: value noise, 8-cell lattice   G: value noise, 16-cell lattice
//   B: inverted Worley, 5 cells       A: inverted Worley, 10 cells
// Sampled at a few scales in the shader → cheap domain-warped Perlin-Worley fbm.
export function createNoiseTexture3D(size = 64) {
  const data = new Uint8Array(size * size * size * 4);
  const r = rng(77);
  const lattice = (cells) => {
    const v = new Float32Array(cells * cells * cells);
    for (let i = 0; i < v.length; i++) v[i] = r();
    return v;
  };
  const L8 = lattice(8);
  const L16 = lattice(16);
  const valueAt = (L, cells, x, y, z) => {
    const fx = (x / size) * cells;
    const fy = (y / size) * cells;
    const fz = (z / size) * cells;
    const x0 = Math.floor(fx), y0 = Math.floor(fy), z0 = Math.floor(fz);
    const tx = fx - x0, ty = fy - y0, tz = fz - z0;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty), sz = tz * tz * (3 - 2 * tz);
    const g = (i, j, k) => L[((i % cells) + cells) % cells + (((j % cells) + cells) % cells) * cells + (((k % cells) + cells) % cells) * cells * cells];
    const l = (a, b, t) => a + (b - a) * t;
    return l(
      l(l(g(x0, y0, z0), g(x0 + 1, y0, z0), sx), l(g(x0, y0 + 1, z0), g(x0 + 1, y0 + 1, z0), sx), sy),
      l(l(g(x0, y0, z0 + 1), g(x0 + 1, y0, z0 + 1), sx), l(g(x0, y0 + 1, z0 + 1), g(x0 + 1, y0 + 1, z0 + 1), sx), sy),
      sz,
    );
  };
  const feature = (cells) => {
    const f = new Float32Array(cells * cells * cells * 3);
    for (let i = 0; i < f.length; i++) f[i] = r();
    return f;
  };
  const F5 = feature(5);
  const F10 = feature(10);
  const worley = (F, cells, x, y, z) => {
    const px = (x / size) * cells, py = (y / size) * cells, pz = (z / size) * cells;
    const cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
    let best = 9;
    for (let k = -1; k <= 1; k++)
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const ix = cx + i, iy = cy + j, iz = cz + k;
          const w = (((ix % cells) + cells) % cells) + (((iy % cells) + cells) % cells) * cells + (((iz % cells) + cells) % cells) * cells * cells;
          const dx = ix + F[w * 3] - px, dy = iy + F[w * 3 + 1] - py, dz = iz + F[w * 3 + 2] - pz;
          const d = dx * dx + dy * dy + dz * dz;
          if (d < best) best = d;
        }
    return 1 - Math.min(1, Math.sqrt(best));
  };
  let o = 0;
  for (let z = 0; z < size; z++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        data[o++] = valueAt(L8, 8, x, y, z) * 255;
        data[o++] = valueAt(L16, 16, x, y, z) * 255;
        data[o++] = worley(F5, 5, x, y, z) * 255;
        data[o++] = worley(F10, 10, x, y, z) * 255;
      }
  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

const VERT = /* glsl */ `
attribute vec2 aDesign;
varying vec2 vDesign;
void main(){ vDesign = aDesign; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const FRAG = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uNoise;
uniform float uTime, uSpeed, uDensity, uScale, uSeed, uWisp, uOctaves, uReveal;
uniform vec2 uBand;
uniform vec3 uLit, uShade;
varying vec2 vDesign;

float cloud(vec2 p){
  vec3 q = vec3(p * vec2(1.0, 1.55) * uScale, uSeed + uTime * 0.008);
  q.x += uTime * uSpeed;
  vec2 w = texture(uNoise, q * 0.21 + vec3(0.13, 0.71, 0.4)).rg - 0.5;   // gentle warp
  q.xy += w * 0.32;
  vec4 a = texture(uNoise, q * 0.5);
  float billow = a.b * 0.62 + a.a * 0.18;                                  // Worley lobes = round puffs
  if (uOctaves > 2.5) { vec4 b = texture(uNoise, q * 1.13 + 0.37); billow += b.b * 0.2; } else billow += 0.1;
  if (uOctaves > 3.5) { vec4 c = texture(uNoise, q * 2.6 + 0.11); billow = billow * 0.9 + c.a * 0.1; }
  return billow * 0.82 + a.r * 0.18;
}
float gTopShift;
float coverage(float y){
  float t = (y - uBand.x - gTopShift) / (uBand.y - uBand.x);
  // puffy tops at the band's upper edge; the bank fills everything below it
  return clamp(smoothstep(-0.1, 1.0, t) * mix(1.0, 0.55, uWisp), 0.0, 1.0);
}
float density(vec2 p, float y){
  float cov = coverage(y);
  return smoothstep(1.0 - cov, 1.0 - cov + 0.2, cloud(p));
}
void main(){
  vec2 p = vec2(vDesign.x * ${A0.toFixed(5)}, vDesign.y);
  // undulating bank tops: mist rises in some valleys and sinks in others
  vec4 lf = texture(uNoise, vec3(vDesign.x * 0.55 + uSeed * 3.0 + uTime * uSpeed * 0.15, 0.37, uSeed));
  gTopShift = (lf.r - 0.5) * 0.07 * (uBand.y - uBand.x) / 0.11;
  float d0 = density(p, vDesign.y);
  if (d0 * uDensity < 0.003) discard;
  // two-step light march toward the sky: lit tops, blue-grey undersides
  float d1 = density(p + vec2(0.004, -0.014), vDesign.y - 0.014);
  float d2 = density(p + vec2(0.01, -0.04), vDesign.y - 0.04);
  float occl = clamp(d1 * 0.55 + d2 * 0.45, 0.0, 1.0);
  float t = (vDesign.y - uBand.x) / (uBand.y - uBand.x);
  float shade = clamp(occl * 0.95 - (1.0 - d0) * 0.25 + smoothstep(0.6, 1.0, t) * 0.12, 0.0, 1.0);
  vec3 col = mix(uLit, uShade, shade * 0.8);
  float body = 0.6 + 0.4 * cloud(p * 1.7 + 3.1);                          // texture inside the bank
  gl_FragColor = vec4(col, d0 * body * uDensity * uReveal);
  #include <colorspace_fragment>
}`;

export function createFog(quality = 'high') {
  const tex = createNoiseTexture3D(64);
  const group = new THREE.Group();
  const mats = [];
  const tmp = [0, 0, 0];
  const octaves = QUALITY.levels[quality].fogOctaves;
  FOG_BANKS.forEach((F, i) => {
    const x0 = -0.45, x1 = 1.45;
    const y0 = F.band[0] - 0.02, y1 = 1.12; // banks extend to the bottom: no visible lower edge
    const cols = 4, rows = 2;
    const pos = [];
    const des = [];
    for (let r = 0; r <= rows; r++)
      for (let c = 0; c <= cols; c++) {
        const sx = x0 + ((x1 - x0) * c) / cols;
        const sy = y0 + ((y1 - y0) * r) / rows;
        designToWorld(sx, sy, F.D, tmp);
        pos.push(...tmp);
        des.push(sx, sy);
      }
    const index = [];
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const a = r * (cols + 1) + c;
        index.push(a, a + cols + 1, a + 1, a + 1, a + cols + 1, a + cols + 2);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aDesign', new THREE.Float32BufferAttribute(des, 2));
    geo.setIndex(index);
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uNoise: { value: tex },
        uTime: { value: 0 },
        uSpeed: { value: F.speed },
        uDensity: { value: F.density },
        uScale: { value: F.scale },
        uSeed: { value: i * 0.173 },
        uWisp: { value: F.wisp || 0 },
        uOctaves: { value: octaves },
        uBand: { value: new THREE.Vector2(F.band[0], F.band[1]) },
        uLit: { value: new THREE.Color('#FAFBFD') },
        uShade: { value: new THREE.Color('#D9E0EA') },
        uReveal: { value: 1 },
      },
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = -F.D;
    mesh.frustumCulled = false;
    mesh.name = 'fog:' + F.D;
    group.add(mesh);
    mats.push(mat);
  });
  return {
    group,
    texture: tex,
    update(t) {
      for (const m of mats) m.uniforms.uTime.value = t;
    },
    setOctaves(n) {
      for (const m of mats) m.uniforms.uOctaves.value = n;
    },
  };
}
