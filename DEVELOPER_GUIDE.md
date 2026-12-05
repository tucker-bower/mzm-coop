# Developer guide

## Setup

You need Node 22+, `git`, `make`, `python3` and `arm-none-eabi-gcc`; Emscripten (in `~/emsdk`) only to rebuild the core. Your Metroid Zero Mission (USA) ROM goes at `roms/mzm_us.gba` (git-ignored, never committed). Then:

```bash
scripts/bootstrap.sh
```

That installs npm packages, builds agbcc and the metroidret/mzm decompilation (pinned) from your ROM into `.env/src/` (for the module's headers and symbols; it checks the rebuild matches your ROM), builds the core and the module, and ends with `scripts/doctor.sh`, which you can run any time to see what's missing. After that:

```bash
module/build.sh    # after changing module/: the patch, and web/src/generated/game.ts
```

```bash
npm run build      # the page → dist/
```

`npm run dev` serves `dist/` at http://localhost:8080 and rebuilds on change.

## Checking your work

```bash
npm run typecheck
```

```bash
npm run test:pure
```

```bash
npm test
```

```bash
npm run smoke -- --online
```

The smoke run needs `npx playwright install chromium` once. Its screenshots go to `.env/out/web/`.

## Publishing

Every push to `main` publishes the site to https://tucker-bower.github.io/mzm-coop/ (`.github/workflows/pages.yml`, D31). GitHub has no ROM, so it runs `test:pure`, builds the core and the page, and uses the committed patch. After changing `module/`, run `module/build.sh` and commit `web/public/coop.patch.json` and `web/src/generated/game.ts` with it; `test:pure` fails if you forget. To check the live site after a deploy:

```bash
npm run smoke -- --online --site https://tucker-bower.github.io/mzm-coop/
```

## Where things go

- `core/`: the emulator adapter. Every emulator call goes through `mzc_*`.
- `module/`: C that runs inside the game, a file per feature. Keep hooks to pointer swaps (DECISION_LOG D6) and add new hooks in `tools/make_patch.ts`, found from the game's symbols. A new way for the host to change the game is a new command in `coop.h`, not a new field (D25).
- `web/src/generated/game.ts`: game addresses and offsets for TypeScript. Generated: add names to `tools/gen_game.ts` or `module/exports.c`, never by hand.
- `web/src/`: the page. `link/` is everything about the partner; `ui/` the menus; `play/` the play screen.
- `harness/`: headless tests. A test file in `harness/tests/` exports `tests`. Throw `Skip` when the machine lacks the ROM.
- `docs/`: the technical summary, decisions, research, roadmap and protocol. Each fact has one home.

## Adding a setting

Add it to `ADVENTURE` or `PLAYER` in `web/src/settings.ts`, with a page, a label, help text and `live: false`. It shows in the menus at once, marked SOON. When the code behind it works, set `live: true`.
