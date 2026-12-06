#!/usr/bin/env bash
# Builds the mGBA core and our adapter to WebAssembly: web/public/core/mzcore.{js,wasm}.
# The same files run in the page and in the Node harness.
# Usage: core/build.sh [--clean]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MGBA_COMMIT=134f58970928c8459f628e931f8ce00e70c4912f   # pinned (D5)
EMSDK_VERSION=7.0.3   # pinned: .github/workflows/pages.yml installs the same
SRC="$ROOT/.env/src/mgba"
BUILD="$SRC/build-wasm"
OUT="$ROOT/web/public/core"

# A local emsdk in ~/emsdk (scripts/bootstrap.sh); in CI, emcc is already on PATH.
if [ -d "$HOME/emsdk" ] && ! command -v emcc >/dev/null; then
  export PATH="$HOME/emsdk/upstream/emscripten:$HOME/emsdk:$PATH"
  export EM_CONFIG="${EM_CONFIG:-$HOME/emsdk/.emscripten}"
fi

emcc --version | head -1 | grep -q " $EMSDK_VERSION " || echo "warning: emsdk isn't $EMSDK_VERSION; the core may differ from the tested one" >&2

if [ "${1:-}" = "--clean" ]; then rm -rf "$BUILD"; fi
if [ ! -d "$SRC" ]; then
  mkdir -p "$ROOT/.env/src"
  git clone -q https://github.com/mgba-emu/mgba "$SRC"
fi
# Our changes to mGBA live in patches/mgba.patch (AGENTS.md: minimize upstream diffs). When
# it changes, the tree goes back to the pinned commit and takes the new one.
PATCH="$ROOT/patches/mgba.patch"
STAMP="$SRC/.coop-patch"
WANT="$MGBA_COMMIT $(sha1sum < "$PATCH" | cut -c1-40)"
if [ "$(cat "$STAMP" 2>/dev/null)" != "$WANT" ]; then
  git -C "$SRC" reset -q --hard "$MGBA_COMMIT"
  git -C "$SRC" clean -fdq -- include src
  git -C "$SRC" apply "$PATCH"
  echo "$WANT" > "$STAMP"
fi

# A build made by another emsdk (CI restores this folder from a cache, and the emsdk lives
# in a fresh temp folder each run) names a toolchain that's gone: start that one over.
TOOLCHAIN_WAS="$(sed -n 's/^CMAKE_TOOLCHAIN_FILE:[A-Z]*=//p' "$BUILD/CMakeCache.txt" 2>/dev/null || true)"
if [ -n "$TOOLCHAIN_WAS" ] && [ ! -f "$TOOLCHAIN_WAS" ]; then rm -rf "$BUILD"; fi

if [ -f "$BUILD/libmgba.a" ]; then
  (cd "$BUILD" && emmake make -j"$(nproc)" mgba > make.log) # only what the patch changed
else
  mkdir -p "$BUILD"
  (cd "$BUILD" && emcmake cmake .. -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_C_FLAGS="-D_GNU_SOURCE -include limits.h -O3" \
    -DBUILD_STATIC=ON -DBUILD_SHARED=OFF -DBUILD_QT=OFF -DBUILD_SDL=OFF -DBUILD_GL=OFF \
    -DBUILD_GLES2=OFF -DBUILD_GLES3=OFF -DBUILD_LIBRETRO=OFF -DBUILD_HEADLESS=OFF -DM_CORE_GB=OFF \
    -DUSE_FFMPEG=OFF -DUSE_ZLIB=OFF -DUSE_PNG=OFF -DUSE_LIBZIP=OFF -DUSE_MINIZIP=OFF -DUSE_SQLITE3=OFF \
    -DUSE_ELF=OFF -DUSE_LZMA=OFF -DUSE_EPOXY=OFF -DUSE_DISCORD_RPC=OFF -DUSE_JSON_C=OFF -DUSE_LUA=OFF \
    -DENABLE_SCRIPTING=OFF -DENABLE_DEBUGGERS=OFF -DENABLE_GDB_STUB=OFF -DUSE_EDITLINE=OFF \
    -DUSE_FREETYPE=OFF -DDISABLE_THREADING=ON > cmake.log)
  (cd "$BUILD" && emmake make -j"$(nproc)" mgba > make.log)
fi

mkdir -p "$OUT"
# The defines must match the library's, or struct layouts differ.
DEFS=$(grep -o '\-D[A-Z_0-9]*\(=[^ ]*\)\?' "$BUILD/CMakeFiles/mgba.dir/flags.make" | sort -u | tr '\n' ' ')
emcc -O3 -D_GNU_SOURCE -include limits.h $DEFS \
  -I"$SRC/include" -I"$BUILD/include" -I"$SRC/src" \
  "$ROOT/core/coop_core.c" "$BUILD/libmgba.a" \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createCore -sENVIRONMENT=web,worker,node \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=64MB -sFILESYSTEM=0 \
  -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAPU32,HEAP16,HEAPU16 \
  -sEXPORTED_FUNCTIONS=_malloc,_free \
  -o "$OUT/mzcore.js"
ls -la "$OUT"
