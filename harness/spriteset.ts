// Which of the game's eight sprite graphics slots a room's spriteset loads: tests use it to
// find crowded rooms (all eight taken), where the partner was once hard to draw (D23, D49).
import type { Game } from "../web/src/core.ts";
import * as G from "../web/src/generated/game.ts";

const SPRITESET_TYPES = 15;
const FIRST_GFX_ID = 0x10; // sSpritesGraphicsPointers starts at this sprite id (PSPRITE_OFFSET_FOR_GRAPHICS)

/** Which of the eight slots the room's spriteset loads, as a bit mask. */
export function spritesetSlots(game: Game): number {
  let used = 0;
  for (let i = 0; i < SPRITESET_TYPES; i++) {
    const id = game.read8(G.gSpritesetSpritesId + i);
    const slot = game.read8(G.gSpritesetGfxSlots + i);
    if (id === 0) break;
    if (slot >= 8) continue;
    let rows = 1;
    const ptr = id >= FIRST_GFX_ID ? game.read32(G.sSpritesGraphicsPointers + (id - FIRST_GFX_ID) * 4) : 0;
    if (ptr >= 0x08000000 && ptr < 0x09000000) {
      // An LZ77 header: 0x10, then the decompressed size.
      const size = game.read8(ptr + 1) | (game.read8(ptr + 2) << 8) | (game.read8(ptr + 3) << 16);
      rows = Math.max(1, Math.ceil(size / 2048));
    }
    for (let r = 0; r < rows && slot + r < 8; r++) used |= 1 << (slot + r);
  }
  return used;
}
