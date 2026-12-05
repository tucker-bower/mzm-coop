#!/usr/bin/env bash
# Builds the co-op module and everything made from it:
#   .env/out/module/coop.elf     the module (module/Makefile)
#   web/src/generated/game.ts    game addresses, offsets and constants the host reads (committed)
#   web/public/coop.patch.json   our bytes only, applied in the browser to the player's ROM
#   .env/out/mzm_coop.gba        the patched ROM, for the harness (never committed)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
[ -f "$ROOT/.env/src/mzm/mzm_us.elf" ] || { echo "Build the decompilation first: scripts/bootstrap.sh decomp" >&2; exit 1; }
make -s -C "$ROOT/module"
node "$ROOT/tools/gen_game.ts"
node "$ROOT/tools/make_patch.ts"
