// GREVIX M4: falling sakura petals.
// A fixed pool (QUALITY.levels[q].petals) split into three depth buckets (PETALS.buckets), one
// InstancedMesh each: far / mid draw inside the painter's order (nearer mountains paint over
// them), near draws after the katana and ribbons (depth-tested against them).
// Physics per petal, in reference px on the screen plane (x right, y up internally) with a full
// 3D orientation: gravity, plate drag (strong across the petal, weak along it → a tilted petal
// glides and side-slips), a damped flutter wobble about facing the viewer (a petal falling truly
// broadside would be seen edge-on from here; the painting shows them face-on), spin about its
// own normal, a curl-noise breeze drifting to the lower left, and the cursor pushing petals away. All state lives in typed arrays; update()
// allocates nothing.
// Depth of field: circle of confusion from the petal's depth (PETALS.coc) → a soft petal edge
// (the shared notched-petal distance field, smoothed over the CoC) and lower opacity, so near
// petals read as out-of-focus bokeh. No depth-based post pass is possible here: the mountains
// are painted without depth (painter's order).
import * as THREE from 'three';
import { PETALS, PALETTE, QUALITY, REF } from '../config.js';
import { designToWorld, pxToWorld, A0, TAN } from '../world/space.js';
import { PETAL_GLSL, petalGrid, rand } from './shared.js';

const P = PETALS;
const MARGIN = 0.32; // grid margin around the outline (petal lengths) = maximum blur

const VERT = /* glsl */ `
attribute float iBlur, iAlpha, iFade, iCurl;
varying vec2 vUv; varying vec3 vN; varying vec3 vView; varying float vBlur, vAlpha, vFade;
void main(){
  vec3 p = position;
  p.z *= iCurl;
  vec3 n = normalize(vec3(normal.xy * iCurl, normal.z));
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * n);
  vView = -mv.xyz;
  vUv = uv; vBlur = iBlur; vAlpha = iAlpha; vFade = iFade;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform vec3 uBase, uMid, uTip, uSky, uL;
uniform float uFade;
varying vec2 vUv; varying vec3 vN; varying vec3 vView; varying float vBlur, vAlpha, vFade;
${PETAL_GLSL}
void main(){
  float d = petalSdf(vUv, 0.06); // a shallower notch than the flowers': small petals read as ovals
  float w = max(fwidth(d) * 0.75, vBlur);
  float a = smoothstep(-w, w, d) * vAlpha * uFade;
  if (a < 0.004) discard;
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  // out of focus → the colour gradient smears toward its middle tone
  float t = mix(vUv.y, 0.5, clamp(vBlur * 3.5, 0.0, 1.0));
  vec3 col = mix(uBase, uMid, smoothstep(0.0, 0.42, t));
  col = mix(col, uTip, smoothstep(0.42, 0.95, t));
  float ndl = dot(N, uL);
  col *= 0.8 + 0.28 * clamp(ndl * 0.5 + 0.5, 0.0, 1.0);
  col = mix(col, uTip, clamp(-ndl, 0.0, 1.0) * 0.3);           // light through the petal
  col = mix(col, uTip, pow(1.0 - abs(dot(N, normalize(vView))), 3.0) * 0.25);
  col = mix(col, uSky, vFade);
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`;

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * @param o.quality   'high' | 'medium' | 'low'
 * @param o.reduced   prefers-reduced-motion: the opening scatter stays still
 * @param o.cssPerRef () → CSS px per reference px (pointer radius / push)
 */
