# Repository guide

Red Light, Green Light (红绿灯) is an unofficial Phantom Blade Zero player handbook. The site is a modular, high-performance static web application: one shared SVG map, multiple gameplay views (Quest / Speedrun / All-Collectibles) that share stable quest and landmark IDs. Keep source references separate from the in-game-facing interface.

- Build: `python3 -I tools/build.py`. No dependencies or network access are needed. The deployable modular static site is `dist/` (`index.html`, `manifest.webmanifest`, `sw.js`, `LICENSE`, `_headers`, `styles/`, `data/`, `js/`, `assets/`), with content-hashed query strings on CSS/JS/data/asset/manifest URLs and an auto-generated offline precache Service Worker.
- Preview: `python3 -I tools/serve.py` (HTTP/1.1 keep-alive, queue size 64, `Cache-Control: no-store`, bound to `127.0.0.1:4173`).
- Check JavaScript: `node --check app.js`, `node --check worker.js`, `node --check worker-steam.js`, and `for f in js/*.js; do node --check "$f"; done` (plus `dist/data/quests.js` and `dist/sw.js` after build), and `node --test tools/test_steam_sync.mjs`.
- Browser test: install Python Playwright and Google Chrome, then run `python -I tools/verify.py <screenshot-directory> http://127.0.0.1:4173/` after building and starting the preview. Omit the URL to test the local build file instead.
- For user-facing changes, inspect the map, a quest card, gameplay mode switches (speedrun/collectibles), and a location jump on desktop and mobile. Keep uncertain landmarks unpinned and record sources in `REFERENCES.md`.
- Maintain gameplay data in `data/*.json`; build validates identifiers, references and collectible regions before writing output. Keep saved progress IDs stable.
- Switching modes in the same region must preserve the exact camera. Returning to speedrun must restore the current route step.
- 防剧透是全站浏览设置。新增地图标签、搜索结果、跳转或攻略入口时，默认不要渲染未到阶段或未经审查的剧情内容。直达链接只定位，不代替玩家确认揭开。
- Cloudflare Workers serves static assets from `dist/` via `wrangler.jsonc` and routes only `/api/*` (`run_worker_first`) through the stateless proxy `worker.js` for read-only Steam achievement sync (storing no user data; requires `STEAM_API_KEY` secret in Cloudflare or `.dev.vars` for local Wrangler dev, while local pure-static preview and offline mode degrade gracefully). The build copies `_headers` into `dist/`. See [deployment settings](README.md#部署) for the build command, secret setup, and dashboard-managed domain. Obtain the owner's approval immediately before any public deployment, including **Save and Deploy** for the first release and merges to `main` that trigger an automatic release.
- Keep generated output, captures, downloaded evidence, credentials (including `.dev.vars*`), and machine-specific files out of Git.
