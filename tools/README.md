# tools

- `make_patch.ts`: turns the built module into `coop.patch.json` (run by `module/build.sh`). Checks no game bytes slipped in.
- `build_web.ts`: bundles the page into `dist/`; `--serve` for development.
- `browser_smoke.ts`: drives the built page in headless Chromium and saves screenshots (`npm run smoke`, `-- --online` for two tabs).
