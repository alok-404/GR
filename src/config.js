// GREVIX — single editable configuration file.
// Colors, anchors (normalized 0..1, origin top-left, 16:9 design), counts, speeds, languages.

export const PALETTE = {
  paper: '#F3F5F8',
  paperLow: '#EEF2F7',
  mist: '#FAFBFD',
  mistShadow: '#DDE4EE',
  mountainFar: '#D9E0EA',
  mountainMid: '#A9B8D0',
  mountainNear: '#6F84A4',
  inkDark: '#2A3B5C',
  ink: '#1B2A47',
  ensoFaint: '#C9D3E3',
  petal: '#EAF0FB',
  petalTip: '#9DB4E0',
  petalBlue: '#7F9AD6',
  petalCenter: '#4D63A8',
  bud: '#8FA6D9',
  saya: '#121A2C',
  ito: '#E6EAF1',
  steel: '#C9D1DC',
  ribbonA: '#B4BED0',
  ribbonB: '#D5DCE8',
  seigaiha: '#A9B8D0',
};

// Reference frame the composition was measured on (px). UI uses --u = 100vw / REF.w
export const REF = { w: 1456, h: 819 };

// Normalized anchors measured from the reference (x, y in 0..1).
export const ANCHORS = {
  logo: { x0: 0.03, x1: 0.16, y0: 0.03, y1: 0.12 },
  katana: { x0: 0.03, x1: 0.195, y: 0.11, ribbonEnd: [0.235, 0.17] },
  divider: { x: 0.222, y0: 0.03, y1: 0.125 },
  nav: { x0: 0.275, x1: 0.69, y: 0.075 },
  joinButton: { x0: 0.775, x1: 0.97, y0: 0.045, y1: 0.115 },
  enso: { cx: 0.5, cy: 0.3, r: 0.115, opacity: 0.12 },
  title: { x0: 0.23, x1: 0.76, y0: 0.33, y1: 0.58, cx: 0.5, cy: 0.46, tiltDeg: -4 },
  peaks: {
    farLeft: [0.31, 0.31],
    farMid: [0.56, 0.31],
    right: [0.82, 0.38],
    central: [0.6, 0.58],
  },
  cliff: { x0: 0.0, x1: 0.25, y0: 0.66, y1: 1.0 },
  pagoda: [0.855, 0.52],
  pagodaHill: { x0: 0.72, x1: 1.0, y0: 0.55, y1: 0.7 },
  branchTip: [0.74, 0.25],
  scroll: { x: 0.5, y0: 0.82, y1: 0.9, star: 0.912, chevron: 0.949 },
};

export const QUALITY = {
  default: 'high', // 'low' | 'medium' | 'high'
  maxDPR: 1.5,
  frameBudgetMs: 20,
  downgradeAfterMs: 2000,
  resolutionSteps: [1, 0.85, 0.7],
  levels: {
    high: { fogOctaves: 4, petals: 80, ribbonSegments: 24, dof: true, trees: 6000 },
    medium: { fogOctaves: 3, petals: 50, ribbonSegments: 18, dof: true, trees: 3500 },
    low: { fogOctaves: 2, petals: 20, ribbonSegments: 12, dof: false, trees: 1500 },
  },
};

export const CAMERA = { fov: 25, mouseParallaxDeg: 1.6, scrollDolly: 40 };

export const TIMING = {
  curtainMinMs: 2200,
  curtainMaxMs: 8000,
  revealMs: 3800,
  rollOutMs: 1400,
  holdMs: 1300,
  dissolveMs: 700,
  reducedCrossfadeMs: 600,
  rollEase: [0.22, 1, 0.36, 1],
  katanaBobHz: 0.15,
  katanaBobPx: 6,
  glintEveryS: [5, 7],
  gustEveryS: [8, 12],
};

// The 15 most spoken languages (total speakers). Non-Latin transliterations
// are defaults and MUST be verified by a native speaker (see README).
export const LANGUAGES = [
  { code: 'en', label: 'ENGLISH', text: 'GREVIX', script: 'latin' },
  { code: 'zh', label: '中文', text: '格雷维克斯', script: 'han', font: 'Ma Shan Zheng' },
  { code: 'hi', label: 'हिन्दी', text: 'ग्रेविक्स', script: 'devanagari', font: 'Yatra One' },
  { code: 'es', label: 'ESPAÑOL', text: 'GREVIX', script: 'latin' },
  { code: 'ar', label: 'العربية', text: 'غريفيكس', script: 'arabic', rtl: true, font: 'Aref Ruqaa' },
  { code: 'bn', label: 'বাংলা', text: 'গ্রেভিক্স', script: 'bengali', font: 'Galada' },
  { code: 'fr', label: 'FRANÇAIS', text: 'GREVIX', script: 'latin' },
  { code: 'ru', label: 'РУССКИЙ', text: 'ГРЕВИКС', script: 'cyrillic', font: 'Marck Script' },
  { code: 'pt', label: 'PORTUGUÊS', text: 'GREVIX', script: 'latin' },
  { code: 'ur', label: 'اردو', text: 'گریویکس', script: 'arabic', rtl: true, font: 'Noto Nastaliq Urdu' },
  { code: 'id', label: 'BAHASA INDONESIA', text: 'GREVIX', script: 'latin' },
  { code: 'ja', label: '日本語', text: 'グレヴィックス', script: 'kana', font: 'Yuji Boku' },
  { code: 'de', label: 'DEUTSCH', text: 'GREVIX', script: 'latin' },
  { code: 'pcm', label: 'NAIJÁ', text: 'GREVIX', script: 'latin' },
  { code: 'arz', label: 'مصري', text: 'جريفيكس', script: 'arabic', rtl: true, font: 'Aref Ruqaa' },
];

