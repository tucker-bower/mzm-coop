#!/usr/bin/env bash
# Checks the tools and built pieces the project needs, and says how to get each missing
# one. Changes nothing. scripts/bootstrap.sh sets it all up.
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/.env/src"
bad=0
ok()   { printf '  ok    %s\n' "$1"; }
miss() { printf '  MISS  %s: %s\n' "$1" "$2"; bad=1; }
have() { command -v "$1" >/dev/null 2>&1; }

echo "tools"
if have node; then
  v=$(node -p 'process.versions.node.split(".")[0]')
  [ "$v" -ge 22 ] && ok "node $(node -v)" || miss "node $(node -v)" "need 22 or newer (runs TypeScript directly)"
else miss node "install Node.js 22+"; fi
for t in git make python3 arm-none-eabi-gcc; do
  have "$t" && ok "$t" || miss "$t" "install it (Debian/Ubuntu: apt install git make python3 gcc-arm-none-eabi)"
done
[ -x "$HOME/emsdk/upstream/emscripten/emcc" ] && ok "emsdk" || miss emsdk "only to rebuild the core: git clone https://github.com/emscripten-core/emsdk ~/emsdk && ~/emsdk/emsdk install 7.0.3 && ~/emsdk/emsdk activate 7.0.3 (core/build.sh pins it)"
[ -d "$ROOT/node_modules/esbuild" ] && ok "npm packages" || miss "npm packages" "npm install"

echo "inputs"
if [ -f "$ROOT/roms/mzm_us.gba" ]; then
  sum=$(sha1sum "$ROOT/roms/mzm_us.gba" | cut -d' ' -f1)
  want=$(cut -d' ' -f1 "$SRC/mzm/mzm_us.sha1" 2>/dev/null)
  if [ -z "$want" ] || [ "$sum" = "$want" ]; then ok "roms/mzm_us.gba"; else miss "roms/mzm_us.gba" "not the USA ROM (sha1 $sum)"; fi
else miss "roms/mzm_us.gba" "put your Metroid Zero Mission (USA) ROM there"; fi

echo "built"
[ -f "$SRC/mzm/mzm_us.elf" ] && ok "decompilation (.env/src/mzm)" || miss decompilation "scripts/bootstrap.sh"
[ -f "$ROOT/web/public/core/mzcore.wasm" ] && ok "core (web/public/core)" || miss core "core/build.sh"
[ -f "$ROOT/web/public/coop.patch.json" ] && ok "module patch (web/public/coop.patch.json)" || miss "module patch" "module/build.sh"
[ -f "$ROOT/web/src/generated/game.ts" ] && ok "generated symbols" || miss "generated symbols" "module/build.sh"

[ $bad = 0 ] && echo "All set: npm test" || echo "Some pieces are missing (above)."
exit $bad
