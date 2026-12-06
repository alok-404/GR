// GREVIX M7: the rest of the site — section reveals, smooth scroll, cloud-wipe jumps.
//   reveals   each section's kicker and heading rise in, its ink-brush rule draws itself
//             (clip from the left) and its blocks mist-fade in with a stagger (ScrollTrigger)
//   Lenis     smooth scrolling (off for reduced motion); held while the intro runs
//   jumps     in-page links travel through the cloud wipe (the intro's clouds close, the page
//             jumps, the clouds part), then focus moves to the target's heading
//   menu      the mobile paper panel closes on Escape and after a jump
// Loaded lazily (it shares the GSAP chunk with the intro's reveal).
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { createCurtain } from '../intro/clouds.js';

export function initSite() {
  const html = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  gsap.registerPlugin(ScrollTrigger);

  // ---- section reveals ----
  const sections = [...document.querySelectorAll('.content-section')];
  for (const sec of sections) {
    const head = [...sec.querySelectorAll('.sec-kicker, h2')];
    const rule = sec.querySelector('.h-rule');
    const blocks = [...sec.querySelectorAll('.sec-lead, .cards > li, .events > li, :scope > .card-cta')];
    [...head, ...blocks].forEach((el) => el.setAttribute('data-reveal', ''));
    if (rule) rule.style.clipPath = 'inset(0 100% 0 0)';
    const tl = gsap.timeline({ paused: true });
    if (reduced) {
      tl.to([...head, ...blocks], { opacity: 1, duration: 0.4 }, 0);
      if (rule) tl.set(rule, { clipPath: 'inset(0 0% 0 0)' }, 0);
    } else {
      tl.fromTo(head, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.7, ease: 'power2.out', stagger: 0.08 }, 0);
      if (rule) tl.to(rule, { clipPath: 'inset(0 0% 0 0)', duration: 0.9, ease: 'power2.inOut' }, 0.15);
      tl.fromTo(blocks, { opacity: 0, y: 22, filter: 'blur(8px)' }, { opacity: 1, y: 0, filter: 'blur(0px)', duration: 0.9, ease: 'power2.out', stagger: 0.12, clearProps: 'filter' }, 0.25);
    }
    ScrollTrigger.create({ trigger: sec, start: 'top 78%', once: true, onEnter: () => tl.play() });
  }
  html.classList.add('reveal-armed');

  // ---- smooth scroll ----
  let lenis = null;
  if (!reduced) {
    lenis = new Lenis({ lerp: 0.1, wheelMultiplier: 0.9 });
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add((t) => lenis.raf(t * 1000));
    gsap.ticker.lagSmoothing(0);
    // the intro locks the page: hold Lenis until it ends
    const sync = () => (html.classList.contains('intro') ? lenis.stop() : lenis.start());
    sync();
    new MutationObserver(sync).observe(html, { attributes: true, attributeFilter: ['class'] });
  }

  // ---- cloud wipe between sections ----
  let wipe = null;
  function getWipe() {
    if (wipe) return wipe;
    const el = document.createElement('div');
    el.className = 'wipe';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<canvas class="curtain-gl"></canvas>';
    document.body.appendChild(el);
    wipe = createCurtain(el);
    wipe.state.part = 1; // open (transparent)
    wipe.pause();
    return wipe;
  }
  let busy = false;
  function jump(target) {
    const heading = target.querySelector('h1, h2') || target;
    const land = () => {
      if (lenis) lenis.scrollTo(target, { immediate: true, force: true });
      else target.scrollIntoView();
      if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    };
    if (reduced || html.classList.contains('intro')) return land();
    if (busy) return;
    busy = true;
    const w = getWipe();
    const S = w.state;
    w.resume();
    S.part = 1;
    gsap.timeline({
      onComplete: () => {
        w.pause();
        busy = false;
      },
    })
      .to(S, { part: 0, duration: 0.55, ease: 'power2.in' })
      .add(() => {
        land();
        ScrollTrigger.refresh();
      })
      .to(S, { part: 1, duration: 0.8, ease: 'power2.out' }, '+=0.12');
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const id = a.getAttribute('href').slice(1);
    const target = id ? document.getElementById(id) : null;
    if (!target) return;
    e.preventDefault();
    if (history.replaceState) history.replaceState(null, '', '#' + id);
    closeMenu();
    jump(target);
  });

  // ---- mobile menu ----
  const header = document.getElementById('site-header');
  const toggle = header?.querySelector('.menu-toggle');
  function closeMenu() {
    if (!header?.classList.contains('menu-open')) return;
    header.classList.remove('menu-open');
    toggle?.setAttribute('aria-expanded', 'false');
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && header?.classList.contains('menu-open')) {
      closeMenu();
      toggle?.focus();
    }
  });

  return { lenis, jump };
}