export const NAV = ['Home', 'About', 'Projects', 'Events', 'Community', 'Blog'];

// ---------------------------------------------------------------------------
// M2: MOUNTAIN WORLD
// Each layer is a real 3D relief mesh. Its silhouette is authored in normalized
// screen space of the 16:9 design (x right, y down) and un-projected at depth D
// (world units from the camera), so the composition matches the reference while
// lower slopes bulge toward the camera (true parallax + lighting).
//   pts     silhouette anchors [x, y] (hand-placed from the reference)
//   crag    silhouette ridged-multifractal amplitude (normalized screen units)
//   relief  how much lower slopes come toward the camera (× D × drop)
//   light/dark  lit pigment / shadow ink color for this depth (atmospheric perspective)
//   fade    [start, end] of the wet-on-wet dissolve into mist, in "drop" below the ridge
//   trees   { n, px:[min,max] (ref px), ridge: 0..1 (fraction hugging the ridge line) }
export const MOUNTAINS = [
  { id: 'far', D: 800, x: [-0.4, 1.4], crag: 0.004, relief: 0.9, cun: 0.35, rim: 0.12,
    light: '#DCE2EA', dark: '#B3BFCF', fade: [0.03, 0.09],
    pts: [[-0.4, 0.43], [0.0, 0.44], [0.1, 0.44], [0.17, 0.42], [0.22, 0.385], [0.25, 0.356], [0.275, 0.335], [0.291, 0.324], [0.31, 0.318], [0.322, 0.31], [0.332, 0.307], [0.343, 0.314], [0.36, 0.33], [0.38, 0.347], [0.41, 0.366], [0.44, 0.376], [0.47, 0.368], [0.497, 0.355], [0.52, 0.338], [0.535, 0.324], [0.548, 0.316], [0.5625, 0.307], [0.575, 0.315], [0.593, 0.329], [0.62, 0.344], [0.66, 0.364], [0.7, 0.38], [0.75, 0.392], [0.8, 0.39], [0.86, 0.37], [0.92, 0.345], [0.97, 0.335], [1.02, 0.34], [1.1, 0.36], [1.4, 0.4]],
    trees: { n: 0 } },
  { id: 'farLeft', D: 600, x: [-0.4, 0.62], crag: 0.003, relief: 0.8, cun: 0.25, rim: 0.08,
    light: '#E4E8EE', dark: '#C9D1DC', fade: [0.012, 0.05],
    pts: [[-0.4, 0.47], [-0.1, 0.465], [0.0, 0.455], [0.05, 0.447], [0.1, 0.436], [0.15, 0.431], [0.2, 0.438], [0.26, 0.446], [0.31, 0.456], [0.36, 0.472], [0.42, 0.5], [0.5, 0.53], [0.62, 0.56]],
    trees: { n: 0 } },
  { id: 'rightRange', D: 620, x: [0.5, 1.4], crag: 0.006, relief: 1.0, cun: 0.55, rim: 0.2,
    light: '#BAC5D3', dark: '#8797B0', fade: [0.04, 0.11],
    pts: [[0.5, 0.58], [0.6, 0.55], [0.66, 0.505], [0.706, 0.47], [0.75, 0.433], [0.775, 0.416], [0.796, 0.403], [0.808, 0.39], [0.818, 0.379], [0.826, 0.374], [0.836, 0.381], [0.85, 0.395], [0.872, 0.401], [0.895, 0.409], [0.918, 0.428], [0.94, 0.448], [0.97, 0.462], [1.0, 0.474], [1.1, 0.49], [1.4, 0.5]],
    trees: { n: 420, px: [2, 3.5], ridge: 0.7 } },
  { id: 'mid', D: 440, x: [-0.4, 1.4], crag: 0.005, relief: 1.0, cun: 0.4, rim: 0.12,
    light: '#CDD5E0', dark: '#9DABC0', fade: [0.03, 0.08],
    pts: [[-0.4, 0.62], [0.0, 0.6], [0.08, 0.598], [0.15, 0.59], [0.2, 0.582], [0.23, 0.577], [0.26, 0.586], [0.3, 0.6], [0.34, 0.6], [0.378, 0.591], [0.41, 0.585], [0.43, 0.579], [0.46, 0.566], [0.483, 0.555], [0.51, 0.545], [0.534, 0.536], [0.555, 0.547], [0.579, 0.565], [0.6, 0.566], [0.637, 0.549], [0.66, 0.552], [0.68, 0.555], [0.72, 0.575], [0.8, 0.6], [1.0, 0.62], [1.4, 0.62]],
    trees: { n: 700, px: [2, 4], ridge: 0.65 } },
  { id: 'behindPagoda', D: 380, x: [0.78, 1.4], crag: 0.006, relief: 1.1, cun: 0.6, rim: 0.2,
    light: '#A9B7C9', dark: '#7184A1', fade: [0.03, 0.09],
    pts: [[0.78, 0.6], [0.84, 0.56], [0.87, 0.515], [0.89, 0.49], [0.91, 0.47], [0.93, 0.456], [0.95, 0.458], [0.975, 0.465], [1.0, 0.47], [1.1, 0.5], [1.4, 0.52]],
    trees: { n: 420, px: [3.5, 7], ridge: 0.7 } },
  { id: 'leftBack', D: 300, x: [-0.4, 0.4], crag: 0.008, relief: 1.2, cun: 0.6, rim: 0.2,
    light: '#B8C3D1', dark: '#7084A0', fade: [0.05, 0.13],
    pts: [[-0.4, 0.56], [-0.08, 0.535], [0.0, 0.526], [0.017, 0.522], [0.032, 0.53], [0.045, 0.548], [0.06, 0.572], [0.08, 0.596], [0.1, 0.616], [0.12, 0.63], [0.144, 0.647], [0.18, 0.678], [0.25, 0.72], [0.4, 0.78]],
    trees: { n: 600, px: [4, 9], ridge: 0.75 } },
  { id: 'pagodaHill', D: 330, x: [0.55, 1.4], crag: 0.006, relief: 1.2, cun: 0.7, rim: 0.25,
    light: '#A9B7C8', dark: '#4F6384', fade: [0.06, 0.14],
    pts: [[0.55, 0.75], [0.62, 0.71], [0.66, 0.69], [0.706, 0.66], [0.735, 0.636], [0.757, 0.617], [0.775, 0.6], [0.79, 0.578], [0.81, 0.564], [0.83, 0.557], [0.857, 0.554], [0.88, 0.555], [0.905, 0.557], [0.93, 0.567], [0.963, 0.592], [1.0, 0.614], [1.1, 0.64], [1.4, 0.66]],
    trees: { n: 1100, px: [5, 12], ridge: 0.75 } },
  { id: 'central', D: 260, x: [0.2, 1.4], crag: 0.008, relief: 1.25, cun: 0.85, rim: 0.28,
    light: '#AEBBCB', dark: '#536688', fade: [0.1, 0.22],
    pts: [[0.2, 0.86], [0.3, 0.8], [0.4, 0.74], [0.44, 0.7], [0.466, 0.677], [0.483, 0.665], [0.51, 0.651], [0.545, 0.628], [0.57, 0.61], [0.585, 0.596], [0.597, 0.588], [0.605, 0.586], [0.613, 0.58], [0.622, 0.586], [0.632, 0.594], [0.645, 0.603], [0.67, 0.638], [0.7, 0.659], [0.74, 0.689], [0.78, 0.715], [0.81, 0.738], [0.86, 0.786], [0.9, 0.82], [1.0, 0.86], [1.4, 0.9]],
    trees: { n: 1500, px: [4, 9], ridge: 0.6 } },
  { id: 'leftCenter', D: 200, x: [-0.2, 1.0], crag: 0.009, relief: 1.25, cun: 0.85, rim: 0.3,
    light: '#ABB9C9', dark: '#4C5F80', fade: [0.09, 0.2],
    pts: [[-0.2, 0.76], [0.0, 0.75], [0.05, 0.745], [0.103, 0.735], [0.13, 0.715], [0.155, 0.696], [0.18, 0.68], [0.2, 0.668], [0.216, 0.663], [0.232, 0.67], [0.26, 0.694], [0.302, 0.73], [0.343, 0.757], [0.395, 0.787], [0.446, 0.822], [0.5, 0.838], [0.56, 0.855], [0.7, 0.9], [1.0, 0.96]],
    trees: { n: 1400, px: [5, 11], ridge: 0.6 } },
  { id: 'ghostHills', D: 85, x: [0.55, 1.4], crag: 0.01, relief: 1.0, cun: 0.4, rim: 0.15,
    light: '#C4CCD7', dark: '#93A1B4', fade: [0.03, 0.09],
    pts: [[0.55, 1.02], [0.62, 0.99], [0.68, 0.96], [0.705, 0.945], [0.73, 0.905], [0.76, 0.881], [0.8, 0.862], [0.83, 0.85], [0.86, 0.842], [0.885, 0.846], [0.91, 0.854], [0.95, 0.868], [1.0, 0.88], [1.1, 0.9], [1.4, 0.92]],
    trees: { n: 260, px: [7, 16], ridge: 0.85 } },
  { id: 'cliff', D: 70, x: [-0.4, 0.6], crag: 0.012, relief: 1.6, cun: 0.75, rim: 0.3, rock: 1, spurAspect: 0.3, spurAmp: 0.06, strata: [0.75, 0.66],
    light: '#BCC6D2', dark: '#2E405F', fade: [0.17, 0.29],
    pts: [[-0.4, 0.725], [-0.05, 0.725], [0.0, 0.728], [0.03, 0.733], [0.06, 0.732], [0.085, 0.738], [0.1, 0.748], [0.11, 0.768], [0.118, 0.788], [0.126, 0.802], [0.14, 0.824], [0.155, 0.846], [0.18, 0.861], [0.2, 0.873], [0.22, 0.889], [0.24, 0.909], [0.26, 0.934], [0.275, 0.95], [0.31, 0.97], [0.35, 1.0], [0.45, 1.06], [0.6, 1.12]],
    trees: { n: 320, px: [8, 18], ridge: 0.8 } },
];

