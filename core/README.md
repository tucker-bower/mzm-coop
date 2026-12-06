# core

mGBA compiled to WebAssembly, and the thin C adapter (`coop_core.c`, the `mzc_*` API) that everything else goes through. `build.sh` clones mGBA at a pinned commit into `.env/src/mgba` and writes `web/public/core/mzcore.{js,wasm}` (git-ignored). Our changes to mGBA are `patches/mgba.patch` (the extension bank, D49, docs/design/extension-bank.md); `build.sh` resets the tree to the pinned commit and applies it whenever it changes. See docs/DECISION_LOG.md D4.
