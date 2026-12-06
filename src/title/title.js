// GREVIX M5: the title "GREVIX" in 15 languages (brief §5).
// One plane in world space at TITLE.D (painter's order: in front of the far and mid ranges, the
// D 345 fog-wisp bank drifts across its lower edge), textured with the current language's mask
// (brush.js: R = ink coverage, G = paint time) and an ink shader shared by all 15:
//   paper-fibre feathered edges, dry-brush streaks where the ink runs thin, darker pooled ink,
//   a slight emboss and a wet sheen that dries, a soft paper halo for legibility, and
//   roll-out  the ink appears where its paint time is behind a moving front (irregular,
//             bristle-shaped), with a soft curl highlight travelling on the front
//   dissolve  fibre-noise erosion into a drifting ink mist
//   crossfade (reduced motion) between two languages
// The loop: roll-out 1.4 s → hold 1.3 s → dissolve 0.7 s → next language, forever. Masks are
// baked in idle slices; a language joins the loop once its mask is ready. The language label
// and a rail of 15 dots sit under the title (HTML); clicking a dot jumps to that language.
import * as THREE from 'three';
import { TITLE, LANGUAGES, PALETTE, REF } from '../config.js';
import { designToWorld, hToWorld } from '../world/space.js';
import { bakeLatin, bakeFont } from './brush.js';

const T = TITLE;
const FONT_URLS = {
  'Ma Shan Zheng': new URL('./fonts/ma-shan-zheng.woff2', import.meta.url).href,
  'Yatra One': new URL('./fonts/yatra-one.woff2', import.meta.url).href,
  'Aref Ruqaa': new URL('./fonts/aref-ruqaa-bold.woff2', import.meta.url).href,
  Galada: new URL('./fonts/galada.woff2', import.meta.url).href,
  'Marck Script': new URL('./fonts/marck-script.woff2', import.meta.url).href,
  'Noto Nastaliq Urdu': new URL('./fonts/noto-nastaliq-urdu-bold.woff2', import.meta.url).href,
  'Yuji Boku': new URL('./fonts/yuji-boku.woff2', import.meta.url).href,
};
const LATIN_VARIANTS = 2; // Latin-script languages alternate between differently painted bakes