// Fog banks rendered BETWEEN the mountain layers (D = depth, band = [y0, y1] design-space).
export const FOG_BANKS = [
  { D: 720, band: [0.36, 0.47], density: 0.7, speed: 0.004, scale: 2.2 },
  { D: 580, band: [0.45, 0.55], density: 0.55, speed: 0.005, scale: 2.4, wisp: 0.5 },
  { D: 480, band: [0.5, 0.61], density: 0.6, speed: 0.006, scale: 2.6, wisp: 0.4 },
  { D: 410, band: [0.57, 0.67], density: 0.8, speed: 0.007, scale: 2.8 },
  { D: 345, band: [0.52, 0.6], density: 0.35, speed: 0.011, scale: 3.4, wisp: 1 }, // wisps across the title's lower edge
  { D: 310, band: [0.62, 0.75], density: 0.85, speed: 0.008, scale: 3.0 },
  { D: 225, band: [0.7, 0.81], density: 0.9, speed: 0.01, scale: 3.2 },
  { D: 150, band: [0.76, 0.87], density: 0.94, speed: 0.012, scale: 3.4 },
  { D: 95, band: [0.82, 0.95], density: 0.95, speed: 0.015, scale: 3.6 },
  { D: 45, band: [0.88, 1.08], density: 0.7, speed: 0.022, scale: 4.2, wisp: 1 },
];

