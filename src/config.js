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
