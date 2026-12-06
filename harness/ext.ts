// Reading the extension bank (D49, patches/mgba.patch, module/ext.h) in tests.
import type { Game } from "../web/src/core.ts";
import { Region } from "../web/src/core.ts";

export const EXT_BASE = 0x01000000;
export const EXT_CONTROL = 0x8;
export const EXT_OBJECTS = 0xa;
export const EXT_PALETTE = 0x1000;
export const EXT_OAM = 0x2000;
export const EXT_MATRIX = 0x2800;
export const EXT_VRAM = 0x10000;
export const EXT_RAM = 0x40000;

/** The objects the bank draws this frame: [attr0, attr1, attr2, attr3]. */
export function bankObjects(g: Game): number[][] {
  const m = g.region(Region.EXT);
  const u16 = (o: number) => m[o] | (m[o + 1] << 8);
  const n = u16(EXT_OBJECTS);
  return Array.from({ length: n }, (_, i) => [0, 2, 4, 6].map((k) => u16(EXT_OAM + i * 8 + k)));
}