// Big faint enso behind the title (measured: center (0.5, 0.405), r ≈ 0.127 W).
export const ENSO = { D: 900, cx: 0.5, cy: 0.405, r: 0.116, width: 0.26, start: 112, sweep: 328, opacity: 0.5, drawMs: 2600, rotateDegPerS: 0.06 };

// Hero pines on the left cliff: [x, y(base), height] in design space.
export const CLIFF_PINES = [
  [0.008, 0.744, 0.075], [0.03, 0.74, 0.056], [0.054, 0.74, 0.066], [0.08, 0.744, 0.058],
  [0.104, 0.764, 0.046], [0.128, 0.803, 0.038], [0.152, 0.845, 0.034], [0.204, 0.878, 0.036], [0.24, 0.914, 0.032],
];
export const PAGODA = { x: 0.857, y: 0.556, height: 0.07, D: 328, pines: [[0.828, 0.56, 0.03], [0.842, 0.558, 0.022], [0.876, 0.558, 0.024], [0.89, 0.559, 0.03], [0.905, 0.561, 0.026]] };

// ---------------------------------------------------------------------------
// M3: HERO KATANA (src/katana/katana.js)
// Lives in CAMERA SPACE at depth `depth`, pinned to the HTML slot .logo-katana (whose box is
// refRect, in reference px). Model units = reference px: model x = ref x − 43,
// model y = 88.5 − ref y (up). Part stations follow the fractions measured on the reference.
export const KATANA = {
  depth: 20, // KDEPTH: camera-space distance (world units)
  refRect: { x0: 43, x1: 288, y0: 73, y1: 101, axis: 15.5 }, // the .logo-katana box (ref px)
  modelLength: 245, // kashira tip (x 0) → blade tip (x 245)
  // measured centreline of the reference sword (it arches: rises from the kashira, flat over the
  // wrap, droops along the blade)
  centerline: [[0, -3.0], [15, -1.9], [30, -0.8], [45, 0.3], [60, 1.2], [75, 1.75], [95, 2.05], [125, 2.1], [148, 1.85], [164.5, 1.4], [180, 0.6], [197.5, -0.5], [212.5, -1.6], [228, -3.0], [245, -4.7]],
  parts: {
    kashira: [0, 8], // ref 43–51
    lacquer: [8, 75], // ref 51–118 (raden dots + plain urushi)
    wrap: [75, 131.5], // ref 118–174.5 (hishimaki)
    fuchi: [131.5, 143], // ref 174.5–186
    tsuba: 144.9, // plate centre (ref ≈ 188)
    habaki: [146.8, 164], // ref 190–207
    blade: [164, 245], // ref 207–288
  },
  handle: { ry: 5.3, rz: 4.4 },
  // hishimaki wrap texture: one row of `diamonds` white X / bow-tie marks on the upper face
  // (centre bandC px above the front centre line; the X spans markTop px up, markBottom px down;
  // arm / core half widths in px; the upper arms end armReach × pitch out), dark cords elsewhere (cords cross through a band of half
  // height bandH; cordHalf = cord half width × pitch); fade = px over which the marks emerge
  // (speckled); menuki: length (px) and how far the wrap swells over it (× radius)
  wrap: { diamonds: 11, cordHalf: 0.2, bandC: 1.5, bandH: 3.2, markTop: 3.0, markBottom: 3.4, armHalf: 0.4, armReach: 0.36, coreHalf: 1.4, fade: 17, menukiLen: 7, menukiBulge: 0.12 },
  dots: [12, 18.4, 24.1, 29.9, 35.6, 40.6, 46.3], // raden inlays (model x); the last is a crescent
  menuki: [{ x: 100.4, side: 1 }, { x: 110, side: -1 }], // the front one snaps to a window centre
  tsuba: { ry: 13.8, rz: 12.4, thick: 1.7 },
  blade: { width0: 10.8, widthY: 9.2, yokote: 0.876, kasane0: 2.4, kasaneY: 1.8, shinogi: 0.6, tipDip: 0.38 },
  faceDeg: 9, // residual yaw: shows a sliver of the tsuba's blade-side face like the reference
  viewElevDeg: 6, // residual pitch: + shows a little of the top (mune, lacquer highlight)
  // levitation amplitude in REFERENCE px (converted with the slot scale, so it is the same
  // fraction of the sword on every viewport) and frequency
  bob: { refPx: 3.5, hz: TIMING.katanaBobHz },
  rollDeg: 1.1,
  parallax: { px: 3, yawDeg: 1.8, pitchDeg: 1.4 },
  glint: { every: TIMING.glintEveryS, dur: 1.15, amp: 0.85, hoverAmp: 1.7, hoverEvery: 1.9, width: 0.06 },
  colors: {
    lacquer: '#121A2C',
    silver: '#B4B9C1',
    seppa: '#C9CED6',
    habaki: '#B9BCC1',
    iron: '#FFFFFF',
    ironRim: '#C4C9D1',
    steel: '#DFE1E4',
    glint: '#F1F5FC',
    key: '#F2F5FA',
    rim: '#B4C5E6',
    mistTop: '#FAFBFD',
    mistUnder: '#C9D3E3',
  },
  // light intensities; *Env = per-part env-map multipliers; rimLift brightens the tsuba rim iron
  lights: { key: 4.2, rim: 1.0, env: 1.0, silverEnv: 1.15, habakiEnv: 2.4, ironEnv: 0.6, rimLift: 4 },
  mist: { opacity: 0.18 },
  // ribbon tie at the habaki (model x 146.8–164): no cord wraps (the collar shows as engraved
  // dark silver like the reference), only a small dark knot lump [x, y off the centreline, z lift]
  // on the front face. anchor = the ribbon knot point getRibbonAnchor() returns [model x, y off
  // the centreline]: it lands on ref (207, 89.5) at rest (the ribbons are tuned against it).
  tie: { color: '#1B2541', knot: [162.7, -1.9, 0.15], knotScale: [1.5, 2.1, 0.9], anchor: [163.15, -2.45] },
  renderOrder: 1000,
};

