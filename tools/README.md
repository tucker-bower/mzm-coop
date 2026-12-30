# tools

Build-time scripts, run by `module/build.sh` or npm.

| File | Holds |
|---|---|
| `gen_game.ts` | Writes `web/src/generated/game.ts`: game addresses and sizes from the decompilation's ELF, offsets and constants from `module/exports.c` (D24) |
| `make_patch.ts` | Turns the built module into `web/public/coop.patch.json`, finding hook sites from the game's symbols; checks no game bytes slipped in |
| `build_web.ts` | Bundles the page into `dist/`; `--serve` for development |
| `browser_smoke.ts` | Drives the built page in headless Chromium and saves screenshots (`npm run smoke`, `-- --online` for two tabs joined by link, `-- --site <url>` for a published site). It also loads a `.sav` through Your saves and downloads it back (D41) |
| `module_source.ts` | The hash of the module's sources that the patch records, so a stale committed patch fails `test:pure` |
| `open_report.ts` | Unpacks an F9 bug report (`.json.gz`) into `out/reports/<name>/`: about.json, the log, screenshots, saves and savestates for the harness (D61) |
| `report-relay/` | The Cloudflare Worker that emails bug reports to the project's inbox, and how to deploy it (D61) |
| `signal-relay/` | The Cloudflare Worker where online partners meet by room code (D76), and how to deploy it |
| `rando/export_logic.py` | Writes `web/src/rando/logic.json` from a checkout of the Archipelago Zero Mission world, reading its Python without running it (`python3 -I tools/rando/export_logic.py <ap-world-dir>`), with the options D66 fixes |
| `rando/export_locations.py` | Writes `web/src/rando/locations.json` from MZMR's `Location.cs`: the 100 places and their ROM offsets |