const VERT = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const FRAG = /* glsl */ `
uniform sampler2D uTexA, uTexB;
uniform float uMix, uReveal, uRolling, uDissolve, uFresh, uSeedA, uSeedB, uGlow, uTime, uDirA, uAlpha;
uniform vec2 uFit, uTexel;
uniform vec3 uInk, uPaper, uL;
varying vec2 vUv;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y); }
// paper fibres: long thin value-noise streaks in a few directions
float fibers(vec2 p){
  float f = 0.0;
  for (int k = 0; k < 3; k++){
    float a = float(k) * 2.1 + 0.4;
    vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * p;
    f += vn(vec2(q.x * 0.06, q.y * 0.9) + float(k) * 7.0);
  }
  return f / 3.0;
}
// one language layer → ink alpha (and its colour in col)
float layer(sampler2D tex, vec2 tuv, float seed, float reveal, float rolling, float dissolve, float fresh, out vec3 col, out float halo){
  vec2 c = texture2D(tex, tuv).rg;
  float cov = c.r;
  float tim = c.g;
  halo = texture2D(tex, tuv, 4.0).r;
  vec2 px = tuv / uTexel;
  float fib = fibers(px * 0.5 + seed * 17.0);
  // feathered, fibrous edge
  float e0 = 0.22 + 0.26 * fib;
  float ink = smoothstep(e0, e0 + 0.3, cov);
  // dry brush: streaks along the writing direction where the ink runs thin
  float st = vn(vec2(px.x * 0.02, px.y * 0.7) + seed * 31.0) * 0.7 + vn(vec2(px.x * 0.05, px.y * 1.9)) * 0.3;
  float dry = clamp(1.0 - halo * 1.7, 0.0, 1.0);
  ink *= mix(1.0, smoothstep(0.22, 0.52, st), dry * 0.75);
  // roll-out: shown where the paint time is behind the bristle-shaped front
  float fr = reveal + (vn(vec2(px.y * 0.05, seed * 9.0)) - 0.5) * 0.03 + (vn(vec2(px.y * 0.5, seed * 5.0)) - 0.5) * 0.012;
  ink *= 1.0 - smoothstep(fr - 0.012, fr, tim);
  // the freshest ink right behind the front is a touch darker (wet)
  float wet = rolling * (1.0 - smoothstep(0.0, 0.08, fr - tim));
  // dissolve: fibre-noise erosion
  // the threshold sweeps linearly through the whole noise range, so the letters thin out
  // gradually (fibres first) instead of vanishing at once; a soft overall fade finishes it
  vec2 rp = mat2(0.8, -0.6, 0.6, 0.8) * px;
  float er = vn(rp * 0.028 + seed * 3.0) * 0.45 + vn(rp * 0.085 + 5.0) * 0.25 + fib * 0.3;
  float thr = mix(0.12, 0.95, dissolve);
  ink *= smoothstep(thr - 0.12, thr + 0.02, er) * (1.0 - smoothstep(0.75, 1.0, dissolve));
  // ink density: pooled ink deeper, thin dry ink lighter
  col = mix(uInk * 1.45, uInk * 0.82, smoothstep(0.2, 0.75, halo));
  col *= 1.0 - 0.15 * wet;
  // emboss from the coverage gradient, and a wet sheen that dries
  float hx = texture2D(tex, tuv + vec2(uTexel.x * 2.0, 0.0), 1.0).r - texture2D(tex, tuv - vec2(uTexel.x * 2.0, 0.0), 1.0).r;
  float hy = texture2D(tex, tuv - vec2(0.0, uTexel.y * 2.0), 1.0).r - texture2D(tex, tuv + vec2(0.0, uTexel.y * 2.0), 1.0).r;
  vec3 n = normalize(vec3(-hx, -hy, 0.45));
  col *= 0.9 + 0.16 * dot(n, uL);
  float sheen = pow(max(0.0, dot(reflect(-uL, n), vec3(0.0, 0.0, 1.0))), 14.0);
  col = mix(col, vec3(0.62, 0.68, 0.8), sheen * (0.12 + 0.5 * fresh) * smoothstep(0.3, 0.8, halo));
  return ink;
}
void main(){
  vec2 tuv = vec2(vUv.x, 1.0 - vUv.y);
  vec3 cA; vec3 cB; float hA; float hB;
  float a = layer(uTexA, tuv, uSeedA, uReveal, uRolling, uDissolve, uFresh, cA, hA);
  float b = 0.0;
  if (uMix > 0.001) b = layer(uTexB, tuv, uSeedB, 1.1, 0.0, 0.0, 0.0, cB, hB);
  else { cB = cA; hB = hA; }
  float ink = mix(a, b, uMix);
  vec3 col = mix(cA, cB, uMix);
  float halo = mix(hA, hB, uMix);
  // where the front is on screen (paint time is ~0.84 × x across the fitted box)
  float xf = uDirA > 0.0 ? mix(uFit.x, uFit.y, uReveal / 0.84) : mix(uFit.y, uFit.x, uReveal / 0.84);
  float ahead = uDirA > 0.0 ? vUv.x - xf : xf - vUv.x;
  // paper halo behind the letters (legibility over the mountains); it travels with the front
  float glow = uGlow * smoothstep(0.02, 0.35, halo) * (1.0 - smoothstep(-0.02, 0.03, ahead) * (1.0 - uMix) * step(uReveal, 1.0)) * (1.0 - uDissolve);
  // soft cylindrical curl highlight on the travelling front, and its shadow just behind
  float near = smoothstep(0.01, 0.2, halo) * uRolling;
  float ca = ahead / 0.01;
  float sa = (ahead + 0.014) / 0.006;
  float curl = exp(-ca * ca) * near;
  float shade = exp(-sa * sa) * near;
  glow = max(glow, curl * 0.55);
  col = mix(col, uInk * 0.6, shade * 0.4 * ink);
  // ink mist rising off the dissolving letters
  float mist = 0.0;
  if (uDissolve > 0.0) {
    vec2 up = tuv + vec2(0.0, uDissolve * 0.06);
    float hm = texture2D(uTexA, up, 5.0).r;
    float wisp = vn(vec2(tuv.x * 30.0 + uTime * 0.3, tuv.y * 12.0 - uTime * 0.5));
    mist = hm * smoothstep(0.35, 0.75, wisp) * sin(3.1416 * clamp(uDissolve, 0.0, 1.0)) * 0.35;
  }
  // composite: ink over the paper halo, mist as a pale ink veil
  float inkA = clamp(ink, 0.0, 1.0);
  float glowA = clamp(glow, 0.0, 1.0) * (1.0 - inkA);
  float mistA = mist * (1.0 - inkA - glowA);
  float A = inkA + glowA + mistA;
  vec3 rgb = (col * inkA + uPaper * glowA + mix(uInk, uPaper, 0.6) * mistA) / max(A, 1e-4);
  if (A * uAlpha < 0.003) discard;
  gl_FragColor = vec4(rgb, A * uAlpha);
  #include <colorspace_fragment>
}`;