// ---------------------------------------------------------------------------
// M3: SILK RIBBONS tied at the habaki (src/katana/ribbons.js)
// Verlet cloth strips simulated in reference px on camera-space axes.
// Lengths in ref px, speeds in ref px/s, accelerations in ref px/s².
export const RIBBONS = {
  count: 2, // 1..3 ribbons (the first `count` entries of `ribbons`)
  hz: 120, // fixed simulation rate
  iterations: 8, // constraint relaxation passes per sub-step
  maxFrameDt: 0.1, // longer frames (tab switches, stalls) are clamped
  prewarm: 2.0, // seconds simulated by reset() so the ribbons start settled
  phase: 13, // sim clock at the start of the pre-warm: picks the opening (and reduced-motion) pose (dev-only/ribbons-stats.mjs --phases, then chosen by eye)
  damping: 0.01, // velocity loss per sub-step
  // Constraint stiffness per relaxation pass, calibrated at refSegments; bend and twist are
  // rescaled by (N / refSegments)² so a coarser strip (fewer, longer segments) keeps the
  // same physical stiffness. exit = how hard the knot clamps the direction of the first
  // cloth (one reference segment long) as it leaves the knot.
  refSegments: 24,
  stiffness: { stretch: 1, across: 1, shear: 0.7, bend: 0.25, twist: 0.12, exit: 0.535 },
  drag: { iso: 0.5, normal: 6 }, // 1/s: pull toward the air velocity (all / normal-only)
  // Flutter: the travelling pressure wave of a ribbon in a breeze, applied along the strip
  // normal. len = wavelength along the cloth (px), hz = wave frequency. The push scales
  // with the cloth's tension (∝ length still to come) so the ripple amplitude stays even
  // along the ribbon; tail = share left at the free end; knot = length (px) over which
  // it ramps in from the knot (the cinched cloth there cannot flap freely).
  flutter: { amp: 1500, len: 42, hz: 0.38, tail: 0.15, knot: 0 },
  plane: 3, // 1/s²: weak spring that keeps the ribbons near the katana's plane
  maxSpeed: 1500, // px/s safety clamp
  strainLimit: 0.08, // rail links / widths never leave ±8% of rest (Provot strain limiting)
  // view-facing bias (ribbons.js writeMesh): a row whose face-on share of the width drops below
  // this is turned toward the viewer (floor = half of it), so twists read as narrowings, never
  // hairlines (F4 gate: thin samples < 5%; tuned with dev-only/ribbons-stats.mjs)
  faceBias: 0.7,
  faceBiasTail: 0.95, // the frayed tail fans (flare zone) stay nearly face-on: pale fans, not threads (F5)
  // Slow global breeze (trails right and slightly down) with soft periodic gusts.
  wind: { speed: 70, dirDeg: -3, gust: 0.3, gustPeriod: 9.7 },
  // Curl-noise turbulence (divergence free), frozen into the air and advected
  // downstream so S-waves travel along the ribbons. len = wavelength (px).
  turb: {
    advect: 22,
    big: { len: 170, speed: 5.1, evolve: 0.25 }, // slow billow of the whole ribbon
    wave: { len: 48, speed: 20.8, evolve: 0.4 }, // travelling S-waves
    fine: { len: 20, speed: 8, evolve: 0.9 }, // small eddies → twist
  },
  pointer: { radiusCss: 150, push: 40, follow: 0.25, maxVel: 900 }, // push = air speed (px/s) at the pointer
  scroll: { gust: 1 / 1400, lift: 28, attack: 6, release: 1.5 },
  colors: { dark: '#22304D', mid: '#8E9DB6', light: '#B4BED0', tail: '#CDD1D8', sheen: '#E3E8F0' }, // tail: pale, near-neutral (F5)
  light: [-0.45, 0.65, 0.6], // camera space, top-left-front like the world's key light
  // optional cord wraps at the anchor; off on the page: the katana models the tie on its habaki (KATANA.tie)
  knot: { enabled: false, ry: 3.9, rz: 1.7, tube: 0.75, wraps: 2, gap: 1.5 },
  renderOrder: 1001,
  // Per ribbon. root = knot offset [along axis, up, toward camera] (px); tiltDeg turns the
  // root's width direction from "up" toward the viewer; exitDeg = direction the cloth leaves
  // the knot (view plane, relative to the axis); pose = initial trailing angle; stops = where
  // the colour ramp reaches mid / light / tail (fraction of length); flutter = optional scale
  // of the flutter push; taper/taperLen = width at the knot (× width) and fan-out length (px);
  // flare/flareLen = the tail fans out to flare × width over the last flareLen of the length;
  // strands/fray/split = the frayed end: strand count, spread of the cut, length the gaps open over.
  ribbons: [
    { length: 150, width: 5.6, taper: 0.55, taperLen: 28, gravity: 60, wind: 0.72, exitDeg: -10, root: [1.2, -2.6, 2.6], tiltDeg: 30, pose: -27,
      stops: [0.5, 0.7, 0.88], fadeStart: 0.8, tailAlpha: 0.8, flare: 2.1, flareLen: 0.25, strands: 3, fray: 0.28, split: 0.3, seed: 1.3 },
    { length: 158, width: 5.2, taper: 0.5, taperLen: 30, gravity: -2, wind: 1.2, exitDeg: -22, root: [0.6, -2.05, -2.8], tiltDeg: -20, pose: -11,
      stops: [0.2, 0.45, 0.85], fadeStart: 0.7, tailAlpha: 0.7, flare: 2.1, flareLen: 0.25, strands: 3, fray: 0.28, split: 0.3, seed: 2.7 },
    { length: 124, width: 5.2, taper: 0.55, taperLen: 20, gravity: 24, wind: 1.05, exitDeg: -45, root: [1.6, -3.0, 1.2], tiltDeg: 12, pose: -35, flutter: 0.5,
      stops: [0.3, 0.55, 0.8], fadeStart: 0.62, tailAlpha: 0.35, fray: 0.1, seed: 4.1 },
  ],
};

