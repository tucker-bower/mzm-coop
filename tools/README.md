# tools

Build-time scripts, run by `module/build.sh` or npm.

| File | Holds |
|---|---|
| `gen_game.ts` | Writes `web/src/generated/game.ts`: game addresses and sizes from the decompilation's ELF, offsets and constants from `module/exports.c` (D24) |
| `make_patch.ts` | Turns the built module into `web/public/coop.patch.json`, finding hook sites from the game's symbols; checks no game bytes slipped in |
| `build_web.ts` | Bundles the page into `dist/`; `--serve` for development |
| `browser_smoke.ts` | Drives the built page in headless Chromium and saves screenshots (`npm run smoke`, `-- --online` for two tabs joined by link, `-- --site <url>` for a published site). It also loads a `.sav` through Your saves and downloads it back (D41) |
| `module_source.ts` | The hash of the module's sources that the patch records, so a stale committed patch fails `test:pure` |
