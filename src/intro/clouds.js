// GREVIX M6: the cloud curtain (loading screen), drawn with raw WebGL so it starts instantly
// (no three.js: this module ships in the small initial bundle).
// Billowing fbm clouds in the site palette (#FAFBFD lit, #DDE4EE shading) over the whole
// viewport. part(k) opens them from the centre outward while they drift to the sides and
// up; fade(k) is the plain mist fade (repeat visits, reduced motion). The CSS behind the
// canvas paints the same clouds on first paint, so nothing flashes before WebGL starts.
const VS = `attribute vec2 p; varying vec2 vUv; void main(){ vUv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;
const FS = `precision mediump float;
varying vec2 vUv;
uniform float uTime, uPart, uFade, uAspect;
float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), u.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), u.x), u.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a * n(p); p = p * 2.02 + 7.3; a *= 0.5; } return s; }
void main(){
  vec2 c = vUv - 0.5;
  c.x *= uAspect;
  float r = length(c);
  // parting: the clouds slide outward and upward as they open
  vec2 dir = r > 1e-4 ? c / r : vec2(0.0, 1.0);
  vec2 q = vec2(vUv.x * uAspect, vUv.y) * 2.2 - dir * uPart * 1.6 - vec2(0.0, uPart * 0.9);
  float t = uTime * 0.035;
  vec2 w = vec2(fbm(q + vec2(t, 0.0)), fbm(q + vec2(5.2, 1.3) - vec2(0.0, t)));
  float d = fbm(q + 1.6 * w + vec2(t * 0.6, t * 0.3));
  // billow shading: lit tops, blue-grey undersides
  float lit = smoothstep(0.22, 0.62, d);
  float under = 1.0 - smoothstep(0.2, 0.55, fbm(q * 1.7 + w + vec2(0.0, 0.15)));
  vec3 col = mix(vec3(0.867, 0.894, 0.933), vec3(0.98, 0.984, 0.992), lit);
  col = mix(col, vec3(0.867, 0.894, 0.933), under * 0.25);
  // the hole opens from the centre with a soft, cloudy rim
  float hole = uPart * 1.25 * max(uAspect, 1.0);
  float edge = r + (d - 0.5) * 0.35;
  float a = smoothstep(hole - 0.18, hole + 0.12, edge);
  a *= 1.0 - uFade;
  gl_FragColor = vec4(col * a, a);
}`;

export function createCurtain(root = document.getElementById('curtain')) {
  if (!root) return null;
  root.style.animation = 'none'; // JS is running: the CSS no-JS fail-safe is not needed
  const canvas = root.querySelector('.curtain-gl');
  const inks = [...root.querySelectorAll('.ce-ink')];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const gl = canvas && canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false });
  const S = { part: 0, fade: 0, progress: 0, shown: 0, alive: true, running: true };
  let prog = null;
  let uni = null;
  if (gl) {
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) prog = null;
  }
  if (prog) {
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    uni = ['uTime', 'uPart', 'uFade', 'uAspect'].reduce((o, k) => ((o[k] = gl.getUniformLocation(prog, k)), o), {});
    gl.clearColor(0, 0, 0, 0);
  }
  // half resolution is plenty for soft clouds
  function size() {
    if (!prog) return;
    const w = Math.max(1, Math.round(innerWidth * 0.5));
    const h = Math.max(1, Math.round(innerHeight * 0.5));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
  }
  const t0 = performance.now();
  function frame(now) {
    if (!S.alive || !S.running) return;
    // the ensō ring follows the loading progress (eased, never runs backwards)
    S.shown += (S.progress - S.shown) * 0.2;
    const off = (1 - Math.min(1, S.shown)).toFixed(4);
    for (let i = 0; i < inks.length; i++) inks[i].style.strokeDashoffset = off;
    if (prog) {
      size();
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(uni.uTime, reduced ? 0 : (now - t0) / 1000);
      gl.uniform1f(uni.uPart, S.part);
      gl.uniform1f(uni.uFade, S.fade);
      gl.uniform1f(uni.uAspect, innerWidth / Math.max(1, innerHeight));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      // the CSS clouds behind the canvas go once WebGL has drawn its first frame
      if (!root.dataset.gl) root.dataset.gl = '1';
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return {
    state: S,
    /** loading progress 0..1 (the ensō ring) */
    setProgress(p) {
      S.progress = Math.max(S.progress, Math.min(1, p));
    },
    destroy() {
      S.alive = false;
      root.remove();
    },
    /** reusable mode (the cloud wipe): stop drawing and hide, or show and draw again */
    pause() {
      S.running = false;
      root.style.display = 'none';
    },
    resume() {
      root.style.display = 'block';
      if (!S.running) {
        S.running = true;
        requestAnimationFrame(frame);
      }
    },
    get hasGL() {
      return !!prog;
    },
  };
}