// ---------------------------------------------------------------------------
// M4: CHERRY BLOSSOM (src/blossom/branch.js, flowers.js)
// World-space group at depth D (design space un-projected, so it matches the reference at rest
// and gains parallax). Points are REFERENCE PX [x, y, dz]: dz = world units toward the camera.
// Branch radius r = [root, tip] in ref px. Clusters [x, y, n] are hand-placed flower groups
// read off the reference; each gets a twig from the nearest point of branch `b`.
export const BLOSSOM = {
  D: 55,
  seed: 7,
  branches: [
    // 0: main, enters from the right edge at y ≈ 100 and arches down-left to the tip (0.74, 0.25)
    { pts: [[1600, 80, 0], [1500, 96, 0.5], [1456, 106, 1], [1420, 124, 1.5], [1395, 140, 2], [1365, 150, 1.5], [1330, 155, 1], [1295, 157, 0.5], [1265, 161, 0], [1235, 166, -0.5], [1205, 171, -0.5], [1178, 176, 0], [1150, 184, 0.5], [1120, 192, 0.5], [1092, 199, 0], [1072, 203, 0]], r: [8, 0.9], taper: 0.5 },
    // 1: drooping sub-branch from the main one
    { parent: 0, pts: [[1376, 147, 1.8], [1364, 168, 1.6], [1350, 190, 1], [1330, 201, 0.5], [1309, 210, 0], [1291, 221, -0.5], [1276, 235, -0.5], [1264, 250, 0]], r: [3.8, 0.8] },
    // 2: upper branch behind the JOIN button (deeper and softer: atmospheric fade)
    { pts: [[1600, 22, -7], [1500, 40, -6], [1456, 50, -6], [1420, 60, -6], [1392, 63, -6], [1362, 52, -6], [1332, 39, -6], [1300, 28, -6]], r: [3.4, 0.7], fade: 0.4, barkFade: 0.65, blur: 0.12 },
    // 3: second branch at the right edge near y 0.30
    { pts: [[1600, 178, 2.5], [1500, 196, 2.5], [1456, 206, 2.5], [1433, 224, 2.5], [1416, 249, 2.5], [1405, 280, 2.5]], r: [5, 0.9], blur: 0.05 },
  ],
  clusters: [
    // [x, y, flowers, branch]
    [1074, 190, 3, 0], [1098, 156, 3, 0], [1150, 168, 4, 0], [1184, 134, 2, 0], [1236, 140, 4, 0],
    [1298, 134, 3, 0], [1340, 132, 2, 0], [1386, 92, 2, 0], [1432, 138, 3, 0], [1326, 180, 4, 1],
    [1360, 184, 2, 1], [1290, 214, 3, 1], [1262, 250, 1, 1], [1440, 184, 2, 3], [1440, 214, 1, 3],
    [1405, 276, 2, 3], [1422, 38, 3, 2], [1346, 34, 2, 2], [1310, 28, 1, 2], [1442, 84, 2, 2],
  ],
  edgeBlur: 0.08, // flowers toward the right edge go out of focus (petal-length units)
  edgeBlurX: [1395, 1460],
  buds: 13, // extra buds on short sprigs along the branches
  halfOpen: 0.12, // share of cluster flowers that are only half open
  flowerPx: { right: [28, 46], tip: [22, 30], xTip: 1130, xRight: 1360 }, // flower width (ref px) by x
  sprigs: { spacing: 44, len: [6, 13] }, // short bare twigs along the branches (ref px)
  twigR: [1.25, 0.55], // cluster twig radius (ref px)
  pedicel: [6, 13], // flower stem length (ref px)
  introSlide: 9, // world units the branch slides in from the right during the intro reveal
  // portrait / narrow views: the branch shrinks (scale = visible share × scale, at least
  // minScale) about the design's top-right corner (at anchorY), pinned to the visible top-right
  // corner and lowered by dropY (× half height) to clear the header
  mobile: { scale: 2.3, minScale: 0.5, anchorY: 0.0, dropY: 0.12 },
  sway: { px: 4.5, gustPx: 13, gustDir: [-0.55, -0.83], every: [8, 12], dur: 3.4, release: [4, 8] },
  colors: {
    bark: '#3A4560', barkDark: '#1C2334', barkLit: '#7C89A6', lichen: '#AEB9CC',
    base: '#43579A', mid: '#A3B8E4', tip: '#D3DEF3', bud: '#8FA6D9', stamen: '#4A5C9C', anther: '#2E3B70',
  },
  light: [-0.45, 0.65, 0.6],
};

