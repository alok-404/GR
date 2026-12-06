import * as THREE from 'three';
import { ENSO, PALETTE } from '../config.js';
import { bristleStroke, ensoPath, rng } from '../shared/brush.js';
import { GLSL_NOISE } from '../shared/noise.js';
import { designToWorld, A0, TAN } from './space.js';

// Large faint dry-brush enso. Rasterized once from the bristle model; the
// shader reveals it along the stroke (polar progress) so it "draws itself".
function paintEnso(size = 1024) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const R = size * 0.39;
  const W = R * ENSO.width;
  const path = ensoPath({ cx: size / 2, cy: size / 2, r: R, start: ENSO.start, sweep: ENSO.sweep, wobble: 0.018, seed: 41 });
  const sm = (a, b, x) => Math.min(1, Math.max(0, (x - a) / (b - a)));
  const polys = bristleStroke(path, {
    width: W,
    bristles: 56,
    steps: 220,
    seed: 17,
    dryStart: 0.35,
    dryAmount: 0.8,
    roughness: 0.5,
    profile: (t) => (0.55 + 0.45 * sm(0, 0.08, t)) * (1 - 0.5 * sm(0.7, 1, t)),
  });
  ctx.fillStyle = '#fff';
  for (const p of polys) {
    ctx.globalAlpha = Math.min(1, p.alpha * 0.85);
    ctx.beginPath();
    p.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
  }
  // flying-white hair lines that escape the stroke edges
  const r = rng(8);
  ctx.strokeStyle = '#fff';
  for (let i = 0; i < 26; i++) {
    const t0 = r();
    const len = 0.04 + r() * 0.1;
    const off = (r() - 0.5) * W * 1.15;
    ctx.globalAlpha = 0.25 + r() * 0.35;
    ctx.lineWidth = 0.8 + r() * 1.4;
    ctx.beginPath();
    for (let k = 0; k <= 12; k++) {
      const t = Math.min(1, t0 + (len * k) / 12);
      const a = ((ENSO.start + ENSO.sweep * t) * Math.PI) / 180;
      const rr = R + off;
      const x = size / 2 + Math.cos(a) * rr;
      const y = size / 2 + Math.sin(a) * rr;
      k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 4;
  return { tex, Rfrac: 0.39 };
}

const VERT = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uColor;
uniform float uOpacity, uProgress, uStart, uSweep;
varying vec2 vUv;
${GLSL_NOISE}
void main(){
  float a = texture2D(uMap, vUv).a;
  // stroke parameter from the polar angle (screen space: y down)
  vec2 d = vec2(vUv.x - 0.5, 0.5 - vUv.y);
  float ang = degrees(atan(d.y, d.x));
  float t = mod(ang - uStart + 720.0, 360.0) / uSweep;
  // bristly leading edge
  float edge = uProgress * 1.04 - t + (vnoise(vUv * 90.0) - 0.5) * 0.03;
  a *= smoothstep(0.0, 0.02, edge);
  a *= smoothstep(0.34, 0.5, vUv.y);           // lower arc is lost in the mountains/mist
  gl_FragColor = vec4(uColor, a * uOpacity);
  #include <colorspace_fragment>
}`;

export function createEnso() {
  const { tex, Rfrac } = paintEnso();
  const D = ENSO.D;
  const hh = D * TAN;
  const rWorld = ENSO.r * 2 * hh * A0; // radius is a fraction of the design WIDTH
  const half = rWorld / Rfrac / 2;
  const geo = new THREE.PlaneGeometry(half * 2, half * 2);
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uMap: { value: tex },
      uColor: { value: new THREE.Color(PALETTE.ensoFaint) },
      uOpacity: { value: ENSO.opacity },
      uProgress: { value: 0 },
      // d.y = 0.5 - uv.y is already the canvas (y-down) convention → same angles
      uStart: { value: ENSO.start },
      uSweep: { value: ENSO.sweep },
    },
  });
  const mesh = new THREE.Mesh(geo, mat);
  const p = designToWorld(ENSO.cx, ENSO.cy, D);
  mesh.position.set(p[0], p[1], p[2]);
  mesh.renderOrder = -D;
  mesh.frustumCulled = false;
  let drawStart = null;
  return {
    mesh,
    material: mat,
    /** Start (or restart) the self-drawing animation. */
    draw(t) {
      drawStart = t;
    },
    /** still: reduced motion → the finished enso, no rotation. hold: not drawn yet (the intro
     *  cues it; the brush starts on the first update without hold). */
    update(t, still = false, hold = false) {
      if (hold) {
        mat.uniforms.uProgress.value = 0;
        drawStart = null;
        return;
      }
      if (still) {
        mat.uniforms.uProgress.value = 1;
        mesh.rotation.z = 0;
        return;
      }
      if (drawStart == null) drawStart = t;
      const k = Math.min(1, (t - drawStart) / (ENSO.drawMs / 1000));
      // ink slows as the brush runs dry
      mat.uniforms.uProgress.value = 1 - Math.pow(1 - k, 2.2);
      mesh.rotation.z = -(t * ENSO.rotateDegPerS * Math.PI) / 180;
    },
  };
}
