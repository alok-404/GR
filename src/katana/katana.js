// GREVIX hero KATANA (M3). Fully procedural: swept geometry for the tsuka, fittings and a real
// shinogi-zukuri blade; extruded iron tsuba with sukashi openings; runtime-generated PBR maps;
// a procedural PMREM studio environment; its own key + rim lights; a soft mist wisp.
// Lives in CAMERA SPACE (stage.js: camera.add(katana.group)) at depth KATANA.depth (config.js).
//
// Budget (high tier): ~8k triangles, 10 draws (one merged mesh per material), 3 standard-material
// programs + the mist shader, footprint-sized maps (see katana-textures.js).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeCenterline, ovalArcMap, sweep, stationsLinear, bladeGeometry, tsubaGeometry } from './katana-geometry.js';
import { makeWrapMaps, makeLacquerMaps, makeEngraveMaps, makeHabakiMaps, makeIronMaps, makeBladeMaps } from './katana-textures.js';
import { createKatanaEnv } from './katana-env.js';
import { GLSL_NOISE } from '../shared/noise.js';
import { KATANA } from '../config.js';

// Tunables live in config.js (KATANA). Model units = reference px:
// model x = ref x − 43, model y = 88.5 − ref y (up). Re-exported for the dev lab.
export const KATANA_DEFAULTS = KATANA;

const DEG = Math.PI / 180;

// module-level scratch (no allocations per frame)
const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();