// ---------------------------------------------------------------------------
// M4: FALLING PETALS (src/blossom/petals.js)
// Pool per quality (QUALITY.levels[q].petals). Each petal lives at a depth D in one of three
// buckets (they pass behind the nearer mountains; near petals draw after the katana) and is
// simulated in reference px on the screen plane. Sizes are on-screen ref px. Blur = circle of
// confusion: coc px = k · (1/D − 1/focus) in front of the focus, × behind for farther petals.
export const PETALS = {
  buckets: [
    { name: 'far', share: 0.25, D: [330, 430], px: [10, 16], renderOrder: -332 },
    { name: 'mid', share: 0.45, D: [95, 240], px: [12, 22], renderOrder: -88 },
    { name: 'near', share: 0.3, D: [9, 50], px: [22, 44], renderOrder: 1100, huge: 3, hugePx: [60, 140] },
  ],
  focus: 55, // the blossom's depth
  coc: { k: 230, behind: 0.35, max: 30 },
  gravity: 70, // px/s² (screen), scaled by (40/D)^0.4 so near petals fall faster on screen
  drag: { normal: 2.6, tangent: 0.35 }, // 1/s: plate drag across / along the petal
  align: 5, // restoring torque toward facing the viewer (rad/s² per unit tilt)
  flutter: 4.5, // periodic flutter torque (rad/s²): the wobble that tilts petals and makes them glide
  spin: [0.4, 1.6], // rad/s about the petal's own normal
  angDamp: 1.6,
  wind: { x: -34, y: 14, turb: 26, len: 260 }, // px/s (screen, y down): drift toward the lower left
  pointer: { radiusCss: 150, push: 900 }, // px/s² at the cursor, smooth falloff
  fogY: [0.83, 0.98], // mid/far petals fade into the bottom fog (design y)
  colors: { base: '#4E68B0', mid: '#809BD5', tip: '#B2C4E8' },
  // opening (and reduced-motion) scatter: petals seeded where the reference shows them
  // [x, y, px, rotDeg, bucket]
  seeds: [
    [62, 204, 22, -20, 'mid'], [45, 211, 10, 40, 'far'], [1005, 220, 17, 15, 'mid'], [80, 368, 22, -35, 'mid'],
    [220, 305, 9, 20, 'far'], [568, 506, 17, 60, 'mid'], [640, 527, 15, -10, 'mid'], [1429, 582, 16, 30, 'mid'],
    [1212, 593, 24, -25, 'near'], [1127, 657, 13, 10, 'mid'], [583, 721, 15, 40, 'mid'], [141, 765, 34, -30, 'near'],
    [1391, 700, 96, -32, 'near'], [1396, 277, 30, 20, 'near'], [1062, 105, 11, 0, 'far'], [1165, 237, 12, 35, 'far'],
    [58, 61, 8, 10, 'far'], [251, 108, 7, -20, 'far'], [534, 321, 7, 15, 'far'], [516, 412, 6, 50, 'far'],
  ],
};

