// JS value noise (CPU side, used while building geometry) + the matching GLSL chunk.
import { rng } from './brush.js';

export function makeNoise2(seed = 1) {
  const r = rng(seed);
  const P = new Uint8Array(512);
  const V = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    P[i] = i;
    V[i] = r();
  }
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [P[i], P[j]] = [P[j], P[i]];
  }
  for (let i = 0; i < 256; i++) P[i + 256] = P[i];
  const v = (x, y) => V[P[(P[x & 255] + y) & 511]];
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const u = fx * fx * (3 - 2 * fx);
    const w = fy * fy * (3 - 2 * fy);
    const a = v(xi, yi);
    const b = v(xi + 1, yi);
    const c = v(xi, yi + 1);
    const d = v(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
  };
}

/** Ridged multifractal (Musgrave), sharp crests, returns ~0..1. */
export function ridged2(n2, x, y, oct = 5, lac = 2.1, gain = 0.5, power = 2.2) {
  let sum = 0;
  let amp = 0.5;
  let w = 1;
  let norm = 0;
  for (let i = 0; i < oct; i++) {
    let s = 1 - Math.abs(n2(x, y) * 2 - 1);
    s = Math.pow(s, power) * w;
    w = Math.min(1, Math.max(0, s * 1.6));
    sum += s * amp;
    norm += amp;
    x = x * lac + 17.3;
    y = y * lac + 9.1;
    amp *= gain;
  }
  return sum / norm;
}

export function fbm2(n2, x, y, oct = 4) {
  let s = 0;
  let a = 0.5;
  let norm = 0;
  for (let i = 0; i < oct; i++) {
    s += a * n2(x, y);
    norm += a;
    x = x * 2.03 + 11.7;
    y = y * 2.03 + 5.3;
    a *= 0.5;
  }
  return s / norm;
}

export const GLSL_NOISE = /* glsl */ `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), u.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), u.x), u.y);
}
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ s += a*vnoise(p); p = p*2.03 + vec2(11.7, 5.3); a *= 0.5; } return s/0.9375; }
float fbm3o(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 3; i++){ s += a*vnoise(p); p = p*2.07 + vec2(3.1, 7.7); a *= 0.5; } return s/0.875; }
`;
