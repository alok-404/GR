// GREVIX hero KATANA (M3). Fully procedural: swept geometry for the tsuka, fittings and a real
// shinogi-zukuri blade; extruded iron tsuba with sukashi openings; runtime-generated PBR maps;
// a procedural PMREM studio environment; its own key + rim lights; a soft mist wisp.
// Lives in CAMERA SPACE (stage.js: camera.add(katana.group)) at depth KATANA.depth (config.js).
import * as THREE from 'three';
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

export function createKatana({ quality = 'high', renderer } = {}) {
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

  const envMats = [];
  const phys = (o) => {
    const m = new THREE.MeshPhysicalMaterial({
      envMap,
      envMapIntensity: KD.lights.env,
      transparent: true, // the world is painted in the transparent list; see renderOrder
      opacity: 1,
      depthTest: true,
      depthWrite: true,
      ...o,
    });
    envMats.push(m);
    return m;
  };
  const meshes = [];
  const add = (geo, mat, parent = model, ro = RO) => {
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = ro;
    parent.add(m);
    meshes.push(m);
    return m;
  };

  const nv = hi ? 48 : 28;
  const H = KD.handle;

  // ---------------- TSUKA: lacquer section with raden dots ----------------
  const lacArc = ovalArcMap(H.ry, H.rz);
  const lacLen = P.lacquer[1] - P.lacquer[0];
  const Cl = lacArc.circumference;
  const dots = KD.dots.map((x, i, a) => ({
    u: x - P.lacquer[0],
    s: Cl / 2 + 1.1, // slightly above the front centre line
    ru: i === a.length - 1 ? 1.25 : 1.2,
    rs: i === a.length - 1 ? 1.5 : 1.0,
    crescent: i === a.length - 1,
  }));
  // mirror the row on the back face
  for (const d of dots.slice()) dots.push({ ...d, s: Cl - 1.1 });
  const lacMaps = makeLacquerMaps({ w: hi ? 1024 : 512, h: hi ? 256 : 128, len: lacLen, circ: Cl, dots });
  Object.values(lacMaps).forEach(keep);
  const lacquerSection = (x, v, out) => {
    const th = lacArc.angle((v + 0.5) % 1);
    const k = 0.985 + 0.015 * ((x - P.lacquer[0]) / lacLen); // the tsuka swells a hair toward the fuchi
    out[0] = H.ry * k * Math.sin(th);
    out[1] = H.rz * k * Math.cos(th);
  };
  const lacquerMat = phys({
    color: 0xffffff,
    map: lacMaps.map,
    normalMap: lacMaps.normalMap,
    roughnessMap: lacMaps.ormMap,
    roughness: 1,
    metalness: 0,
    specularIntensity: 0.2, // the gloss lives in the clearcoat; keep the urushi deep
    clearcoat: 1,
    clearcoatRoughness: 0.12,
  });
  add(sweep(cl, { stations: stationsLinear(P.lacquer[0], P.lacquer[1], hi ? 40 : 20), nv, section: lacquerSection }), lacquerMat);

  // ---------------- TSUKA-ITO: hishimaki wrap with menuki beneath ----------------
  const wrapRy = H.ry + 0.18;
  const wrapRz = H.rz + 0.18;
  const wrapArc = ovalArcMap(wrapRy, wrapRz);
  const Cw = wrapArc.circumference;
  const wrapLen = P.wrap[1] - P.wrap[0];
  const menuki = KD.menuki.map((m) => ({ u: m.x - P.wrap[0], s: m.side > 0 ? Cw / 2 : 0.0001, len: 11, hgt: 6.4, side: m.side }));
  // the back menuki straddles the v seam: add a wrapped copy
  const menukiTex = menuki.flatMap((m) => (m.side > 0 ? [m] : [{ ...m, s: 0 }, { ...m, s: Cw }]));
  const wrapMaps = makeWrapMaps({ w: hi ? 1024 : 512, h: hi ? 512 : 256, len: wrapLen, circ: Cw, ...KD.wrap, menuki: menukiTex });
  keep(wrapMaps.map);
  keep(wrapMaps.normalMap);
  keep(wrapMaps.ormMap);
  const wrapSection = (x, v, out) => {
    const th = wrapArc.angle((v + 0.5) % 1);
    let bump = 0;
    for (const m of menuki) {
      const ax = (x - P.wrap[0] - m.u) / (m.len / 2);
      const dth = m.side > 0 ? Math.atan2(Math.sin(th), Math.cos(th)) : Math.atan2(Math.sin(th - Math.PI), Math.cos(th - Math.PI));
      const ay = dth / 0.42;
      bump += Math.exp(-ax * ax * ax * ax - ay * ay * ay * ay);
    }
    const r = 1 + 0.12 * bump; // the wrap bulges over the menuki
    out[0] = wrapRy * r * Math.sin(th);
    out[1] = wrapRz * r * Math.cos(th);
  };
  const wrapMat = phys({
    color: 0xffffff,
    map: wrapMaps.map,
    normalMap: wrapMaps.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: wrapMaps.ormMap,
    metalnessMap: wrapMaps.ormMap,
    roughness: 1,
    metalness: 1,
    sheen: 0.55,
    sheenColor: new THREE.Color(KD.colors.sheen),
    sheenRoughness: 0.32,
  });
  add(sweep(cl, { stations: stationsLinear(P.wrap[0], P.wrap[1], hi ? 110 : 56), nv: hi ? 64 : 32, section: wrapSection }), wrapMat);

  // ---------------- metal fittings ----------------
  const engr = makeEngraveMaps({ w: hi ? 256 : 128, h: hi ? 512 : 256 });
  Object.values(engr).forEach(keep);
  const silverMat = phys({
    color: KD.colors.silver,
    map: engr.map,
    normalMap: engr.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: engr.ormMap,
    metalnessMap: engr.ormMap,
    roughness: 1,
    metalness: 1,
    envMapIntensity: KD.lights.env * 1.9,
  });
  const oval = (ry, rz) => (x, v, out) => {
    const th = 2 * Math.PI * (v - 0.5);
    out[0] = ry * Math.sin(th);
    out[1] = rz * Math.cos(th);
  };

  // KASHIRA: pommel cap with a rounded end, small shoulder toward the grip
  {
    const [x0, x1] = P.kashira;
    const st = [0, 0.12, 0.35, 0.7, 1.15, 1.7, 2.35, 3.2, 4.4, 5.6, 6.7, 7.5, 8.0].map((t) => x0 + (t / 8) * (x1 - x0));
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
    add(sweep(cl, { stations: st, nv, section: sec, vRepeat: 2, capStart: true, capEnd: true }), silverMat);
    // shitodome: eyelets the ito passes through, front and back
    const eyeGeo = new THREE.TorusGeometry(0.85, 0.26, hi ? 8 : 6, hi ? 20 : 12);
    const seppaMat0 = phys({ color: KD.colors.seppa, metalness: 1, roughness: 0.18 });
    for (const side of [1, -1]) {
      const e = add(eyeGeo, seppaMat0);
      const x = x0 + 4.2;
      e.position.set(x, cl.y(x), side * (rz - 0.08));
    }
  }

  // FUCHI: collar against the tsuba, slight flare and a lip
  {
    const [x0, x1] = P.fuchi;
    const st = stationsLinear(x0, x1, hi ? 14 : 8);
    const sec = (x, v, out) => {
      const t = (x - x0) / (x1 - x0);
      const k = 1 + 0.03 * t + 0.025 * Math.exp(-(((t - 0.95) / 0.06) ** 2));
      const th = 2 * Math.PI * (v - 0.5);
      out[0] = (H.ry + 0.42) * k * Math.sin(th);
      out[1] = (H.rz + 0.42) * k * Math.cos(th);
    };
    add(sweep(cl, { stations: st, nv, section: sec, vRepeat: 2, capStart: true, capEnd: true }), silverMat);
  }

  // SEPPA: thin silver washers on both faces of the tsuba
  const seppaMat = phys({ color: KD.colors.seppa, metalness: 1, roughness: 0.2 });
  const tsubaT = KD.tsuba.thick;
  for (const [a, b] of [[P.tsuba - tsubaT / 2 - 0.95, P.tsuba - tsubaT / 2 - 0.25], [P.tsuba + tsubaT / 2 + 0.25, P.tsuba + tsubaT / 2 + 0.95]]) {
    add(sweep(cl, { stations: [a, b], nv, section: oval(6.6, 5.5), capStart: true, capEnd: true }), seppaMat);
  }

  // HABAKI: wedge collar around the blade root with neko-gaki file marks
  const hab = makeHabakiMaps({ w: hi ? 256 : 128, h: hi ? 256 : 128 });
  Object.values(hab).forEach(keep);
  const habakiMat = phys({
    color: KD.colors.habaki,
    map: hab.map,
    normalMap: hab.normalMap,
    roughnessMap: hab.ormMap,
    metalnessMap: hab.ormMap,
    roughness: 1,
    metalness: 1,
    envMapIntensity: KD.lights.env * 2.2, // flat faces mirror the dark horizon: lift so the engraving reads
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
  add(sweep(cl, { stations: stationsLinear(P.habaki[0], P.habaki[1], hi ? 16 : 8), nv, section: habakiSection, capStart: true, capEnd: true }), habakiMat);

  // RIBBON TIE: navy silk cords crossing over the habaki (silver shows through the gaps) and a
  // knot at the blade end. The free ribbons (ribbons.js) leave from this knot (getRibbonAnchor).
  {
    const T = KD.tie;
    const tieMat = phys({
      color: T.color,
      roughness: 0.55,
      metalness: 0,
      specularIntensity: 0.4,
      sheen: 0.7,
      sheenColor: new THREE.Color(KD.colors.sheen),
      sheenRoughness: 0.35,
    });
    const f = {};
    const sec = [0, 0];
    // a closed cord loop hugging the habaki: x = xc + tilt·sin θ, so on the front face it runs
    // diagonally (a +tilt / −tilt pair crosses in an X); lifted off the surface by its radius
    class Cord extends THREE.Curve {
      constructor(xc, tilt, r) {
        super();
        this.xc = xc;
        this.tilt = tilt;
        this.r = r;
      }
      getPoint(a, out = new THREE.Vector3()) {
        const th = 2 * Math.PI * a;
        const x = this.xc + this.tilt * Math.sin(th);
        habakiSection(x, a + 0.5, sec);
        const rr = Math.hypot(sec[0], sec[1]) || 1;
        const k = (rr + this.r * 0.8) / rr;
        cl.frame(x, f);
        return out.set(f.px + f.nx * sec[0] * k, f.py + f.ny * sec[0] * k, sec[1] * k);
      }
    }
    const segs = hi ? 48 : 28;
    const rad = hi ? 6 : 5;
    for (const xc of T.cords) {
      add(new THREE.TubeGeometry(new Cord(xc, T.tilt, T.tube), segs, T.tube, rad, true), tieMat);
      add(new THREE.TubeGeometry(new Cord(xc, -T.tilt, T.tube), segs, T.tube, rad, true), tieMat);
    }
    add(new THREE.TubeGeometry(new Cord(T.ring, 0, T.ringTube), segs, T.ringTube, rad, true), tieMat);
    // the knot itself: a lump on the front (and one behind) at the habaki/blade junction
    const lump = new THREE.SphereGeometry(1, hi ? 14 : 10, hi ? 10 : 7);
    for (const side of [1, -1]) {
      const [lx, ly, lz] = T.knot;
      const m = add(lump, tieMat);
      cl.frame(lx, f);
      habakiSection(Math.min(lx, P.habaki[1]), 0.5, sec);
      m.position.set(f.px + f.nx * ly, f.py + f.ny * ly, side * (sec[1] + lz));
      m.rotation.z = Math.atan2(f.ty, f.tx);
      m.scale.set(...T.knotScale);
    }
  }

  // ---------------- TSUBA ----------------
  const iron = makeIronMaps({ w: hi ? 256 : 128, h: hi ? 256 : 128 });
  Object.values(iron).forEach(keep);
  const ironRim = {};
  for (const k of Object.keys(iron)) {
    ironRim[k] = keep(iron[k].clone());
    ironRim[k].repeat.set(14, 1);
    iron[k].repeat.set(1 / 6, 1 / 6);
  }
  const ironMat = phys({ color: 0xffffff, map: iron.map, normalMap: iron.normalMap, roughnessMap: iron.ormMap, metalnessMap: iron.ormMap, roughness: 1, metalness: 1 });
  const rimMat = phys({ color: 0xffffff, map: ironRim.map, normalMap: ironRim.normalMap, roughnessMap: ironRim.ormMap, metalnessMap: ironRim.ormMap, roughness: 0.85, metalness: 1 });
  const tg = tsubaGeometry({ ...KD.tsuba, quality });
  const tsuba = new THREE.Group();
  tsuba.position.set(P.tsuba, cl.y(P.tsuba), 0);
  tsuba.rotation.z = cl.angle(P.tsuba);
  model.add(tsuba);
  add(tg.plate, ironMat, tsuba);
  add(tg.rim, rimMat, tsuba);

  // ---------------- BLADE ----------------
  const B = KD.blade;
  const bladeMaps = makeBladeMaps({ w: hi ? 1024 : 512, h: hi ? 128 : 64, yokote: B.yokote, shinogi: B.shinogi });
  Object.values(bladeMaps).forEach(keep);
  const glintU = {
    uGlint: { value: new THREE.Vector4(-1, 0, KD.glint.width, 0) }, // pos, amp, width, hover sheen
    uGlintColor: { value: new THREE.Color(KD.colors.glint) },
  };
  const bladeMat = phys({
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
  add(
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
      nBody: hi ? 90 : 46,
      nKissaki: hi ? 28 : 14,
      nHira: hi ? 8 : 5,
    }),
    bladeMat,
  );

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

  function layout(rect, camera) {
    const W = innerWidth;
    const Hh = innerHeight;
    const D = KD.depth;
    const tanH = Math.tan((camera.fov * DEG) / 2);
    const aspect = camera.aspect;
    const halfH = D * tanH;
    st.worldPerPx = (2 * halfH) / Hh;
    const rr = KD.refRect;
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
    for (const m of envMats) m.envMapRotation.set(pitchBB, yawBB, 0, 'YXZ');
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
  const knot = { x: P.blade[0], y: cl.y(P.blade[0]) };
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

    // pointer parallax (normalised −1..1), eased
    let tx = 0;
    let ty = 0;
    if (!reduced && ptr && ptr.inside) {
      tx = Math.max(-1, Math.min(1, (ptr.x / innerWidth) * 2 - 1));
      ty = Math.max(-1, Math.min(1, (ptr.y / innerHeight) * 2 - 1));
    }
    const k = 1 - Math.exp(-dt * 2.4);
    st.par.x += (tx - st.par.x) * k;
    st.par.y += (ty - st.par.y) * k;
    // scroll inertia: the sword lags a touch behind fast scrolling
    const svT = reduced ? 0 : Math.max(-1, Math.min(1, (frame.scrollVel || 0) / 2500));
    st.sv += (svT - st.sv) * (1 - Math.exp(-dt * 3));

    const KP = KD.parallax;
    let bobPx = 0;
    let roll = 0;
    if (!reduced) {
      bobPx = Math.sin(2 * Math.PI * KD.bob.hz * t) * KD.bob.px;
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

  function getRibbonAnchor(out) {
    group.updateMatrix();
    _m.multiplyMatrices(group.matrix, base.matrix).multiply(float.matrix).multiply(model.matrix);
    return out.set(knot.x, knot.y, 0).applyMatrix4(_m);
  }
  /** Unit tangent of the blade at the ribbon knot, camera space (the ribbons are tied to it). */
  function getBladeAxis(out) {
    group.updateMatrix();
    _m.multiplyMatrices(group.matrix, base.matrix).multiply(float.matrix).multiply(model.matrix);
    const a = cl.angle(knot.x);
    return out.set(Math.cos(a), Math.sin(a), 0).transformDirection(_m);
  }
  function getAxis(out) {
    group.updateMatrix();
    _m.multiplyMatrices(group.matrix, base.matrix).multiply(float.matrix).multiply(model.matrix);
    _v2.set(tip.x - tail.x, tip.y - tail.y, 0);
    return out.copy(_v2).transformDirection(_m);
  }

  function dispose() {
    const geos = new Set();
    const mats = new Set();
    group.traverse((o) => {
      if (o.isMesh) {
        geos.add(o.geometry);
        mats.add(o.material);
      }
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
    key.dispose();
    rim.dispose();
    if (env) env.dispose();
    group.removeFromParent();
  }

  // a sensible default pose until layout() is called
  restMatrices();

  const api = {
    group,
    layout,
    update,
    getRibbonAnchor,
    getAxis,
    getBladeAxis,
    dispose,
    get hovered() {
      return st.hovered;
    },
    /** camera-space units per CSS px at the katana depth (valid after layout) */
    get pxToWorld() {
      return st.worldPerPx;
    },
    _debug: debug,
    _glint: glintU.uGlint.value, // read-only (pos, amp, width, hover sheen) for QA
    _stats() {
      let tris = 0;
      group.traverse((o) => {
        if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
      });
      return { tris, meshes: meshes.length, textures: textures.length };
    },
  };
  return api;
}