export function createPetals({ quality = 'high', reduced = false, cssPerRef = () => 1 } = {}) {
  const lvl = QUALITY.levels[quality] || QUALITY.levels.high;
  const N = Math.max(3, lvl.petals);
  // the CoC soft edge is free (a wider smoothstep, no extra pass), so every tier keeps it:
  // a sharp 100 px foreground petal would look wrong. Quality scales the petal count instead.
  const dof = true;
  const rnd = rand(4242);

  // ---- pool layout: bucket shares, huge foreground petals in the near bucket ----
  const nb = P.buckets.map((b) => Math.max(1, Math.round(N * b.share)));
  nb[2] = Math.max(1, N - nb[0] - nb[1]);
  const total = nb[0] + nb[1] + nb[2];
  const hugeN = Math.max(1, Math.min(nb[2], Math.round((P.buckets[2].huge * N) / 80)));

  const X = new Float64Array(total);
  const Y = new Float64Array(total); // ref px, y DOWN (screen)
  const VX = new Float64Array(total);
  const VY = new Float64Array(total); // px/s, y UP
  const D = new Float64Array(total);
  const SZ = new Float64Array(total);
  const Q = new Float64Array(total * 4);
  const W = new Float64Array(total * 3);
  const SPIN = new Float64Array(total);
  const SEED = new Float64Array(total);
  const K = new Float64Array(total); // on-screen speed scale (40 / D)^0.4
  const BK = new Uint8Array(total);
  const HUGE = new Uint8Array(total);
  const SLOT = new Uint16Array(total);
  const PUSHX = new Float64Array(total);
  const PUSHY = new Float64Array(total);

  // ---- meshes ----
  const g = petalGrid({ nx: 6, ny: 9, margin: MARGIN, cup: 0.22, curl: 0.16, ruffle: 0.02, centre: true });
  const shared = {
    position: new THREE.Float32BufferAttribute(g.pos, 3),
    normal: new THREE.Float32BufferAttribute(g.nrm, 3),
    uv: new THREE.Float32BufferAttribute(g.uv, 2),
  };
  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uBase: { value: new THREE.Color(P.colors.base) },
      uMid: { value: new THREE.Color(P.colors.mid) },
      uTip: { value: new THREE.Color(P.colors.tip) },
      uSky: { value: new THREE.Color(PALETTE.paper) },
      uL: { value: new THREE.Vector3(-0.45, 0.65, 0.6).normalize() },
      uFade: { value: 1 }, // global fade (intro)
    },
    side: THREE.DoubleSide,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const meshes = P.buckets.map((b, bi) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', shared.position);
    geo.setAttribute('normal', shared.normal);
    geo.setAttribute('uv', shared.uv);
    geo.setIndex(g.idx);
    const n = nb[bi];
    for (const k of ['iBlur', 'iAlpha', 'iFade', 'iCurl']) geo.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.InstancedMesh(geo, material, n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.renderOrder = b.renderOrder;
    m.name = 'petals-' + b.name;
    return m;
  });
  const group = new THREE.Group();
  group.name = 'petals';
  meshes.forEach((m) => group.add(m));

  // bucket / slot assignment (huge petals: the first slots of the near bucket)
  {
    let i = 0;
    for (let bi = 0; bi < 3; bi++) {
      for (let s = 0; s < nb[bi]; s++, i++) {
        BK[i] = bi;
        SLOT[i] = s;
        HUGE[i] = bi === 2 && s < hugeN ? 1 : 0;
      }
    }
  }

  // ---- per-petal look (depends on depth and size; fixed until the next respawn) ----
  function look(i) {
    const b = P.buckets[BK[i]];
    const d = D[i];
    const f = P.focus;
    let coc = d < f ? P.coc.k * (1 / d - 1 / f) : P.coc.behind * P.coc.k * (1 / f - 1 / d);
    coc = Math.min(P.coc.max, coc);
    const blur = dof ? Math.min(MARGIN * 0.95, coc / SZ[i]) : 0;
    const base = b.name === 'far' ? 0.72 : b.name === 'mid' ? 0.88 : 0.95;
    const geo = meshes[BK[i]].geometry;
    const s = SLOT[i];
    geo.attributes.iBlur.array[s] = blur;
    geo.attributes.iAlpha.array[s] = base * (1 - 0.32 * smooth(0.02, 0.25, blur));
    geo.attributes.iFade.array[s] = b.name === 'far' ? 0.32 : b.name === 'mid' ? 0.1 : 0;
    geo.attributes.iCurl.array[s] = 0.6 + rnd() * 0.8;
    K[i] = Math.pow(40 / d, 0.4);
  }

  function randomOrientation(i) {
    // uniform random unit quaternion (Shoemake)
    const u1 = rnd();
    const u2 = rnd() * Math.PI * 2;
    const u3 = rnd() * Math.PI * 2;
    const a = Math.sqrt(1 - u1);
    const c = Math.sqrt(u1);
    Q[i * 4] = a * Math.sin(u2);
    Q[i * 4 + 1] = a * Math.cos(u2);
    Q[i * 4 + 2] = c * Math.sin(u3);
    Q[i * 4 + 3] = c * Math.cos(u3);
  }
  function setRot(i, deg) {
    // mostly facing the viewer, turned by deg in the screen plane, tilted a little
    const h = (deg * Math.PI) / 360;
    const tx = (rnd() - 0.5) * 0.6;
    const ty = (rnd() - 0.5) * 0.6;
    // q = rotZ(deg) * small tilt
    Q[i * 4] = tx * Math.cos(h) - ty * Math.sin(h);
    Q[i * 4 + 1] = ty * Math.cos(h) + tx * Math.sin(h);
    Q[i * 4 + 2] = Math.sin(h);
    Q[i * 4 + 3] = Math.cos(h);
    normQ(i);
  }
  function normQ(i) {
    const o = i * 4;
    const l = Math.sqrt(Q[o] * Q[o] + Q[o + 1] * Q[o + 1] + Q[o + 2] * Q[o + 2] + Q[o + 3] * Q[o + 3]) || 1;
    Q[o] /= l;
    Q[o + 1] /= l;
    Q[o + 2] /= l;
    Q[o + 3] /= l;
  }

  // (re)spawn petal i. where: 'edge' (enter from the top / right edge), 'screen' (anywhere: the
  // opening scatter), or a seed [x, y, px, rotDeg].
  function spawn(i, where) {
    const b = P.buckets[BK[i]];
    if (HUGE[i]) D[i] = 10 + rnd() * 3;
    else D[i] = b.D[0] + rnd() * (b.D[1] - b.D[0]);
    const pr = HUGE[i] ? b.hugePx : b.px;
    SZ[i] = pr[0] + rnd() * (pr[1] - pr[0]);
    SEED[i] = rnd() * 100;
    SPIN[i] = (P.spin[0] + rnd() * (P.spin[1] - P.spin[0])) * (rnd() < 0.5 ? -1 : 1);
    W[i * 3] = (rnd() - 0.5) * 2;
    W[i * 3 + 1] = (rnd() - 0.5) * 2;
    W[i * 3 + 2] = (rnd() - 0.5) * 2;
    if (Array.isArray(where)) {
      X[i] = where[0];
      Y[i] = where[1];
      SZ[i] = where[2];
      setRot(i, where[3]);
    } else if (where === 'screen') {
      X[i] = rnd() * REF.w * 1.05;
      Y[i] = rnd() * REF.h * 0.95;
      randomOrientation(i);
    } else {
      const m = SZ[i] + 30;
      if (rnd() < 0.7) {
        // top edge, weighted to the right (the breeze carries them left)
        X[i] = REF.w * (Math.sqrt(rnd()) * 1.25 - 0.05);
        Y[i] = -m;
      } else {
        X[i] = REF.w + m;
        Y[i] = rnd() * REF.h * 0.65;
      }
      randomOrientation(i);
    }
    look(i);
    VX[i] = P.wind.x * K[i];
    VY[i] = -P.wind.y * K[i] - 25 * K[i];
  }

  // opening scatter: reference-matching seeds first, the rest anywhere on screen
  {
    const used = new Uint8Array(total);
    for (const [x, y, s, rot, bucket] of P.seeds) {
      const bi = P.buckets.findIndex((b) => b.name === bucket);
      let pick = -1;
      for (let i = 0; i < total && pick < 0; i++) {
        if (used[i] || BK[i] !== bi) continue;
        if (s >= 60 ? HUGE[i] : !HUGE[i]) pick = i;
      }
      if (pick < 0) continue;
      used[pick] = 1;
      spawn(pick, [x, y, s, rot]);
    }
    // the rest: a few already on screen, the others queued above the frame so they trickle in
    // (reduced motion keeps only the seeds and a handful more: a still frame like the reference)
    let extra = reduced ? 6 : Math.round(total * 0.25);
    for (let i = 0; i < total; i++) {
      if (used[i]) continue;
      if (!HUGE[i] && extra > 0) {
        spawn(i, 'screen');
        extra--;
      } else {
        spawn(i, 'edge');
        if (Y[i] < 0) Y[i] -= rnd() * REF.h * 1.2; // staggered entry
      }
    }
  }

  // ---- simulation ----
  const v3 = new THREE.Vector3();
  const qq = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const mat = new THREE.Matrix4();
  const tmpA = [0, 0, 0];
  let active = 1;
  // [sim clock, sub-step]: a typed array, and read inside step() rather than passed to it
  // (closure doubles box on every write; double arguments box on every non-inlined call)
  const CLK = new Float64Array(3);
  CLK[2] = 1; // horizontal squeeze (narrow / portrait views: the 16:9 design range → the visible width)

  function writeInstance(i) {
    designToWorld(X[i] / REF.w, Y[i] / REF.h, D[i], tmpA);
    v3.set(tmpA[0] * CLK[2], tmpA[1], tmpA[2]); // CLK[2]: horizontal squeeze into a narrow view
    qq.set(Q[i * 4], Q[i * 4 + 1], Q[i * 4 + 2], Q[i * 4 + 3]);
    sc.setScalar(pxToWorld(SZ[i], D[i]));
    mat.compose(v3, qq, sc);
    meshes[BK[i]].setMatrixAt(SLOT[i], mat);
    // mid / far petals fade into the bottom fog
    if (BK[i] < 2) {
      const geo = meshes[BK[i]].geometry;
      const base = BK[i] === 0 ? 0.72 : 0.88;
      const blur = geo.attributes.iBlur.array[SLOT[i]];
      geo.attributes.iAlpha.array[SLOT[i]] = base * (1 - 0.32 * smooth(0.02, 0.25, blur)) * (1 - smooth(P.fogY[0], P.fogY[1], Y[i] / REF.h));
    }
  }
  function flush() {
    for (const m of meshes) {
      m.instanceMatrix.needsUpdate = true;
      const a = m.geometry.attributes;
      a.iBlur.needsUpdate = a.iAlpha.needsUpdate = a.iFade.needsUpdate = a.iCurl.needsUpdate = true;
    }
  }
  for (let i = 0; i < total; i++) writeInstance(i);
  flush();

  // pointer → per-petal push (screen space), once per frame. The projection is inlined with the
  // view-projection matrix copied into a typed array: helper calls with double arguments
  // (designToWorld, Vector3.project) would box them for every petal.
  const vpM = new THREE.Matrix4();
  const VP = new Float64Array(16);
  const PT = new Float64Array(4); // [pointer x, pointer y, radius, push] (CSS px)
  function pointerPush(pointer, camera, vw, vh) {
    const on = pointer && pointer.inside;
    if (!on) {
      PUSHX.fill(0);
      PUSHY.fill(0);
      return;
    }
    camera.updateMatrixWorld();
    vpM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const e = vpM.elements;
    for (let k = 0; k < 16; k++) VP[k] = e[k];
    PT[0] = pointer.x;
    PT[1] = pointer.y;
    PT[2] = P.pointer.radiusCss;
    PT[3] = P.pointer.push / (cssPerRef() || 1);
    for (let i = 0; i < total; i++) {
      PUSHX[i] = 0;
      PUSHY[i] = 0;
      const hh = D[i] * TAN;
      const wx = (X[i] / REF.w - 0.5) * 2 * hh * A0 * CLK[2];
      const wy = (0.5 - Y[i] / REF.h) * 2 * hh;
      const wz = -D[i];
      const cw = VP[3] * wx + VP[7] * wy + VP[11] * wz + VP[15];
      if (cw <= 1e-6) continue;
      const sx = ((VP[0] * wx + VP[4] * wy + VP[8] * wz + VP[12]) / cw + 1) * 0.5 * vw;
      const sy = (1 - (VP[1] * wx + VP[5] * wy + VP[9] * wz + VP[13]) / cw) * 0.5 * vh;
      const dx = sx - PT[0];
      const dy = sy - PT[1];
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d >= PT[2] || d < 1e-3) continue;
      const q = 1 - d / PT[2];
      const f = q * q * PT[3] * K[i];
      PUSHX[i] = (dx / d) * f;
      PUSHY[i] = -(dy / d) * f; // y up
    }
  }

  function step(i) {
    const h = CLK[1];
    const t = CLK[0];
    const o = i * 4;
    const qx = Q[o];
    const qy = Q[o + 1];
    const qz = Q[o + 2];
    const qw = Q[o + 3];
    // petal normal
    const nx = 2 * (qx * qz + qw * qy);
    const ny = 2 * (qy * qz - qw * qx);
    const nz = 1 - 2 * (qx * qx + qy * qy);
    const k = K[i];
    // air: breeze + divergence-free swirl (curl of a travelling stream function)
    const L = P.wind.len;
    const ax0 = X[i] / L + t * 0.13 + SEED[i] * 0.01;
    const ay0 = Y[i] / L - t * 0.09;
    const tu = P.wind.turb;
    const airX = (P.wind.x + tu * Math.sin(ay0 * 1.3) * Math.cos(ax0)) * k;
    const airY = (-P.wind.y + tu * Math.sin(ax0) * Math.cos(ay0 * 1.3) * 0.8) * k; // y up
    const vax = VX[i] - airX;
    const vay = VY[i] - airY;
    const vn = vax * nx + vay * ny;
    const kn = P.drag.normal;
    const kt = P.drag.tangent;
    const fx = -kn * vn * nx - kt * (vax - vn * nx) + PUSHX[i];
    const fy = -kn * vn * ny - kt * (vay - vn * ny) - P.gravity * k + PUSHY[i];
    VX[i] += fx * h;
    VY[i] += fy * h;
    // torque: a damped wobble about facing the viewer (the painting shows petals mostly face-on;
    // a petal falling truly broadside would be seen edge-on from here), driven by a periodic
    // flutter and the turbulence; the tilt it leaves makes the plate drag glide and side-slip
    const sg = nz < 0 ? -1 : 1;
    const g = P.align;
    // n × (0, 0, ±1) turns n toward the nearer of ±z
    let tx = ny * sg * g;
    let ty = -nx * sg * g;
    let tz = 0;
    const s = SEED[i];
    const fl = P.flutter * (0.6 + 0.4 * Math.min(1, Math.sqrt(vax * vax + vay * vay) / (50 * k)));
    tx += fl * Math.sin(t * (2.1 + (s % 1.3)) + s * 7) + 1.0 * Math.sin(t * 1.3 + s * 5);
    ty += fl * Math.cos(t * (1.7 + (s % 0.9)) + s * 3) + 1.0 * Math.sin(t * 1.7 + s * 3);
    tz += 0.6 * Math.sin(t * 0.9 + s * 11);
    const wo = i * 3;
    let wx = W[wo] + (tx - P.angDamp * W[wo]) * h;
    let wy = W[wo + 1] + (ty - P.angDamp * W[wo + 1]) * h;
    let wz = W[wo + 2] + (tz - P.angDamp * W[wo + 2]) * h;
    // spin about the petal's own normal
    const wn = wx * nx + wy * ny + wz * nz;
    const ds = (SPIN[i] - wn) * (1 - Math.exp(-2 * h));
    wx += ds * nx;
    wy += ds * ny;
    wz += ds * nz;
    W[wo] = wx;
    W[wo + 1] = wy;
    W[wo + 2] = wz;
    // q += ½ h (ω ⊗ q)
    Q[o] = qx + 0.5 * h * (wx * qw + wy * qz - wz * qy);
    Q[o + 1] = qy + 0.5 * h * (wy * qw + wz * qx - wx * qz);
    Q[o + 2] = qz + 0.5 * h * (wz * qw + wx * qy - wy * qx);
    Q[o + 3] = qw + 0.5 * h * (-wx * qx - wy * qy - wz * qz);
    normQ(i);
    // move (screen y is down)
    const vmax = 900 * k;
    if (VX[i] > vmax) VX[i] = vmax;
    else if (VX[i] < -vmax) VX[i] = -vmax;
    if (VY[i] > vmax) VY[i] = vmax;
    else if (VY[i] < -vmax) VY[i] = -vmax;
    X[i] += VX[i] * h;
    Y[i] -= VY[i] * h;
    const m = SZ[i] + 40;
    if (Y[i] > REF.h + m || X[i] < -m || X[i] > REF.w * 1.35 || Y[i] < -REF.h * 2.5 || !(X[i] === X[i]) || !(Y[i] === Y[i])) spawn(i, 'edge');
  }

  function isActive(i) {
    return SLOT[i] < meshes[BK[i]].count;
  }

  /** frame: { dt, pointer:{x, y, inside}, vw, vh, camera } */
  function update(frame) {
    if (reduced) return;
    let dt = frame.dt;
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.05);
    pointerPush(frame.pointer, frame.camera, frame.vw, frame.vh);
    const n = dt > 1 / 50 ? 2 : 1;
    CLK[1] = dt / n;
    for (let k = 0; k < n; k++) {
      CLK[0] += CLK[1];
      for (let i = 0; i < total; i++) if (isActive(i)) step(i);
    }
    for (let i = 0; i < total; i++) if (isActive(i)) writeInstance(i);
    flush();
  }

  // gust / trickle release: petals leave from these world points (the swaying flowers)
  let relCursor = 0;
  function release(points, count, dir) {
    if (reduced) return 0;
    let done = 0;
    for (let c = 0; c < total && done < count; c++) {
      const i = (relCursor + c) % total;
      if (BK[i] !== 2 || HUGE[i] || !isActive(i)) continue;
      const p = points[(done * 7 + relCursor) % points.length];
      // world → reference px at the flower's own depth
      const dd = -p.z;
      const hh = dd * TAN;
      D[i] = Math.min(P.buckets[2].D[1], dd - 4);
      SZ[i] = 12 + rnd() * 7;
      X[i] = (p.x / (2 * hh * A0) + 0.5) * REF.w;
      Y[i] = (0.5 - p.y / (2 * hh)) * REF.h;
      look(i);
      VX[i] = (dir[0] * 70 + (rnd() - 0.5) * 40) * K[i];
      VY[i] = (dir[1] * 50 + (rnd() - 0.2) * 30) * K[i];
      randomOrientation(i);
      W[i * 3] = (rnd() - 0.5) * 6;
      W[i * 3 + 1] = (rnd() - 0.5) * 6;
      done++;
    }
    relCursor = (relCursor + done * 3 + 1) % total;
    return done;
  }

  /** portrait / narrow views: squeeze the design's width into the visible width (k ≤ 1) */
  function setSqueeze(k) {
    CLK[2] = Math.min(1, Math.max(0.1, k));
  }

  /** dynamic quality: keep this share of each bucket simulated and drawn */
  function setActive(share) {
    active = Math.max(0.2, Math.min(1, share));
    meshes.forEach((m, bi) => (m.count = Math.max(1, Math.ceil(nb[bi] * active))));
  }

  return {
    group,
    meshes,
    material,
    update,
    release,
    setActive,
    setSqueeze,
    get count() {
      return total;
    },
    get active() {
      return active;
    },
    _state: { X, Y, D, SZ, BK, HUGE },
  };
}
