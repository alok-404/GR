import * as THREE from 'three';
import { PALETTE } from '../config.js';

// Pale sky: vertical gradient #F3F5F8 → #EEF2F7 with very large, soft cloud mottling.
// Drawn as a fullscreen triangle behind everything (depthWrite off, renderOrder -1000).
export function createSky() {
  const mat = new THREE.ShaderMaterial({
    depthWrite: false,
    depthTest: false,
    uniforms: {
      uTop: { value: new THREE.Color(PALETTE.paper) },
      uBottom: { value: new THREE.Color(PALETTE.paperLow) },
      uMottle: { value: new THREE.Color(PALETTE.mistShadow) },
      uTime: { value: 0 },
      uAspect: { value: 16 / 9 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = position.xy * 0.5 + 0.5;
        gl_Position = vec4(position.xy, 0.9999, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec2 vUv;
      uniform vec3 uTop, uBottom, uMottle;
      uniform float uTime, uAspect;
      float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
      float vnoise(vec2 p){
        vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y);
      }
      float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++){ s += a*vnoise(p); p = p*2.03 + 17.1; a *= 0.5; } return s; }
      void main() {
        vec2 p = vec2(vUv.x * uAspect, vUv.y);
        vec3 col = mix(uBottom, uTop, smoothstep(0.0, 1.0, vUv.y));
        float m = fbm(p * 1.6 + vec2(uTime * 0.004, 0.0));
        col = mix(col, uMottle, smoothstep(0.45, 0.85, m) * 0.18 * smoothstep(0.25, 0.9, vUv.y));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return {
    mesh,
    update(t, aspect) {
      mat.uniforms.uTime.value = t;
      mat.uniforms.uAspect.value = aspect;
    },
  };
}