// cubic-bezier easing as a lookup table (no per-frame solving or allocation)
function bezierLUT([x1, y1, x2, y2], n = 256) {
  const lut = new Float32Array(n + 1);
  const bx = (t) => 3 * x1 * t * (1 - t) ** 2 + 3 * x2 * t * t * (1 - t) + t ** 3;
  const by = (t) => 3 * y1 * t * (1 - t) ** 2 + 3 * y2 * t * t * (1 - t) + t ** 3;
  for (let i = 0; i <= n; i++) {
    const x = i / n;
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 30; k++) {
      const m = (lo + hi) / 2;
      if (bx(m) < x) lo = m;
      else hi = m;
    }
    lut[i] = by((lo + hi) / 2);
  }
  return lut;
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * @param o.reduced  prefers-reduced-motion: no roll-out / dissolve, 0.6 s crossfades
 * @param o.root     element holding .lang-label and .lang-dots (default: .title-meta)
 */
export function createTitle({ reduced = false, root = document.querySelector('.title-meta') } = {}) {
  const D = T.D;
  const bw = T.box.x1 - T.box.x0;
  const bh = T.box.y1 - T.box.y0;
  const geo = new THREE.PlaneGeometry(hToWorld(bh / REF.h, D) * (bw / bh), hToWorld(bh / REF.h, D));
  const c = designToWorld((T.box.x0 + bw / 2) / REF.w, (T.box.y0 + bh / 2) / REF.h, D);
  const blank = new THREE.DataTexture(new Uint8Array([0, 255]), 1, 1, THREE.RGFormat);
  blank.needsUpdate = true;
  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uTexA: { value: blank },
      uTexB: { value: blank },
      uMix: { value: 0 },
      uReveal: { value: 0 },
      uRolling: { value: 0 },
      uDissolve: { value: 0 },
      uFresh: { value: 0 },
      uSeedA: { value: 0 },
      uSeedB: { value: 0 },
      uGlow: { value: 0.55 },
      uTime: { value: 0 },
      uDirA: { value: 1 },
      uAlpha: { value: 1 },
      uFit: { value: new THREE.Vector2((T.fit.x0 - T.box.x0) / bw, (T.fit.x1 - T.box.x0) / bw) },
      uTexel: { value: new THREE.Vector2(1, 1) },
      uInk: { value: new THREE.Color(T.ink) },
      uPaper: { value: new THREE.Color(PALETTE.paper) },
      uL: { value: new THREE.Vector3(-0.5, 0.6, 0.62).normalize() },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(c[0], c[1], c[2]);
  mesh.renderOrder = -D;
  mesh.name = 'title';
  mesh.visible = false; // until the first mask is baked

  // ---- masks: one texture per bake key (Latin variants shared by the Latin languages) ----
  let latinN = 0;
  const keyOf = LANGUAGES.map((l) => (l.font ? l.code : 'latin' + (latinN++ % LATIN_VARIANTS)));
  const tex = new Map(); // key → DataTexture
  const seedOf = LANGUAGES.map((_, i) => (i * 0.618 + 0.1) % 1);
  function makeTexture({ data, w, h }) {
    const t = new THREE.DataTexture(data, w, h, THREE.RGFormat, THREE.UnsignedByteType);
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.needsUpdate = true;
    material.uniforms.uTexel.value.set(1 / w, 1 / h);
    return t;
  }
  const ready = (i) => tex.has(keyOf[i]);

  // bake queue: Latin first (English opens the loop), then the fonts' scripts
  const jobs = [];
  for (let v = 0; v < LATIN_VARIANTS; v++) jobs.push(() => tex.set('latin' + v, makeTexture(bakeLatin(v + 1))));
  const fontLangs = LANGUAGES.filter((l) => l.font);
  const families = [...new Set(fontLangs.map((l) => l.font))];
  let fontsLoaded = null;
  function loadFonts() {
    if (!fontsLoaded) {
      fontsLoaded = Promise.all(
        families.map((f) => {
          const face = new FontFace(f + ' GrevixTitle', `url(${FONT_URLS[f]}) format("woff2")`);
          document.fonts.add(face);
          return face.load().catch(() => null);
        }),
      );
    }
    return fontsLoaded;
  }
  for (const l of fontLangs) jobs.push(async () => {
    await loadFonts();
    tex.set(l.code, makeTexture(bakeFont(l, l.font + ' GrevixTitle', LANGUAGES.indexOf(l) + 1)));
  });
  const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 400 }) : setTimeout(fn, 30));
  let bakeStarted = false;
  let resolveReady;
  const firstReady = new Promise((r) => (resolveReady = r));
  function startBaking() {
    if (bakeStarted) return firstReady;
    bakeStarted = true;
    const next = async () => {
      const job = jobs.shift();
      if (!job) return;
      try {
        await job();
      } catch (e) {
        console.warn('title bake failed', e);
      }
      if (ready(0)) resolveReady();
      idle(next);
    };
    idle(next);
    return firstReady;
  }

  // ---- loop state (typed array: per-frame doubles never box) ----
  const ST = new Float64Array(4); // [phase time, phase, current, next]
  const PH_ROLL = 0;
  const PH_HOLD = 1;
  const PH_DISSOLVE = 2;
  const PH_FADE = 3; // reduced motion crossfade
  const ease = bezierLUT(T.ease);
  const easeAt = (x) => ease[Math.round(Math.min(1, Math.max(0, x)) * 256)];
  const roll = T.rollMs / 1000;
  const hold = T.holdMs / 1000;
  const diss = T.dissolveMs / 1000;
  const fade = T.reducedCrossfadeMs / 1000;
  let started = false;
  let loopHeld = false; // the intro holds the loop until its cue

  function nextReady(from) {
    for (let k = 1; k <= LANGUAGES.length; k++) {
      const j = (from + k) % LANGUAGES.length;
      if (ready(j)) return j;
    }
    return from;
  }
  function show(i) {
    const u = material.uniforms;
    u.uTexA.value = tex.get(keyOf[i]);
    u.uSeedA.value = seedOf[i];
    u.uDirA.value = LANGUAGES[i].rtl ? -1 : 1;
    ST[2] = i;
    ST[0] = 0;
    ST[1] = reduced ? PH_HOLD : PH_ROLL;
    u.uMix.value = 0;
    setLabel(i);
  }

  /** Jump to language i (dot click). */
  function go(i) {
    if (!ready(i)) return;
    if (reduced && started) {
      // crossfade from the current one
      material.uniforms.uTexB.value = tex.get(keyOf[i]);
      material.uniforms.uSeedB.value = seedOf[i];
      ST[3] = i;
      ST[1] = PH_FADE;
      ST[0] = 0;
      setLabel(i);
      return;
    }
    show(i);
  }

  function update(t, dt) {
    const u = material.uniforms;
    u.uTime.value = t;
    if (!started) {
      if (loopHeld || !ready(0)) return;
      started = true;
      mesh.visible = true;
      show(0);
    }
    ST[0] += dt;
    const ph = ST[1];
    if (reduced) {
      u.uReveal.value = 1.1;
      u.uRolling.value = 0;
      u.uDissolve.value = 0;
      u.uFresh.value = 0;
      if (ph === PH_HOLD && ST[0] >= roll + hold + diss) {
        const j = nextReady(ST[2]);
        if (j !== ST[2]) go(j);
        else ST[0] = 0;
      } else if (ph === PH_FADE) {
        const x = ST[0] / fade;
        u.uMix.value = smooth(0, 1, x);
        if (x >= 1) {
          const j = ST[3];
          u.uTexA.value = u.uTexB.value;
          u.uSeedA.value = u.uSeedB.value;
          u.uDirA.value = LANGUAGES[j].rtl ? -1 : 1;
          u.uMix.value = 0;
          ST[2] = j;
          ST[1] = PH_HOLD;
          ST[0] = 0;
        }
      }
      return;
    }
    if (ph === PH_ROLL) {
      const x = ST[0] / roll;
      u.uReveal.value = easeAt(x) * 1.04;
      u.uRolling.value = 1 - smooth(0.85, 1, x);
      u.uFresh.value = 1;
      u.uDissolve.value = 0;
      if (x >= 1) {
        ST[1] = PH_HOLD;
        ST[0] = 0;
      }
    } else if (ph === PH_HOLD) {
      u.uReveal.value = 1.1;
      u.uRolling.value = 0;
      u.uFresh.value = 1 - 0.85 * smooth(0, 1, ST[0] / hold);
      if (ST[0] >= hold) {
        ST[1] = PH_DISSOLVE;
        ST[0] = 0;
      }
    } else if (ph === PH_DISSOLVE) {
      const x = ST[0] / diss;
      u.uDissolve.value = Math.min(1, x);
      u.uFresh.value = 0.15 * (1 - x);
      if (x >= 1) {
        u.uDissolve.value = 0;
        show(nextReady(ST[2]));
        u.uReveal.value = 0;
      }
    }
  }

  // ---- label + dots (HTML) ----
  const label = root?.querySelector('.lang-label');
  const dotsBox = root?.querySelector('.lang-dots');
  const dots = [];
  if (dotsBox) {
    LANGUAGES.forEach((l, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'lang-dot';
      b.setAttribute('aria-label', `GREVIX in ${l.label}`);
      b.tabIndex = i === 0 ? 0 : -1; // one tab stop for the group; arrows move between dots
      b.addEventListener('click', () => go(i));
      dotsBox.appendChild(b);
      dots.push(b);
    });
    dotsBox.addEventListener('keydown', (e) => {
      const k = dots.indexOf(document.activeElement);
      if (k < 0) return;
      let j = -1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (k + 1) % dots.length;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (k - 1 + dots.length) % dots.length;
      else if (e.key === 'Home') j = 0;
      else if (e.key === 'End') j = dots.length - 1;
      if (j < 0) return;
      e.preventDefault();
      dots[j].focus();
      go(j);
    });
  }
  function setLabel(i) {
    const l = LANGUAGES[i];
    if (label) {
      label.textContent = l.label;
      label.lang = l.code;
      label.dir = l.rtl ? 'rtl' : 'ltr';
    }
    dots.forEach((d, k) => {
      d.setAttribute('aria-pressed', k === i ? 'true' : 'false');
      d.tabIndex = k === i ? 0 : -1;
    });
  }
  if (root) root.classList.add('is-on');

  // Narrow (portrait) viewports see only a slice of the 16:9 design: scale the title plane
  // down (about its centre, which is the design centre) until it fits the visible width.
  const planeW = geo.parameters.width;
  function layout(camera) {
    const halfW = D * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect;
    mesh.scale.setScalar(Math.min(1, (2 * halfW * 0.94) / planeW));
  }

  return {
    mesh,
    material,
    update,
    layout,
    /** hold the language loop (intro) */
    setHold(h) {
      loopHeld = !!h;
    },
    go,
    startBaking,
    ready: firstReady,
    get current() {
      return ST[2];
    },
    /** the loop has started (a mask is on the plane) */
    get started() {
      return started;
    },
    get phase() {
      return ST[1];
    },
    get bakedCount() {
      return tex.size;
    },
    _keyOf: keyOf,
  };
}

