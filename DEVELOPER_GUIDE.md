# Developer guide

## Setup

You need Node 22+, and for the core and module, Emscripten and `arm-none-eabi-gcc`. Your Metroid Zero Mission (USA) ROM goes at `roms/mzm_us.gba` (git-ignored, never committed).

```bash
npm install
```

```bash
core/build.sh      # mGBA → web/public/core/mzcore.{js,wasm}; clones mGBA into .env/src/mgba
```

```bash
module/build.sh    # module → web/public/coop.patch.json; needs the decomp in .env/src/mzm for symbols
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
npm test
```

```bash
npm run smoke -- --online
```

The smoke run needs `npx playwright install chromium` once. Its screenshots go to `.env/out/web/`.

## Where things go

- `core/`: the emulator adapter. Every emulator call goes through `mzc_*`.
- `module/`: C that runs inside the game. Keep hooks to pointer swaps (DECISION_LOG D6) and add new hooks in `tools/make_patch.ts`, with the retail value as a guard.
- `web/src/`: the page. `link/` is everything about the partner; `ui/` the menus; `play/` the play screen.
- `harness/`: headless tests. A test file in `harness/tests/` exports `tests`. Throw `Skip` when the machine lacks the ROM.
- `docs/`: the technical summary, decisions, research, roadmap and protocol. Each fact has one home.

## Adding a setting

Add it to `ADVENTURE` or `PLAYER` in `web/src/settings.ts`, with a page, a label, help text and `live: false`. It shows in the menus at once, marked SOON. When the code behind it works, set `live: true`.
