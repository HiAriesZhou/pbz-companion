# Repository guide

Red Light, Green Light (红绿灯) is an unofficial Phantom Blade Zero player handbook. The site is a modular, high-performance static web application: one shared SVG map, multiple gameplay views (Quest / Speedrun / All-Collectibles), and an on-demand Codex (Characters / Weapons / Items) sharing stable entity and landmark IDs. Keep source references separate from the in-game-facing interface.

- Build: `python3 -I tools/build.py`. No dependencies or network access are needed. The deployable modular static site is `dist/` (`index.html`, `styles/`, `data/`, `js/`, `assets/`), with content-hashed query strings on CSS/JS/data URLs.
- Preview: `python3 -I tools/serve.py` (HTTP/1.1 keep-alive, queue size 64, `Cache-Control: no-store`, bound to `127.0.0.1:4173`).
- Check JavaScript: `node --check app.js`, `node --check quests.js`, `node --check js/codex.js`, `node --check js/modes.js`.
- Browser test: install Python Playwright and Google Chrome, then run `python -I tools/verify.py <screenshot-directory> http://127.0.0.1:4173/` after building and starting the preview. Omit the URL to test the local build file instead.
- For user-facing changes, inspect the map, a quest card, gameplay mode switches (speedrun/collectibles), codex jump/return, and a location jump on desktop and mobile. Keep uncertain landmarks unpinned and record sources in `REFERENCES.md`.
- Maintain gameplay data in `data/*.json`; build validates identifiers, references and collectible regions before writing output. Keep saved progress IDs stable.
- Keep map initial load free of codex full-artwork requests; switching modes in the same region and returning from the codex must preserve the exact camera and route step.
- There is no package version or public release pipeline yet. Deploy only `dist/` to a static host when the owner approves a release.
- Keep generated output, captures, downloaded evidence, credentials, and machine-specific files out of Git.
