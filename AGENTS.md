# Repository guide

Red Light, Green Light (红绿灯) is an unofficial Phantom Blade Zero player handbook. The current web site is an interactive quest map. Keep source references separate from the in-game-facing interface.

- Build: `python3 -I tools/build.py`. No dependencies or network access are needed. The deployable static site is `dist/`.
- Preview: `python3 -m http.server 4173 --bind 127.0.0.1 --directory dist`.
- Check JavaScript: `node --check app.js` and `node --check quests.js`.
- Browser test: install Python Playwright and Google Chrome, then run `python -I tools/verify.py <screenshot-directory> http://127.0.0.1:4173/` after building and starting the preview. Omit the URL to test the local build file instead.
- For user-facing changes, inspect the map, a quest card, and a location jump on desktop and mobile. Keep uncertain landmarks unpinned and record sources in `REFERENCES.md`.
- There is no package version or public release pipeline yet. Deploy only `dist/` to a static host when the owner approves a release.
- Keep generated output, captures, downloaded evidence, credentials, and machine-specific files out of Git.
