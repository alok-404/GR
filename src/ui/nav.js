// Navigation: active indicator (line + diamond) slides to the current section,
// mobile menu toggle, compact header after 80 px scroll.
export function initNav() {
  const header = document.getElementById('site-header');
  const nav = document.getElementById('main-nav');
  const links = [...nav.querySelectorAll('a')];
  const indicator = nav.querySelector('.nav-indicator');
  const toggle = header.querySelector('.menu-toggle');

  function moveIndicator(link) {
    const navBox = nav.getBoundingClientRect();
    const box = link.getBoundingClientRect();
    const ls = parseFloat(getComputedStyle(link).letterSpacing) || 0;
    const cx = box.left + (box.width - ls) / 2 - navBox.left; // ignore trailing tracking
    const w = indicator.offsetWidth;
    indicator.style.transform = `translateX(${cx - w / 2 - indicator.offsetLeft}px)`;
  }

  function setActive(id) {
    for (const a of links) {
      const on = a.getAttribute('href') === '#' + id;
      if (on) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
      if (on) moveIndicator(a);
    }
  }

  // highlight section in view
  const sections = links.map((a) => document.querySelector(a.getAttribute('href'))).filter(Boolean);
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) if (e.isIntersecting) setActive(e.target.id);
    },
    { rootMargin: '-45% 0px -50% 0px' },
  );
  sections.forEach((s) => io.observe(s));

  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    header.classList.toggle('menu-open', open);
  });
  nav.addEventListener('click', (e) => {
    if (e.target.closest('a')) {
      toggle.setAttribute('aria-expanded', 'false');
      header.classList.remove('menu-open');
    }
  });

  const onScroll = () => header.classList.toggle('is-compact', scrollY > 80);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  addEventListener('resize', () => {
    const cur = links.find((a) => a.hasAttribute('aria-current'));
    if (cur) moveIndicator(cur);
  });
  document.fonts?.ready.then(() => {
    const cur = links.find((a) => a.hasAttribute('aria-current'));
    if (cur) moveIndicator(cur);
  });
}