const MIST_VERT = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const MIST_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime, uOpacity;
uniform vec3 uTop, uUnder;
${GLSL_NOISE}
void main(){
  vec2 p = vUv;
  float ex = smoothstep(0.0, 0.3, p.x) * (1.0 - smoothstep(0.62, 1.0, p.x));
  float ey = smoothstep(0.0, 0.5, p.y) * (1.0 - smoothstep(0.5, 1.0, p.y));
  float n = fbm(vec2(p.x * 6.0 - uTime * 0.045, p.y * 2.0 + uTime * 0.015));
  float n2 = fbm(vec2(p.x * 14.0 + uTime * 0.03, p.y * 3.5) + n * 1.7);
  float d = ex * ey * smoothstep(0.32, 0.78, n * 0.6 + n2 * 0.5);
  vec3 col = mix(uUnder, uTop, smoothstep(0.3, 0.7, p.y + (n - 0.5) * 0.35));
  gl_FragColor = vec4(col, d * uOpacity);
  #include <colorspace_fragment>
}`;

/**
 * @param {object} o
 * @param {'low'|'medium'|'high'} [o.quality]
 * @param {THREE.WebGLRenderer} [o.renderer]  needed for the PMREM studio environment
 * @param {number} [o.reveal=1]  initial reveal (0 = invisible, 1 = fully shown); see setReveal()
 */
export function createKatana({ quality = 'high', renderer, reveal = 1 } = {}) {
  const KD = KATANA_DEFAULTS;
  const hi = quality !== 'low';
  const RO = KD.renderOrder;
  const L = KD.modelLength;
  const cl = makeCenterline(KD.centerline);
  const P = KD.parts;

  const group = new THREE.Group();
  group.name = 'katana';
  const base = new THREE.Group(); // layout: position / scale / static orientation
  const float = new THREE.Group(); // levitation: bob, roll, parallax about the pivot
  const model = new THREE.Group(); // model space (reference px)
  group.add(base);
  base.add(float);
  float.add(model);
  base.rotation.order = 'YXZ';
  float.rotation.order = 'YXZ';
  const pivot = { x: P.tsuba, y: cl.y(P.tsuba) }; // balance point near the tsuba
  model.position.set(-pivot.x, -pivot.y, 0);

  const textures = [];
  const keep = (t) => (textures.push(t), t);
  const env = renderer ? createKatanaEnv(renderer) : null;
  const envMap = env ? env.hilt : null;

  // All katana surfaces are MeshStandardMaterial (no clearcoat / sheen: invisible at 1x and they
  // multiply shader variants). Materials with maps all carry the same four slots (map, normal,
  // roughness, metalness) so they share one program.
  const mats = [];
  const std = (o) => {
    const m = new THREE.MeshStandardMaterial({
      envMap,
      envMapIntensity: KD.lights.env,
      transparent: true, // the world is painted in the transparent list; see renderOrder
      opacity: 1,
      depthTest: true,
      depthWrite: true,
      ...o,
    });
    mats.push(m);
    return m;
  };
  // geometry is collected per material and merged into one mesh each (one draw per material)
  const batches = new Map();
  const put = (geo, mat) => {
    if (!batches.has(mat)) batches.set(mat, []);
    batches.get(mat).push(geo);
    return geo;
  };

  const nv = hi ? 24 : 16;
  const H = KD.handle;
  const S = hi ? 1 : 0.5; // texture size scale (low tier = smaller sword on small screens)
  const tsz = (n) => Math.max(16, Math.round(n * S));

  // ---------------- TSUKA: lacquer section with raden dots ----------------
  const lacArc = ovalArcMap(H.ry, H.rz);
  const lacLen = P.lacquer[1] - P.lacquer[0];
  const Cl = lacArc.circumference;
  const dots = KD.dots.map((x, i, a) => ({
    u: x - P.lacquer[0],
    s: Cl / 2 + 1.1, // slightly above the front centre line
    ru: i === a.length - 1 ? 1.25 : 1.15,
    rs: i === a.length - 1 ? 1.5 : 0.95,
    crescent: i === a.length - 1,
  }));
  // mirror the row on the back face
  for (const d of dots.slice()) dots.push({ ...d, s: Cl - 1.1 });
  const lacMaps = makeLacquerMaps({ w: tsz(256), h: tsz(128), len: lacLen, circ: Cl, dots });
  Object.values(lacMaps).forEach(keep);
  const lacquerSection = (x, v, out) => {
    const th = lacArc.angle((v + 0.5) % 1);
    const k = 0.985 + 0.015 * ((x - P.lacquer[0]) / lacLen); // the tsuka swells a hair toward the fuchi
    out[0] = H.ry * k * Math.sin(th);
    out[1] = H.rz * k * Math.cos(th);
  };
  const lacquerMat = std({
    color: 0xffffff,
    map: lacMaps.map,
    normalMap: lacMaps.normalMap,
    roughnessMap: lacMaps.ormMap,
    metalnessMap: lacMaps.ormMap, // B = 0: dielectric (same slots as the other mapped parts)
    roughness: 1,
    metalness: 1,
  });
  put(sweep(cl, { stations: stationsLinear(P.lacquer[0], P.lacquer[1], hi ? 16 : 10), nv, section: lacquerSection }), lacquerMat);

  // ---------------- TSUKA-ITO: hishimaki wrap with a menuki beneath ----------------
  const wrapRy = H.ry + 0.18;
  const wrapRz = H.rz + 0.18;
  const wrapArc = ovalArcMap(wrapRy, wrapRz);
  const Cw = wrapArc.circumference;
  const wrapLen = P.wrap[1] - P.wrap[0];
  const WP = KD.wrap;
  const pitch = wrapLen / WP.diamonds;
  // menuki (front one centred in a window of the diamond band; the back one hidden behind)
  const menuki = KD.menuki.map((m) => {
    let u = m.x - P.wrap[0];
    if (m.side > 0) u = (Math.round(u / pitch - 0.5) + 0.5) * pitch;
    return { u, s: m.side > 0 ? Cw / 2 + WP.bandC : 0, len: WP.menukiLen, hgt: WP.bandH * 2, side: m.side };
  });
  // the back menuki straddles the v seam: add a wrapped copy for the texture
  const menukiTex = menuki.flatMap((m) => (m.side > 0 ? [m] : [m, { ...m, s: Cw }]));
  const wrapMaps = makeWrapMaps({ w: tsz(256), h: tsz(128), len: wrapLen, circ: Cw, ...WP, menuki: menukiTex });
  keep(wrapMaps.map);
  keep(wrapMaps.normalMap);
  keep(wrapMaps.ormMap);
  const wrapSection = (x, v, out) => {
    const th = wrapArc.angle((v + 0.5) % 1);
    const s = v * Cw;
    let bump = 0;
    for (const m of menuki) {
      const ax = (x - P.wrap[0] - m.u) / (m.len / 2);
      let dsv = Math.abs(s - m.s);
      dsv = Math.min(dsv, Cw - dsv);
      const ay = dsv / (m.hgt / 2);
      bump += Math.exp(-ax * ax * ax * ax - ay * ay * ay * ay);
    }
    const r = 1 + WP.menukiBulge * bump; // the wrap swells over the menuki
    out[0] = wrapRy * r * Math.sin(th);
    out[1] = wrapRz * r * Math.cos(th);
  };
  const wrapMat = std({
    color: 0xffffff,
    map: wrapMaps.map,
    normalMap: wrapMaps.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: wrapMaps.ormMap,
    metalnessMap: wrapMaps.ormMap,
    roughness: 1,
    metalness: 1,
  });
  put(sweep(cl, { stations: stationsLinear(P.wrap[0], P.wrap[1], hi ? 32 : 20), nv, section: wrapSection }), wrapMat);

  // ---------------- metal fittings ----------------
  const engr = makeEngraveMaps({ w: tsz(64), h: tsz(128) });
  Object.values(engr).forEach(keep);
  const silverMat = std({
    color: KD.colors.silver,
    map: engr.map,
    normalMap: engr.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: engr.ormMap,
    metalnessMap: engr.ormMap,
    roughness: 1,
    metalness: 1,
    envMapIntensity: KD.lights.env * KD.lights.silverEnv,
  });
  const oval = (ry, rz) => (x, v, out) => {
    const th = 2 * Math.PI * (v - 0.5);
    out[0] = ry * Math.sin(th);
    out[1] = rz * Math.cos(th);
  };
  // seppa washers and the kashira eyelets share one plain silver material
  const seppaMat = std({ color: KD.colors.seppa, metalness: 1, roughness: 0.3 });

  // KASHIRA: pommel cap with a rounded end, small shoulder toward the grip
  {
    const [x0, x1] = P.kashira;
    const st = [0, 0.12, 0.35, 0.7, 1.15, 1.7, 2.35, 3.2, 4.4, 5.6, 7.0, 8.0].map((t) => x0 + (t / 8) * (x1 - x0));
    const ry = H.ry + 0.3;
    const rz = H.rz + 0.28;
    const sec = (x, v, out) => {
      const t = x - x0;
      const dome = t < 2.6 ? 0.4 + 0.6 * Math.sqrt(1 - ((2.6 - t) / 2.6) ** 2) : 1;
      const lip = 1 + 0.02 * Math.exp(-(((t - 7.4) / 0.5) ** 2)); // fine rim toward the grip
      const th = 2 * Math.PI * (v - 0.5);
      out[0] = ry * dome * lip * Math.sin(th);
      out[1] = rz * dome * lip * Math.cos(th);
    };
    put(sweep(cl, { stations: st, nv, section: sec, vRepeat: 2, capStart: true, capEnd: true }), silverMat);
    // shitodome: eyelets the ito passes through, front and back (pre-transformed for merging)
    for (const side of [1, -1]) {
      const e = new THREE.TorusGeometry(0.85, 0.26, hi ? 4 : 3, hi ? 8 : 6);
      const x = x0 + 4.2;
      e.translate(x, cl.y(x), side * (rz - 0.08));
      put(e, seppaMat);
    }
  }

  // FUCHI: collar against the tsuba, slight flare and a lip
  {
    const [x0, x1] = P.fuchi;
    const st = stationsLinear(x0, x1, hi ? 6 : 4);
    const sec = (x, v, out) => {
      const t = (x - x0) / (x1 - x0);
      const k = 1 + 0.03 * t + 0.025 * Math.exp(-(((t - 0.95) / 0.06) ** 2));
      const th = 2 * Math.PI * (v - 0.5);
      out[0] = (H.ry + 0.42) * k * Math.sin(th);
      out[1] = (H.rz + 0.42) * k * Math.cos(th);
    };
    put(sweep(cl, { stations: st, nv, section: sec, vRepeat: 2, capStart: true, capEnd: true }), silverMat);
  }

  // SEPPA: thin silver washers on both faces of the tsuba
  const tsubaT = KD.tsuba.thick;
  for (const [a, b] of [[P.tsuba - tsubaT / 2 - 0.95, P.tsuba - tsubaT / 2 - 0.25], [P.tsuba + tsubaT / 2 + 0.25, P.tsuba + tsubaT / 2 + 0.95]]) {
    put(sweep(cl, { stations: [a, b], nv, section: oval(6.6, 5.5), capStart: true, capEnd: true }), seppaMat);
  }

  // HABAKI: wedge collar around the blade root — dark engraved silver, no taller than the tsuka
  const hab = makeHabakiMaps({ w: tsz(128), h: tsz(128) });
  Object.values(hab).forEach(keep);
  const habakiMat = std({
    color: KD.colors.habaki,
    map: hab.map,
    normalMap: hab.normalMap,
    roughnessMap: hab.ormMap,
    metalnessMap: hab.ormMap,
    roughness: 1,
    metalness: 1,
    envMapIntensity: KD.lights.env * KD.lights.habakiEnv,
  });
  const habakiSection = (x, v, out) => {
    const [x0, x1] = P.habaki;
    const t = (x - x0) / (x1 - x0);
    const ry = 5.95 - 0.3 * t; // must enclose the blade (half width 5.4 at the machi)
    const th = 2 * Math.PI * (v - 0.5);
    const sy = Math.sin(th);
    const cz = Math.cos(th);
    const y = ry * Math.sign(sy) * Math.pow(Math.abs(sy), 0.9);
    const f = (y / ry + 1) / 2; // 0 at the edge side, 1 at the mune side
    const rz = (2.2 - 0.5 * t) + (0.85 - 0.2 * t) * f; // thicker toward the mune
    out[0] = y;
    out[1] = rz * Math.sign(cz) * Math.pow(Math.abs(cz), 0.85);
  };
  put(sweep(cl, { stations: stationsLinear(P.habaki[0], P.habaki[1], hi ? 8 : 5), nv, section: habakiSection, capStart: true, capEnd: true }), habakiMat);

  // RIBBON KNOT: no cord wraps over the habaki (they read as a navy coil spring at 1x); only a
  // small dark silk lump on the front face where the free ribbons (ribbons.js) leave
  // (getRibbonAnchor).
  const tieMat = std({ color: KD.tie.color, roughness: 0.62, metalness: 0 });
  {
    const T = KD.tie;
    const f = {};
    const sec = [0, 0];
    const [lx, ly, lz] = T.knot;
    cl.frame(lx, f);
    habakiSection(Math.min(lx, P.habaki[1]), 0.5, sec);
    const lump = new THREE.SphereGeometry(1, hi ? 10 : 8, hi ? 7 : 6);
    lump.scale(...T.knotScale);
    lump.rotateZ(Math.atan2(f.ty, f.tx));
    lump.translate(f.px + f.nx * ly, f.py + f.ny * ly, sec[1] + lz);
    put(lump, tieMat);
  }

  // ---------------- TSUBA ----------------
  // near-black hammered iron plate; the rounded rim (mimi) is the same iron, polished brighter
  const iron = makeIronMaps({ w: tsz(64), h: tsz(64) });
  Object.values(iron).forEach((t) => {
    keep(t);
    t.repeat.set(1 / 6, 1 / 6); // plate uvs are shape units (model px): one tile ≈ 6 px
  });
  const ironMat = std({ color: KD.colors.iron, map: iron.map, normalMap: iron.normalMap, roughnessMap: iron.ormMap, metalnessMap: iron.ormMap, roughness: 1, metalness: 1, envMapIntensity: KD.lights.env * KD.lights.ironEnv });
  const rimMat = std({ color: new THREE.Color(KD.colors.ironRim).multiplyScalar(KD.lights.rimLift), map: iron.map, normalMap: iron.normalMap, roughnessMap: iron.ormMap, metalnessMap: iron.ormMap, roughness: 0.62, metalness: 1, envMapIntensity: KD.lights.env * 1.4 });
  {
    const tg = tsubaGeometry({ ...KD.tsuba, quality });
    // rim tube uvs (0..1 around, 0..1 across) → the plate's tile scale: 14 tiles around, 1 across
    const uv = tg.rim.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 14 * 6, uv.getY(i) * 6);
    const tm = new THREE.Matrix4().makeRotationZ(cl.angle(P.tsuba)).setPosition(P.tsuba, cl.y(P.tsuba), 0);
    tg.plate.applyMatrix4(tm);
    tg.rim.applyMatrix4(tm);
    put(tg.plate, ironMat);
    put(tg.rim, rimMat);
  }

  // ---------------- BLADE ----------------
  const B = KD.blade;
  const bladeMaps = makeBladeMaps({ w: tsz(512), h: tsz(64), yokote: B.yokote, shinogi: B.shinogi });
  Object.values(bladeMaps).forEach(keep);
  const glintU = {
    uGlint: { value: new THREE.Vector4(-1, 0, KD.glint.width, 0) }, // pos, amp, width, hover sheen
    uGlintColor: { value: new THREE.Color(KD.colors.glint) },
  };
  const bladeMat = std({
    color: KD.colors.steel,
    map: bladeMaps.map,
    roughnessMap: bladeMaps.ormMap,
    metalnessMap: bladeMaps.ormMap,
    roughness: 1,
    metalness: 1,
    envMap: env ? env.blade : null,
    envMapIntensity: KD.lights.env,
  });
  // glint: an emissive band sweeping along the blade (uv.x = along, uv.y = across)
  bladeMat.onBeforeCompile = (sh) => {
    sh.uniforms.uGlint = glintU.uGlint;
    sh.uniforms.uGlintColor = glintU.uGlintColor;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBladeUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n  vBladeUv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBladeUv;\nuniform vec4 uGlint;\nuniform vec3 uGlintColor;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
  {
    float gd = (vBladeUv.x - 0.08 * (vBladeUv.y - 0.5)) - uGlint.x; // slanted band
    float gw = uGlint.z;
    float band = exp(-gd * gd / (gw * gw));
    float core = exp(-gd * gd / (gw * gw * 0.06));
    float across = 0.55 + 0.45 * smoothstep(0.3, 0.8, vBladeUv.y); // hotter on the shinogi side
    totalEmissiveRadiance += uGlintColor * ((band * 0.45 + core * 0.9) * across * uGlint.y + uGlint.w * 0.06);
  }`,
      );
  };
  bladeMat.customProgramCacheKey = () => 'grevix-katana-blade';
  put(
    bladeGeometry(cl, {
      xRoot: P.blade[0],
      xHidden: P.blade[0] - 6,
      xTip: P.blade[1],
      width0: B.width0,
      widthY: B.widthY,
      yokote: B.yokote,
      kasane0: B.kasane0,
      kasaneY: B.kasaneY,
      shinogi: B.shinogi,
      tipDip: B.tipDip,
      nBody: hi ? 32 : 22,
      nKissaki: hi ? 12 : 8,
      nHira: hi ? 4 : 3,
    }),
    bladeMat,
  );

  // ---------------- one mesh per material ----------------
  const meshes = [];
  for (const [mat, geos] of batches) {
    let geo = geos[0];
    if (geos.length > 1) {
      for (const g of geos) if (!g.index) throw new Error('katana: merge needs indexed geometry');
      geo = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
    }
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = RO;
    model.add(m);
    meshes.push(m);
  }
  batches.clear();

  // ---------------- lights (camera space; aimed in layout) ----------------
  const key = new THREE.DirectionalLight(KD.colors.key, KD.lights.key);
  const rim = new THREE.DirectionalLight(KD.colors.rim, KD.lights.rim);
  group.add(key, key.target, rim, rim.target);
  const keyDir = new THREE.Vector3(-0.45, 0.8, 0.55).normalize(); // top-left, toward the viewer
  const rimDir = new THREE.Vector3(0.75, 0.35, -0.6).normalize(); // behind-right

  // ---------------- mist wisp (does not bob: belongs to the layout node) ----------------
  const mistMat = new THREE.ShaderMaterial({
    vertexShader: MIST_VERT,
    fragmentShader: MIST_FRAG,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: KD.mist.opacity },
      uTop: { value: new THREE.Color(KD.colors.mistTop) },
      uUnder: { value: new THREE.Color(KD.colors.mistUnder) },
    },
  });
  const mist = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mistMat);
  mist.renderOrder = RO - 1;
  mist.scale.set(270, 34, 1);
  mist.position.set(4, -17, -10);
  base.add(mist);

  // ---------------- layout ----------------
  const st = {
    worldPerPx: 0.01, // camera units per CSS px at the katana depth
    modelPerPx: 1,
    cssPerRef: 1, // CSS px per reference px (slot width / 245)
    vw: typeof innerWidth === 'number' ? innerWidth : 1456, // viewport (canvas CSS box) size
    vh: typeof innerHeight === 'number' ? innerHeight : 819,
    bbox: { x0: 0, x1: 0, y0: 0, y1: 0 },
    par: { x: 0, y: 0 },
    sv: 0,
    hovered: false,
    wasHovered: false,
    glintT0: -10,
    glintStrong: false,
    glintActive: false,
    nextGlint: 2.5,
    lastGlintEnd: -10,
    seed: 0x9e3779b9,
    laidOut: false,
    reveal: 1,
  };
  const rand = () => {
    st.seed = (Math.imul(st.seed, 1664525) + 1013904223) >>> 0;
    return st.seed / 4294967296;
  };
  const debug = { yawDeg: 0, pitchDeg: 0, glint: null }; // dev-only hooks for the lab page (glint: { pos, amp })

  function restMatrices() {
    float.position.set(pivot.x - L / 2, pivot.y, 0);
    float.rotation.set(0, 0, 0);
    base.updateMatrix();
    float.updateMatrix();
    model.updateMatrix();
  }
  const projX = (p, tanH, aspect, W) => ((p.x / -p.z / (tanH * aspect)) + 1) * 0.5 * W;
  const projY = (p, tanH, Hh) => (1 - p.y / -p.z / tanH) * 0.5 * Hh;
  function modelToCam(x, y, out) {
    _m.multiplyMatrices(base.matrix, float.matrix).multiply(model.matrix);
    return out.set(x, y, 0).applyMatrix4(_m);
  }

  /**
   * Fit the sword to the slot rect (CSS px, viewport coordinates).
   * vw / vh: the CSS size of the box the canvas is drawn into (default: the window's inner size;
   * pass the canvas clientWidth/clientHeight when a classic scrollbar narrows it).
   */
  function layout(rect, camera, vw = innerWidth, vh = innerHeight) {
    const W = vw;
    const Hh = vh;
    st.vw = vw;
    st.vh = vh;
    const D = KD.depth;
    const tanH = Math.tan((camera.fov * DEG) / 2);
    const aspect = camera.aspect;
    const halfH = D * tanH;
    st.worldPerPx = (2 * halfH) / Hh;
    const rr = KD.refRect;
    st.cssPerRef = rect.width / (rr.x1 - rr.x0);
    const axisY = rect.top + (rect.height * rr.axis) / (rr.y1 - rr.y0);
    const cx = rect.left + rect.width / 2;
    // start: model centre on the axis at depth D, plane parallel to the screen
    base.position.set((cx / W * 2 - 1) * halfH * aspect, (1 - (axisY / Hh) * 2) * halfH, -D);
    let s = (rect.width * st.worldPerPx) / L;
    // face the viewer (the sword sits off-axis), then keep a sliver of the tsuba face visible
    const yawBB = Math.atan2(-base.position.x, -base.position.z);
    const pitchBB = Math.atan2(base.position.y, -base.position.z);
    base.rotation.set(pitchBB + (KD.viewElevDeg + debug.pitchDeg) * DEG, yawBB - (KD.faceDeg - debug.yawDeg) * DEG, 0);
    // studio reflections are authored for a sword seen head-on: express them in the facing frame
    for (const m of mats) m.envMapRotation.set(pitchBB, yawBB, 0, 'YXZ');
    // perspective-exact fit: kashira tip → rect.left, blade tip → rect.right, axis → axisY
    for (let it = 0; it < 5; it++) {
      base.scale.setScalar(s);
      restMatrices();
      const xa = projX(modelToCam(0, 0, _v), tanH, aspect, W);
      const xb = projX(modelToCam(L, 0, _v), tanH, aspect, W);
      s *= rect.width / Math.max(1e-6, xb - xa);
      base.scale.setScalar(s);
      restMatrices();
      // the residual yaw puts the kashira nearer the lens than the tip, so perspective tilts
      // the sword; cancel that keystone with a compensating roll
      const ya = projY(modelToCam(0, 0, _v), tanH, Hh);
      const xa2 = projX(_v, tanH, aspect, W);
      const yb = projY(modelToCam(L, 0, _v2), tanH, Hh);
      const xb2 = projX(_v2, tanH, aspect, W);
      base.rotation.z += Math.atan2(yb - ya, xb2 - xa2);
      const ym = projY(modelToCam(L / 2, 0, _v), tanH, Hh);
      const zf = -_v.z / D;
      base.position.x += (rect.left - xa2) * st.worldPerPx * zf;
      base.position.y -= (axisY - ym) * st.worldPerPx * zf;
    }
    base.scale.setScalar(s);
    restMatrices();
    st.modelPerPx = st.worldPerPx / s;
    const m = 6 * (rect.height / (rr.y1 - rr.y0));
    st.bbox.x0 = rect.left - m;
    st.bbox.x1 = rect.left + rect.width + m;
    st.bbox.y0 = rect.top - m;
    st.bbox.y1 = rect.top + rect.height + m;
    // aim the lights at the sword
    key.target.position.copy(base.position);
    key.position.copy(base.position).addScaledVector(keyDir, 10);
    rim.target.position.copy(base.position);
    rim.position.copy(base.position).addScaledVector(rimDir, 10);
    st.laidOut = true;
  }

  // ---------------- per frame ----------------
  // the ribbon knot point (model px): KATANA.tie.anchor = [x, offset along the centreline normal]
  const knot = { x: 0, y: 0 };
  {
    const f = {};
    cl.frame(KD.tie.anchor[0], f);
    knot.x = f.px + f.nx * KD.tie.anchor[1];
    knot.y = f.py + f.ny * KD.tie.anchor[1];
  }
  // blade tangent at the machi (constant in model space: cached once, not per frame)
  const knotAngle = cl.angle(P.blade[0]);
  const knotTx = Math.cos(knotAngle);
  const knotTy = Math.sin(knotAngle);
  const tip = { x: L, y: cl.y(L) };
  const tail = { x: 0, y: cl.y(0) };

  function startGlint(t, strong) {
    st.glintActive = true;
    st.glintT0 = t;
    st.glintStrong = strong;
  }

  function update(frame) {
    const t = frame.t || 0;
    const dt = Math.min(frame.dt || 0, 0.1);
    const reduced = !!frame.reduced;
    const ptr = frame.pointer;
    const b = st.bbox;
    st.hovered = !!(ptr && ptr.inside && ptr.x >= b.x0 && ptr.x <= b.x1 && ptr.y >= b.y0 && ptr.y <= b.y1);

    // pointer parallax (normalised −1..1 over the canvas box), eased
    let tx = 0;
    let ty = 0;
    if (!reduced && ptr && ptr.inside) {
      tx = Math.max(-1, Math.min(1, (ptr.x / st.vw) * 2 - 1));
      ty = Math.max(-1, Math.min(1, (ptr.y / st.vh) * 2 - 1));
    }
    const k = 1 - Math.exp(-dt * 2.4);
    st.par.x += (tx - st.par.x) * k;
    st.par.y += (ty - st.par.y) * k;
    // scroll inertia: the sword lags a touch behind fast scrolling
    const svT = reduced ? 0 : Math.max(-1, Math.min(1, (frame.scrollVel || 0) / 2500));
    st.sv += (svT - st.sv) * (1 - Math.exp(-dt * 3));

    const KP = KD.parallax;
    let bobPx = 0; // CSS px
    let roll = 0;
    if (!reduced) {
      // levitation in reference px, converted with the slot scale: the same fraction of the
      // sword on every viewport
      bobPx = Math.sin(2 * Math.PI * KD.bob.hz * t) * KD.bob.refPx * st.cssPerRef;
      roll = (Math.sin(2 * Math.PI * 0.11 * t + 1.3) * 0.7 + Math.sin(2 * Math.PI * 0.047 * t + 0.4) * 0.3) * KD.rollDeg * DEG;
    }
    bobPx += st.sv * 3;
    roll += st.sv * 0.6 * DEG;
    const mp = st.modelPerPx;
    float.position.set(pivot.x - L / 2 + st.par.x * KP.px * mp, pivot.y + (bobPx - st.par.y * KP.px * 0.7) * mp, 0);
    float.rotation.set(st.par.y * KP.pitchDeg * DEG, st.par.x * KP.yawDeg * DEG, roll);
    float.updateMatrix();

    // glint scheduling (handle → tip sweep), stronger while hovered
    const G = KD.glint;
    const u = glintU.uGlint.value;
    if (!reduced) {
      if (st.hovered && !st.wasHovered) startGlint(t, true);
      if (!st.glintActive && t >= st.nextGlint) startGlint(t, st.hovered);
      if (!st.glintActive && st.hovered && t - st.lastGlintEnd > G.hoverEvery) startGlint(t, true);
      if (st.glintActive) {
        const p = (t - st.glintT0) / G.dur;
        if (p >= 1 || p < 0) {
          st.glintActive = false;
          st.lastGlintEnd = t;
          st.nextGlint = st.glintT0 + G.every[0] + rand() * (G.every[1] - G.every[0]); // start-to-start
          u.y = 0;
        } else {
          const e = p * p * (3 - 2 * p);
          u.x = -0.25 + 1.5 * e;
          u.y = (st.glintStrong ? G.hoverAmp : G.amp) * Math.pow(Math.sin(Math.PI * p), 0.6);
        }
      }
      u.w += ((st.hovered ? 1 : 0) - u.w) * (1 - Math.exp(-dt * 4));
    } else {
      // reduced motion: no sweep; hovering simply brightens a fixed highlight
      u.x = 0.55;
      u.y += ((st.hovered ? 0.5 : 0) - u.y) * (1 - Math.exp(-dt * 4));
      u.w = 0;
    }
    if (debug.glint) {
      u.x = debug.glint.pos;
      u.y = debug.glint.amp;
    }
    st.wasHovered = st.hovered;
    mistMat.uniforms.uTime.value = reduced ? 0 : t;
  }

  /** Fade the whole sword (all katana materials and the mist) in or out: v = 0..1. */
  function setReveal(v) {
    const r = v <= 0 ? 0 : v >= 1 ? 1 : v;
    st.reveal = r;
    for (const m of mats) m.opacity = r;
    mistMat.uniforms.uOpacity.value = KD.mist.opacity * r;
    const vis = r > 0.001; // fully hidden: skip the draws
    for (const m of meshes) m.visible = vis;
    mist.visible = vis;
  }

  function getRibbonAnchor(out) {
    group.updateMatrix();
    _m.multiplyMatrices(group.matrix, base.matrix).multiply(float.matrix).multiply(model.matrix);
    return out.set(knot.x, knot.y, 0).applyMatrix4(_m);
  }
  /** Unit tangent of the blade at the ribbon knot, camera space (the ribbons are tied to it). */
  function getBladeAxis(out) {
    group.updateMatrix();
    _m.multiplyMatrices(group.matrix, base.matrix).multiply(float.matrix).multiply(model.matrix);
    return out.set(knotTx, knotTy, 0).transformDirection(_m);
  }
  function getAxis(out) {
    group.updateMatrix();
    _m.multiplyMatrices(group.matrix, base.matrix).multiply(float.matrix).multiply(model.matrix);
    _v2.set(tip.x - tail.x, tip.y - tail.y, 0);
    return out.copy(_v2).transformDirection(_m);
  }

  function dispose() {
    const geos = new Set();
    const ms = new Set();
    group.traverse((o) => {
      if (o.isMesh) {
        geos.add(o.geometry);
        ms.add(o.material);
      }
    });
    geos.forEach((g) => g.dispose());
    ms.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
    key.dispose();
    rim.dispose();
    if (env) env.dispose();
    group.removeFromParent();
  }

  // a sensible default pose until layout() is called
  restMatrices();
  setReveal(reveal);

  const api = {
    group,
    layout,
    update,
    setReveal,
    getRibbonAnchor,
    getAxis,
    getBladeAxis,
    dispose,
    get hovered() {
      return st.hovered;
    },
    /** current reveal 0..1 (setReveal) */
    get reveal() {
      return st.reveal;
    },
    /** camera-space units per CSS px at the katana depth (valid after layout) */
    get pxToWorld() {
      return st.worldPerPx;
    },
    _debug: debug,
    _glint: glintU.uGlint.value, // read-only (pos, amp, width, hover sheen) for QA
    _stats() {
      let tris = 0;
      let draws = 0;
      group.traverse((o) => {
        if (o.isMesh) {
          draws++;
          tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
        }
      });
      let texBytes = 0;
      for (const t of textures) texBytes += t.image.width * t.image.height * 4 * (t.generateMipmaps ? 4 / 3 : 1);
      return { tris, meshes: draws, materials: mats.length + 1, textures: textures.length, texKiB: Math.round(texBytes / 1024), envMiB: env ? env.bytes / 1048576 : 0 };
    },
  };
  return api;
}