// ---------------------------------------------------------------------------
// M5: TITLE (src/title/). The title is a plane in world space at depth D (in front of the far
// and mid ranges; the D 345 fog-wisp bank drifts over its lower edge). Its texture covers the
// design box `box` (reference px); every language is fitted to the reference title box `fit`.
// Latin: hand-authored stroke skeletons (reference px, measured off the reference title), each
// [points, width px, options]; strokes are painted in the listed order with a bristle brush
// (src/shared/brush.js). Non-Latin scripts: the subset brush fonts (src/title/fonts/), drawn
// with the same tilt and slant and passed through the same ink shader.
export const TITLE = {
  D: 350,
  box: { x0: 300, x1: 1156, y0: 262, y1: 484 }, // texture area (ref px)
  fit: { x0: 345, x1: 1100, y0: 300, y1: 440 }, // where the letters of every language must fit
  tiltDeg: -4,
  slant: 0.18, // italic shear for the font-based scripts (the reference lettering leans right)
  // extra weight for the brush fonts (stroked outline width × font size): thin ones get more
  fontBold: { default: 0.035, 'Yuji Boku': 0.1, 'Marck Script': 0.075, 'Ma Shan Zheng': 0.03 },
  // scripts with tall dots / deep descenders may use more height than TITLE.fit (the Latin
  // flourishes already reach well past it): scale on the fitted size
  fontFit: { 'Aref Ruqaa': 1.35, 'Noto Nastaliq Urdu': 1.55, Galada: 1.15 },
  tex: { w: 1536 },
  bristles: 56,
  strokes: [
    // G: the big arc, the tongue, the tail streak to the lower left, a thin drip
    [[[547, 333], [522, 329], [497, 335], [473, 346], [453, 360], [435, 377], [423, 396], [419, 411], [432, 422], [460, 426], [490, 419], [513, 409], [530, 398]], 24, { taper: [0.05, 0.12] }],
    [[[497, 378], [526, 375], [550, 375], [542, 392], [527, 407]], 18, {}],
    [[[442, 386], [404, 399], [364, 414], [328, 429]], 9, { dry: 0.9, taper: [0.02, 0.6] }],
    [[[518, 410], [507, 438], [494, 472]], 6, { dry: 0.8, taper: [0.02, 0.7] }],
    // R: stem, bowl, the long leg flourish
    [[[592, 338], [588, 372], [584, 404], [580, 432], [568, 462]], 20, { taper: [0.04, 0.5], dry: 0.6 }],
    [[[590, 340], [626, 336], [650, 347], [649, 363], [630, 375], [602, 380]], 17, {}],
    [[[606, 384], [642, 408], [682, 431], [732, 454]], 18, { taper: [0.04, 0.55], dry: 0.6 }],
    // E: spine and three bars
    [[[705, 342], [700, 380], [697, 418]], 16, {}],
    [[[702, 340], [732, 338], [760, 334]], 16, { taper: [0.02, 0.4] }],
    [[[700, 370], [728, 368], [753, 366]], 14, { taper: [0.02, 0.4] }],
    [[[696, 412], [732, 408], [768, 400]], 17, { taper: [0.02, 0.4] }],
    // V: left arm down, right arm up into the streak
    [[[789, 340], [800, 372], [811, 400], [819, 418]], 20, {}],
    [[[819, 418], [835, 386], [851, 350], [878, 306]], 16, { taper: [0.02, 0.55], dry: 0.6 }],
    // I (with its ink dot below, like a brushed "!")
    [[[899, 334], [896, 366], [893, 397]], 26, { taper: [0.04, 0.4] }],
    [[[889, 410], [887, 421]], 27, { taper: [0.25, 0.25] }],
    // X: the short arm, then the long slash from the top-right flourish
    [[[960, 338], [988, 360], [1012, 390], [1038, 413], [1062, 424], [1084, 427]], 20, { taper: [0.04, 0.4], dry: 0.5 }],
    [[[1108, 286], [1080, 312], [1052, 340], [1020, 370], [988, 398], [958, 420], [938, 434]], 20, { taper: [0.25, 0.2] }],
    // dry flicks: the long thin streaks the reference trails off its stroke ends
    [[[448, 382], [404, 404], [360, 424], [322, 440]], 5, { dry: 1, taper: [0.02, 0.5] }],
    [[[640, 410], [690, 438], [752, 462]], 6, { dry: 1, taper: [0.05, 0.5] }],
    [[[960, 420], [930, 440], [900, 456]], 5, { dry: 1, taper: [0.05, 0.6] }],
    [[[1066, 428], [1096, 422], [1112, 418]], 4, { dry: 1, taper: [0.1, 0.5] }],
  ],
  splatter: { count: 44, seed: 5 },
  // timing (brief 5.2): roll-out, hold, dissolve; reduced motion → crossfade only
  rollMs: 1400,
  holdMs: 1300,
  dissolveMs: 700,
  reducedCrossfadeMs: 600,
  ease: [0.22, 1, 0.36, 1],
  ink: '#1B2A47',
};

// ---------------------------------------------------------------------------
// M6: INTRO (src/intro/). The cloud curtain is the loading screen; the reveal timeline then
// brings the scene in (brief §7). Times in ms.
export const INTRO = {
  minMs: 2200, // the curtain stays at least this long
  maxMs: 8000, // …and at most about this long (then: medium quality, reveal anyway)
  settleFrames: 8, // frames rendered after everything has loaded, before the reveal
  revealMs: 3800,
  repeatFadeMs: 1000, // repeat visit in the session: mist fade only
  reducedFadeMs: 600, // prefers-reduced-motion: crossfade only
  navStaggerMs: 80,
};
