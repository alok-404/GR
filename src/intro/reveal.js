// GREVIX M6: the reveal (brief §7), a GSAP timeline of about 3.8 s:
//   the clouds part from the centre outward and drift to the sides and up, while the camera
//   dollies forward through the mist · far mountains fade in first, then mid, then near · the
//   ensō behind the title draws itself · the navbar and logo fade in (80 ms stagger) · the
//   katana floats down into place, its ribbons trailing · the blossom branch sways in · petals
//   begin to fall · the first language rolls out the title · the scroll indicator comes last.
// Clicks and scrolling cannot skip it (the page is locked and the UI inert until it ends).
// Reduced motion: a 0.6 s crossfade. Repeat visit in the session: a 1 s mist fade.
import gsap from 'gsap';
import { INTRO } from '../config.js';

export function reveal({ world, curtain, kind, reduced }) {
  const html = document.documentElement;
  const I = world.intro;
  const S = curtain?.state ?? { part: 0, fade: 0 };
  const loader = document.querySelector('.curtain-loader');
  // the header's direct children are held at opacity 0 by the intro CSS: the nav container is
  // shown at once and its links stagger in individually
  const nav = document.querySelector('.main-nav');
  const headerItems = [
    document.querySelector('.logo'),
    document.querySelector('.header-divider'),
    ...document.querySelectorAll('.main-nav a'),
    document.querySelector('.join-btn'),
    document.querySelector('.menu-toggle'),
  ].filter(Boolean);
  // the nav indicator is placed by nav.js with its own transform: fade it only
  const indicator = document.querySelector('.nav-indicator');
  const late = [document.querySelector('.title-meta'), document.querySelector('.scroll-indicator')].filter(Boolean);

  function finish() {
    for (const k of Object.keys(I)) I[k] = 1;
    html.classList.remove('intro', 'intro-repeat');
    gsap.set([...headerItems, ...late, nav].filter(Boolean), { clearProps: 'opacity,transform' });
    if (indicator) gsap.set(indicator, { clearProps: 'opacity' });
    try {
      sessionStorage.setItem('grevix-intro', '1');
    } catch (e) {
      /* private mode: always the full intro */
    }
    curtain?.destroy();
  }

  if (kind === 'repeat' || reduced) {
    // everything in place at once; only the mist (or the whole curtain) fades
    for (const k of Object.keys(I)) I[k] = 1;
    const d = (kind === 'repeat' ? INTRO.repeatFadeMs : INTRO.reducedFadeMs) / 1000;
    const tl = gsap.timeline({ onComplete: finish });
    if (loader) tl.to(loader, { opacity: 0, duration: d * 0.5 }, 0);
    tl.to(S, { fade: 1, duration: d, ease: 'power1.inOut' }, 0);
    if (nav) tl.set(nav, { opacity: 1 }, 0);
    tl.fromTo([...headerItems, ...late], { opacity: 0 }, { opacity: 1, duration: d }, 0);
    return tl;
  }

  // the full reveal
  gsap.set(headerItems, { opacity: 0, y: -8 });
  if (nav) gsap.set(nav, { opacity: 1 });
  gsap.set(late, { opacity: 0 });
  if (indicator) gsap.set(indicator, { opacity: 0 });
  const tl = gsap.timeline({ onComplete: finish });
  tl.to(loader, { opacity: 0, scale: 0.96, duration: 0.45, ease: 'power2.in' }, 0)
    .to(S, { part: 1, duration: 2.3, ease: 'power2.inOut' }, 0.1)
    .to(I, { cam: 1, duration: 3.3, ease: 'power2.out' }, 0)
    .to(I, { mtn: 1, duration: 2.6, ease: 'power1.inOut' }, 0.25)
    .set(I, { enso: 1 }, 0.9)
    .to(headerItems, { opacity: 1, y: 0, duration: 0.6, ease: 'power2.out', stagger: INTRO.navStaggerMs / 1000 }, 1.0)
    .to(indicator, { opacity: 1, duration: 0.6 }, 1.0 + (headerItems.length * INTRO.navStaggerMs) / 2000)
    .to(I, { kat: 1, duration: 1.5, ease: 'power3.out' }, 1.15)
    .to(I, { blos: 1, duration: 1.7, ease: 'power2.out' }, 1.35)
    .to(I, { pet: 1, duration: 1.1, ease: 'power1.out' }, 1.8)
    .set(I, { title: 1 }, 2.35)
    .to(late, { opacity: 1, duration: 0.6, ease: 'power1.out' }, INTRO.revealMs / 1000 - 0.6);
  return tl;
}
