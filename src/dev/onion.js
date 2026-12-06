// DEV ONLY — onion-skin overlay to align the live render with the reference.
//   O : reference at 35% opacity over the page (O again: off)
//   P : 50/50 split wipe (left = live, right = reference). Drag with mouse to move the split.
//   [ / ] : overlay opacity −/+ 5%
// Never imported in production (guarded by import.meta.env.DEV in main.js).
const REF_URL = '/dev-only/Misty_Sakura_Grevix_Landing_Page.png';

export function initOnion() {
  const img = document.createElement('img');
  img.src = REF_URL;
  img.alt = '';
  Object.assign(img.style, {
    position: 'fixed', inset: '0', width: '100vw', height: '100vh',
    objectFit: 'fill', pointerEvents: 'none', zIndex: '9999', display: 'none',
  });
  const line = document.createElement('div');
  Object.assign(line.style, {
    position: 'fixed', top: '0', bottom: '0', width: '1px', background: '#e0245e',
    zIndex: '10000', display: 'none', cursor: 'ew-resize',
  });
  const hud = document.createElement('div');
  Object.assign(hud.style, {
    position: 'fixed', right: '8px', bottom: '8px', zIndex: '10001',
    font: '11px/1.3 monospace', background: 'rgba(0,0,0,.65)', color: '#fff',
    padding: '4px 8px', borderRadius: '3px', display: 'none', pointerEvents: 'none',
  });
  document.body.append(img, line, hud);

  let mode = 'off';
  let opacity = 0.35;
  let split = 0.5;

  function render() {
    img.style.display = mode === 'off' ? 'none' : 'block';
    line.style.display = mode === 'split' ? 'block' : 'none';
    hud.style.display = mode === 'off' ? 'none' : 'block';
    if (mode === 'onion') {
      img.style.opacity = String(opacity);
      img.style.clipPath = 'none';
      hud.textContent = `ONION ${Math.round(opacity * 100)}%  [O] off  [ ] opacity`;
    } else if (mode === 'split') {
      img.style.opacity = '1';
      img.style.clipPath = `inset(0 0 0 ${split * 100}%)`;
      line.style.left = `${split * 100}%`;
      hud.textContent = `SPLIT live | reference  (drag)  [P] off`;
    }
  }

  addEventListener('keydown', (e) => {
    if (e.target.closest?.('input,textarea,[contenteditable]')) return;
    const k = e.key.toLowerCase();
    if (k === 'o') mode = mode === 'onion' ? 'off' : 'onion';
    else if (k === 'p') mode = mode === 'split' ? 'off' : 'split';
    else if (k === '[') opacity = Math.max(0.05, opacity - 0.05);
    else if (k === ']') opacity = Math.min(1, opacity + 0.05);
    else return;
    render();
  });

  let dragging = false;
  addEventListener('pointerdown', (e) => {
    if (mode === 'split' && Math.abs(e.clientX - split * innerWidth) < 24) dragging = true;
  });
  addEventListener('pointerup', () => (dragging = false));
  addEventListener('pointermove', (e) => {
    if (dragging) {
      split = Math.min(1, Math.max(0, e.clientX / innerWidth));
      render();
    }
  });

  // for automated screenshots
  window.__onion = {
    set(m, o) {
      mode = m;
      if (m === 'onion' && typeof o === 'number') opacity = o;
      if (m === 'split' && typeof o === 'number') split = o;
      render();
    },
  };
}
