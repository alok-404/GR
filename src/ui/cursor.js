// GREVIX M7: custom cursor — a small ink dot with a trailing soft ink-smoke tail that widens
// into a ring over links and buttons. Fine pointers only (never on touch); reduced motion keeps
// the dot without the tail. One fixed 2D canvas, a typed-array ring buffer for the tail (no
// per-frame allocation), and the canvas stops drawing once the tail has faded.
const INK = '#1B2A47';

export function initCursor() {
  if (!matchMedia('(pointer: fine)').matches) return null;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cv = document.createElement('canvas');
  cv.className = 'ink-cursor';
  cv.setAttribute('aria-hidden', 'true');
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d');
  document.documentElement.classList.add('has-ink-cursor');

  const N = 26; // tail samples
  const X = new Float32Array(N);
  const Y = new Float32Array(N);
  const A = new Float32Array(N); // age (s)
  const S = new Float64Array(8); // [x, y, ring 0..1, ring target, visible, head, dpr, last frame time]
  let raf = 0;

  function size() {
    S[6] = Math.min(2, devicePixelRatio || 1);
    cv.width = Math.round(innerWidth * S[6]);
    cv.height = Math.round(innerHeight * S[6]);
  }
  size();
  addEventListener('resize', size, { passive: true });

  function wake() {
    if (!raf) {
      S[7] = performance.now();
      raf = requestAnimationFrame(draw);
    }
  }
  addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return;
      S[0] = e.clientX;
      S[1] = e.clientY;
      S[4] = 1;
      const h = ((S[5] | 0) + 1) % N;
      S[5] = h;
      X[h] = e.clientX;
      Y[h] = e.clientY;
      A[h] = 0;
      const t = e.target;
      S[3] = t && t.closest && t.closest('a, button, [role="button"]') ? 1 : 0;
      wake();
    },
    { passive: true },
  );
  document.addEventListener('pointerleave', () => {
    S[4] = 0;
    wake();
  });

  function draw(now) {
    const dt = Math.min(0.05, (now - S[7]) / 1000);
    S[7] = now;
    const d = S[6];
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    // one constant ink colour; alpha via globalAlpha (no per-frame colour strings)
    ctx.fillStyle = INK;
    ctx.strokeStyle = INK;
    S[2] += (S[3] - S[2]) * (1 - Math.exp(-dt * 14));
    let alive = S[4] > 0 && 1;
    // smoke tail: older samples are larger, fainter and drift upward a little
    if (!reduced) {
      for (let i = 0; i < N; i++) {
        A[i] += dt;
        const age = A[i];
        if (age > 0.6) continue;
        alive = 1;
        const k = age / 0.6;
        Y[i] -= dt * 14 * k;
        const r = 2.2 + 9 * k;
        ctx.globalAlpha = 0.13 * (1 - k) * (1 - k);
        ctx.beginPath();
        ctx.arc(X[i], Y[i], r, 0, 6.2832);
        ctx.fill();
      }
    }
    if (S[4] > 0) {
      const ring = S[2];
      // the dot, widening into a ring over interactive elements
      ctx.globalAlpha = 0.9 - 0.75 * ring;
      ctx.beginPath();
      ctx.arc(S[0], S[1], 3.2 + 3 * ring, 0, 6.2832);
      ctx.fill();
      if (ring > 0.02) {
        ctx.globalAlpha = 0.65 * ring;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(S[0], S[1], 6 + 12 * ring, 0, 6.2832);
        ctx.stroke();
      }
      if (Math.abs(S[3] - S[2]) > 0.01) alive = 1;
    }
    ctx.globalAlpha = 1;
    raf = alive ? requestAnimationFrame(draw) : 0;
  }
  return cv;
}
