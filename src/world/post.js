import * as THREE from 'three';
import { EffectComposer, RenderPass, EffectPass, Effect } from 'postprocessing';

// Paper: smooth long fibers (no linen/grid), film grain, ≤3% vignette, dithering.
const FRAG = /* glsl */ `
uniform float uGrain;
uniform float uVignette;
uniform float uFiber;
uniform float uTime;
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(h12(i), h12(i+vec2(1,0)), u.x), mix(h12(i+vec2(0,1)), h12(i+vec2(1,1)), u.x), u.y); }
float fibers(vec2 px, float ang, float seed){
  float c = cos(ang), s = sin(ang);
  vec2 q = mat2(c, -s, s, c) * px;
  float n = vn(vec2(q.x * 0.012, q.y * 0.55) + seed);            // long and thin
  float bend = vn(q * 0.004 + seed * 3.0) * 6.0;                  // gently curved
  n = vn(vec2(q.x * 0.012, (q.y + bend) * 0.55) + seed);
  return smoothstep(0.82, 0.98, n);
}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor){
  vec2 px = uv * resolution;
  float f = fibers(px, 0.35, 1.0) + fibers(px, -0.9, 7.0) * 0.8 + fibers(px, 2.2, 13.0) * 0.6;
  float mott = vn(px * 0.006) - 0.5;                              // pulp density
  vec3 c = inputColor.rgb;
  c *= 1.0 - uFiber * (f * 0.6 - mott * 0.5);
  c += (h12(px + fract(uTime * 7.31) * 113.0) - 0.5) * uGrain;
  float v = smoothstep(0.45, 1.0, length((uv - 0.5) * vec2(1.0, 0.85)) * 1.3);
  c *= 1.0 - v * uVignette;
  outputColor = vec4(c, inputColor.a);
}`;

class PaperEffect extends Effect {
  constructor() {
    super('PaperEffect', FRAG, {
      uniforms: new Map([
        ['uGrain', new THREE.Uniform(0.012)],
        ['uVignette', new THREE.Uniform(0.03)],
        ['uFiber', new THREE.Uniform(0.022)],
        ['uTime', new THREE.Uniform(0)],
      ]),
    });
  }
}

export function createPost(renderer, scene, camera, { msaa = 4 } = {}) {
  const composer = new EffectComposer(renderer, {
    multisampling: renderer.capabilities.isWebGL2 ? msaa : 0,
    frameBufferType: THREE.HalfFloatType,
  });
  composer.addPass(new RenderPass(scene, camera));
  const paper = new PaperEffect();
  const pass = new EffectPass(camera, paper);
  pass.dithering = true;
  composer.addPass(pass);
  return {
    composer,
    paper,
    render(dt, t) {
      paper.uniforms.get('uTime').value = t;
      composer.render(dt);
    },
    setSize(w, h) {
      composer.setSize(w, h, false);
    },
    // Compile the scene's programs for the target the RenderPass really draws into (the
    // composer's linear input buffer): compiling against the canvas would build sRGB-output
    // variants that are never used, and the real ones would still compile on first draw.
    // three's compileAsync builds the programs synchronously, then waits for the driver.
    // Without KHR_parallel_shader_compile, three warns and compiles synchronously anyway: do
    // that directly (still while the new objects are invisible, behind M6's curtain later).
    compileAsync(sc, cam) {
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(composer.inputBuffer);
      try {
        if (renderer.compileAsync && renderer.extensions.has('KHR_parallel_shader_compile')) return renderer.compileAsync(sc, cam);
        renderer.compile(sc, cam);
        return Promise.resolve();
      } finally {
        renderer.setRenderTarget(prev);
      }
    },
  };
}
