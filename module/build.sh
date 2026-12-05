#!/usr/bin/env bash
# Builds the co-op module against the decompilation and writes the co-op patch:
#   .env/out/module/coop.elf     the module
#   web/public/coop.patch.json   our bytes only, applied in the browser to the player's ROM
#   .env/out/mzm_coop.gba        the patched ROM, for the harness (never committed)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MZM="$ROOT/.env/src/mzm"
OUT="$ROOT/.env/out/module"
mkdir -p "$OUT"
[ -f "$MZM/mzm_us.elf" ] || { echo "Build the decompilation first: scripts/bootstrap.sh decomp" >&2; exit 1; }

# Every global symbol of the game, as a linker script (thumb functions keep their odd address).
arm-none-eabi-readelf -sW "$MZM/mzm_us.elf" | awk '$5=="GLOBAL" && $7!="UND" && $8 ~ /^[A-Za-z_][A-Za-z0-9_]*$/ { printf "%s = 0x%s;\n", $8, $2 }' > "$OUT/syms.ld"

CFLAGS="-mthumb -mcpu=arm7tdmi -mthumb-interwork -mlong-calls -Os -ffreestanding -fno-builtin -nostdlib \
  -fno-strict-aliasing -fno-common -Wall -Wno-unused-function -I$MZM/include -I$ROOT/module"
arm-none-eabi-gcc $CFLAGS -c "$ROOT/module/coop.c" -o "$OUT/coop.o"
arm-none-eabi-gcc $CFLAGS -c "$ROOT/module/hooks.s" -o "$OUT/hooks.o"
arm-none-eabi-gcc $CFLAGS -T "$ROOT/module/module.ld" -L"$OUT" -Wl,--no-warn-rwx-segments \
  "$OUT/coop.o" "$OUT/hooks.o" -lgcc -o "$OUT/coop.elf"
arm-none-eabi-objcopy -O binary -j .text "$OUT/coop.elf" "$OUT/coop.bin"
arm-none-eabi-nm "$OUT/coop.elf" | grep -E " (Coop[A-Za-z]*|gCoop[A-Za-z]*)$" > "$OUT/coop.syms"
arm-none-eabi-size "$OUT/coop.elf"
node "$ROOT/tools/make_patch.ts"
