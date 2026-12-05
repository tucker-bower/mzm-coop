// Where the partner's graphics go in this room (docs/DECISION_LOG.md D23).
//
// The game loads each room's enemy graphics into eight 2 KB slots of sprite VRAM
// (0x06014000), with palettes 8 + slot. The partner needs two slots: one for Samus's
// rows 0-1 (her body), one for rows 2-3 (arm cannon, screw attack). We take two the
// room leaves free: what its spriteset loads (from the ROM's tables, sized so a big
// graphic counts for every slot it fills), plus anything seen in use since entering
// (bosses load more as they go). Slot 6 is taken last: the game puts item banners there.
// The module also checks gSpriteData itself before drawing, so a slot that becomes
// busy between frames is never drawn over.
import type { Game } from "../core.ts";
import type { Mailbox } from "./mailbox.ts";
import * as G from "../generated/game.ts";

const SPRITESET_TYPES = 15;
const FIRST_GFX_ID = 0x10; // sSpritesGraphicsPointers starts at this sprite id (PSPRITE_OFFSET_FOR_GRAPHICS)
const NONE = 0xff;
const PREFERENCE = [7, 5, 4, 3, 2, 1, 0, 6];

// OBJ sizes in 8 px tiles: [shape][size] -> [w, h].
const DIMS = [
  [[1, 1], [2, 2], [4, 4], [8, 8]],
  [[2, 1], [4, 1], [4, 2], [8, 4]],
  [[1, 2], [1, 4], [2, 4], [4, 8]],
];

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

/** Slots this frame's sprites draw from, by their tiles and palettes. */
export function slotsInUse(game: Game): number {
  let used = 0;
  for (let i = 0; i < 128; i++) {
    const a = G.gOamData + i * 8;
    const a0 = game.read16(a), a1 = game.read16(a + 2), a2 = game.read16(a + 4);
    if ((a0 & 0x300) === 0x200 || (a0 === 0xff && a1 === 0xff)) continue;
    const tile = a2 & 0x3ff, pal = a2 >> 12;
    if (pal >= 8) used |= 1 << (pal - 8);
    if (tile < 512) continue;
    const [, h] = DIMS[(a0 >> 14) % 3][a1 >> 14];
    for (let r = 0; r < h; r++) {
      const row = ((tile - 512) >> 5) + r;
      if (row < 16) used |= 1 << (row >> 1);
    }
  }
  for (let i = 0; i < G.SPRITE_SLOTS; i++) {
    const s = G.gSpriteData + i * G.SPRITE_SIZE;
    if (!(game.read16(s + G.SP_STATUS) & 1)) continue;
    const slot = game.read8(s + G.SP_GFX_SLOT);
    if (slot < 8) used |= 1 << slot;
  }
  return used;
}

export class PartnerGfx {
  private key = -1;
  private used = 0;
  slotA = NONE;
  slotB = NONE;

  step(game: Game, mailbox: Mailbox): void {
    const key = (game.read8(G.gCurrentArea) << 8) | game.read8(G.gCurrentRoom);
    if (key !== this.key) {
      this.key = key;
      this.used = 0;
      this.slotA = this.slotB = NONE;
    }
    this.used |= spritesetSlots(game) | slotsInUse(game);
    const busy = (s: number) => s !== NONE && (this.used & (1 << s)) !== 0;
    if (this.slotA === NONE || busy(this.slotA) || busy(this.slotB)) {
      const free = PREFERENCE.filter((s) => !(this.used & (1 << s)));
      this.slotA = free[0] ?? NONE;
      this.slotB = free[1] ?? NONE;
    }
    mailbox.setPartnerSlots(this.slotA, this.slotB);
  }
}
