# core

mGBA compiled to WebAssembly, and the thin C adapter (`coop_core.c`, the `mzc_*` API) that everything else goes through. `build.sh` clones mGBA at a pinned commit into `.env/src/mgba` and writes `web/public/core/mzcore.{js,wasm}` (git-ignored). See docs/DECISION_LOG.md D4.
