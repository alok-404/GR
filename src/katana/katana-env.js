// Procedural studio environments for the katana (no HDR files).
// A small scene (a gradient dome + analytic softbox strips, all in one shader) is
// prefiltered with PMREMGenerator.fromScene. Directions are in camera space:
// +Z is behind the viewer, so faces turned toward the viewer reflect +Z.
// Two presets (assigned per material):
//   hilt  — dark horizon so lacquer stays deep navy and silver fittings read as mottled
//           mid-grey; bright overhead key strip for the lacquer's top highlight.
//   blade — bright zenith (mune), a blue-grey band just above the viewer's horizon (the
//           burnished shinogi-ji reads as the grey stripe of the reference) and a bright
//           paper-white floor (hira / hamon side).
import * as THREE from 'three';

const VERT = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
varying vec3 vDir;
uniform vec3 uZenith, uUpper, uBand, uFloor, uNadir, uFront;
uniform vec4 uBandEl;   // band lower edge (2 values: from, to), upper edge (from, to) in sin(elevation)
uniform vec4 uBoxes;    // intensities: key strip, low box, rim strip, hot line
float softbox(vec3 d, vec3 c, vec3 e1, vec3 e2, vec2 hs, float soft){
  float k = dot(d, c);
  if (k <= 0.0) return 0.0;
  vec3 p = d / k;
  float a = abs(dot(p, e1)) / hs.x;
  float b = abs(dot(p, e2)) / hs.y;
  return (1.0 - smoothstep(1.0 - soft, 1.0, a)) * (1.0 - smoothstep(1.0 - soft, 1.0, b));
}
float box(vec3 d, vec3 c, vec3 up, vec2 hs, float soft){
  c = normalize(c);
  vec3 e1 = normalize(cross(up, c));
  vec3 e2 = cross(c, e1);
  return softbox(d, c, e1, e2, hs, soft);
}
void main(){
  vec3 d = normalize(vDir);
  float el = d.y;
  vec3 col = uNadir;
  col = mix(col, uFloor, smoothstep(-0.95, -0.7, el));
  col = mix(col, uBand, smoothstep(uBandEl.x, uBandEl.y, el));
  col = mix(col, uUpper, smoothstep(uBandEl.z, uBandEl.w, el));
  col = mix(col, uZenith, smoothstep(0.62, 0.95, el));
  // the world in front of the viewer (behind the katana) is the pale misty paper
  float front = smoothstep(0.15, 0.6, -d.z) * (1.0 - smoothstep(0.3, 0.75, abs(el)));
  col = mix(col, uFront, front);
  // key softbox: long strip overhead toward the upper left (crisp top highlights)
  col += vec3(1.0, 1.02, 1.05) * uBoxes.x * box(d, vec3(-0.25, 0.95, 0.2), vec3(0.0, 0.0, -1.0), vec2(1.1, 0.2), 0.45);
  // broad low softbox behind the viewer
  col += vec3(1.0, 1.01, 1.03) * uBoxes.y * box(d, vec3(0.1, -0.45, 1.0), vec3(0.0, 1.0, 0.0), vec2(1.5, 0.32), 0.5);
  // narrow vertical rim strip back-right (cool) → bright edges on the fittings
  col += vec3(0.9, 1.0, 1.15) * uBoxes.z * box(d, vec3(0.95, 0.15, -0.3), vec3(0.0, 1.0, 0.0), vec2(0.06, 0.8), 0.3);
  // thin hot line upper-behind: a highlight that travels along the shinogi as the sword rolls
  col += vec3(1.0, 1.02, 1.06) * uBoxes.w * box(d, vec3(-0.15, 0.3, 1.0), vec3(0.0, 1.0, 0.0), vec2(0.9, 0.02), 0.4);
  gl_FragColor = vec4(col, 1.0);
}`;

const c = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k); // hex → linear (ColorManagement on)

export const ENV_PRESETS = {
  hilt: {
    // horizon kept dark (deep lacquer) but near-neutral, so the silver fittings and the habaki
    // do not mirror a navy cast (reference: fittings B−R ≈ 5–13)
    zenith: c('#F2F4F8', 1.6),
    upper: c('#7A808C'),
    band: c('#202329'),
    floor: c('#858A93'),
    nadir: c('#212429'),
    front: c('#CCD1D8'),
    bandEl: [-0.5, -0.3, 0.35, 0.75],
    boxes: [2.6, 0.25, 1.8, 0.0],
  },
  blade: {
    zenith: c('#F4F6FA', 1.45),
    upper: c('#DCE1E8', 1.15),
    band: c('#98A3B3'),
    floor: c('#F8F8F9', 1.5),
    nadir: c('#F0F1F3', 1.3),
    front: c('#E8ECF2'),
    bandEl: [-0.52, -0.4, -0.06, 0.04],
    boxes: [2.6, 0.5, 1.2, 1.4],
  },
};

function bake(pmrem, preset) {
  const p = ENV_PRESETS[preset];
  const scene = new THREE.Scene();
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uZenith: { value: p.zenith },
      uUpper: { value: p.upper },
      uBand: { value: p.band },
      uFloor: { value: p.floor },
      uNadir: { value: p.nadir },
      uFront: { value: p.front },
      uBandEl: { value: new THREE.Vector4(...p.bandEl) },
      uBoxes: { value: new THREE.Vector4(...p.boxes) },
    },
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), mat);
  scene.add(dome);
  const rt = pmrem.fromScene(scene, 0, 0.1, 100, { size: 256 });
  dome.geometry.dispose();
  mat.dispose();
  return rt;
}

// GPU bytes of one PMREM cube target (RGBA16F, its prefiltered mip chain)
function pmremBytes(rt) {
  let n = 0;
  const mips = rt.texture.mipmaps;
  if (mips && mips.length) for (const m of mips) n += m.width * m.height;
  else n = rt.width * rt.height * 4 / 3;
  return n * 6 * 8;
}

/**
 * Returns { hilt, blade } env textures (PMREM), their GPU size in bytes and dispose().
 * Two bakes are kept on purpose: the hilt needs a DARK horizon (lacquer stays deep navy, metal
 * reads mid-grey) while the blade needs a BRIGHT one (pale hira, grey shinogi-ji band). Both are
 * sampled around the same view-facing great circle, so one cube cannot hold both looks; r187's
 * PMREM floor is 256² per face (~4 MiB each).
 */
export function createKatanaEnv(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const hilt = bake(pmrem, 'hilt');
  const blade = bake(pmrem, 'blade');
  pmrem.dispose();
  return {
    hilt: hilt.texture,
    blade: blade.texture,
    bytes: pmremBytes(hilt) + pmremBytes(blade),
    dispose() {
      hilt.dispose();
      blade.dispose();
    },
  };
}
