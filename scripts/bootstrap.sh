#!/usr/bin/env bash
# Sets up everything the build needs, from nothing but your ROM. Safe to run again: each
# step is skipped when its output exists. Everything goes under .env/ (git-ignored).
#   1. npm packages
#   2. the metroidret/mzm decompilation, pinned, built from your ROM (for headers and symbols)
#   3. the mGBA WebAssembly core (core/build.sh, needs emsdk in ~/emsdk)
#   4. the co-op module and patch (module/build.sh)
# Needs: git, make, gcc, python3, arm-none-eabi-gcc, node 22+, and roms/mzm_us.gba.
# scripts/doctor.sh says what's missing.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/.env/src"
MZM_COMMIT=6fa80452f53bfd87f303aff8ec69cfaceb1abb6f     # metroidret/mzm, pinned
AGBCC_COMMIT=59b966ed1b8f371856dcf99f1546c2fe89c678ca   # jiangzhengwenjz/agbcc, pinned
ROM="$ROOT/roms/mzm_us.gba"

step() { printf '\n== %s\n' "$*"; }

[ -f "$ROM" ] || { echo "Put your Metroid Zero Mission (USA) ROM at roms/mzm_us.gba first." >&2; exit 1; }
mkdir -p "$SRC"

step "npm packages"
(cd "$ROOT" && npm install --no-audit --no-fund)

step "agbcc (the game's compiler)"
if [ ! -x "$SRC/agbcc/agbcc" ]; then
  [ -d "$SRC/agbcc" ] || git clone -q https://github.com/jiangzhengwenjz/agbcc "$SRC/agbcc"
  git -C "$SRC/agbcc" checkout -q "$AGBCC_COMMIT"
  (cd "$SRC/agbcc" && ./build.sh)
fi

step "decompilation (metroidret/mzm @ ${MZM_COMMIT:0:8})"
if [ ! -f "$SRC/mzm/mzm_us.elf" ]; then
  [ -d "$SRC/mzm" ] || git clone -q https://github.com/metroidret/mzm "$SRC/mzm"
  git -C "$SRC/mzm" checkout -q "$MZM_COMMIT"
  [ -x "$SRC/mzm/tools/agbcc/bin/agbcc" ] || (cd "$SRC/agbcc" && ./install.sh "$SRC/mzm")
  cp "$ROM" "$SRC/mzm/mzm_us_baserom.gba"
  (cd "$SRC/mzm" && make extract && make -j"$(nproc)")
fi
# The rebuilt ROM must match yours byte for byte, or the symbols don't describe it.
cmp -s "$SRC/mzm/mzm_us.gba" "$ROM" || { echo "The decompilation's build differs from roms/mzm_us.gba: is it the USA ROM?" >&2; exit 1; }

step "mGBA core (WebAssembly)"
[ -f "$ROOT/web/public/core/mzcore.wasm" ] || bash "$ROOT/core/build.sh"

step "co-op module and patch"
bash "$ROOT/module/build.sh"

step "done"
bash "$ROOT/scripts/doctor.sh"
