# GREVIX

A cinematic landing page: a real-time 3D ink-wash world (Vite, three.js, postprocessing). Everything on the page is generated in code: shaders, procedural geometry and textures, and SVG. Fonts are the only external assets.

## Run

```
npm install
npm run dev        # http://localhost:5173
npm run build && npm run preview   # http://localhost:4173 — judge performance here
```

URL flags: `?quality=low|medium|high` forces a quality tier, and `?noadapt` turns off dynamic quality (for QA screenshots).

Judge performance with the production build (`npm run build && npm run preview`), not the dev server. The dev server is unbundled and slower. Adaptive quality is on by default (add `?noadapt` to fix the tier). `?nointro` skips the loading curtain for testing.

## Section content

The About, Projects, Events and Community sections in `index.html` are written from the facts on grevix.online (about, projects, events and community pages, read 2026-12-30): the five GitHub projects with their status labels, Grevix Liquidity 2027, the AfterCode hackathon, and the Discord, GitHub, LinkedIn, Instagram, X and contact@grevix.online links. When a project's status or an event changes, update both sites. Project star counts are left out on purpose because they go stale.

## Project docs

- `docs/BRIEF.md`: the full specification.
- `docs/PLAN.md`: the reference analysis and the tech plan.
- `docs/PROGRESS.md`: milestone log with measurements and known gaps.
- `docs/HANDOFF.md`: the current status.

## Title languages: please have these checked

The title "GREVIX" cycles through the world's 15 most spoken languages (`LANGUAGES` in `src/config.js`). The non-Latin entries are transliterations of "Grevix". They come from the brief and were not written by a native speaker. **A native speaker should verify each of them before launch:**

| Language | Text |
|---|---|
| Mandarin Chinese | 格雷维克斯 |
| Hindi | ग्रेविक्स |
| Modern Standard Arabic | غريفيكس |
| Bengali | গ্রেভিক্স |
| Russian | ГРЕВИКС |
| Urdu | گریویکس |
| Japanese | グレヴィックス |
| Egyptian Arabic | جريفيكس |

If a text changes, re-subset the title fonts so they contain the new glyphs:

```
pip install fonttools brotli
python scripts/font-subset.py <folder with the source fonts>
```

The sources are the OFL fonts from [google/fonts](https://github.com/google/fonts) (`ofl/<family>/`): Ma Shan Zheng, Yatra One, Aref Ruqaa (Bold), Galada, Marck Script, Noto Nastaliq Urdu and Yuji Boku. The subsets in `src/title/fonts/` are under the SIL Open Font License; the licence texts sit next to them.
