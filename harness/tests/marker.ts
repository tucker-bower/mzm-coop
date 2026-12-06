// The partner as a marker (D48): in a room whose enemies leave no sprite graphics slot free,
// a helmet over the partner's head, drawn from tiles of Samus's own sheet that no pose uses.
import assert from "node:assert/strict";
import { join } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { Skip } from "../test.ts";
import type { Test } from "../test.ts";
import { needRom, linkedPair, gameAt, warp, screenshot, OUT, ROOT, G, Key, Region } from "../lib.ts";
import { spritesetSlots } from "../../web/src/link/partner_gfx.ts";

const NONE = 0xff;
/** Brinstar's room 10: its spriteset fills all eight slots. */
const FULL = { area: 0, room: 10 };
const MARKER_TILES = [14, 15, 46, 47];

export const tests: Test[] = [
  {
    name: "no slot free: the partner is a marker over their head, and the game's own graphics are left alone",
    async run() {
      needRom();
      const { a, b, step, done } = await linkedPair();
      const control = await gameAt();
      warp(a.game, FULL.area, FULL.room, 0xff, () => step());
      warp(b.game, FULL.area, FULL.room, 0xff, () => step());
      warp(control, FULL.area, FULL.room);
      assert.equal(spritesetSlots(a.game), 0xff, "every slot is the room's");
      const st = a.game.saveState();
      b.game.loadState(st);
      control.loadState(st);
      for (let i = 0; i < 60; i++) {
        step(0, i < 30 ? Key.Left : 0);
        control.runFrame(0);
      }
      assert.equal(a.partnerGfx.slotA, NONE, "no slot for the partner");
      assert.equal(a.mailbox.partnerOamCount, 1, "one object: the marker");
      // Where: over B's head, on A's screen.
      const at = 0x07000000 + a.game.read8(G.gNextOamSlot) * 8;
      const oam = [0, 2, 4].map((o) => a.game.read16(at + o));
      const camX = a.game.read16(G.gBg1XPosition) >> 2, camY = a.game.read16(G.gBg1YPosition) >> 2;
      const bx = (b.game.read16(G.gSamusData + G.SD_X) >> 2) - camX, by = (b.game.read16(G.gSamusData + G.SD_Y) >> 2) - camY;
      assert.equal(oam[2] & 0x3ff, MARKER_TILES[0], "its tiles");
      assert.equal(oam[2] >> 12, 0, "Samus's palette");
      assert.ok(Math.abs((oam[1] & 0x1ff) + 8 - bx) <= 2, `over B (x ${(oam[1] & 0x1ff) + 8}, B at ${bx})`);
      const my = (oam[0] & 0xff) + 8;
      assert.ok(my < by - 32 && my > by - 64, `above B's head (y ${my}, B's feet at ${by})`);
      // Its graphics are in, and nothing else of the game's changed: Samus's own sheet but
      // the marker's tiles, and every enemy slot.
      const vram = (g: typeof control) => g.region(Region.VRAM);
      const tile = (g: typeof control, t: number) => vram(g).subarray(0x10000 + t * 32, 0x10000 + t * 32 + 32);
      assert.ok(tile(a.game, MARKER_TILES[0]).some((v) => v), "the marker's graphics");
      for (let t = 0; t < 128; t++) {
        if (MARKER_TILES.includes(t)) continue;
        assert.deepEqual(tile(a.game, t), tile(control, t), `Samus's tile ${t}`);
      }
      assert.deepEqual(vram(a.game).subarray(0x14000, 0x18000), vram(control).subarray(0x14000, 0x18000), "the enemies' slots");
      screenshot(a.game, join(OUT, "test-marker.png"));
      done();
    },
  },
  {
    name: "the marker's tiles are past the largest of Samus's graphics, in every pose",
    async run() {
      // Her sheet's row 0: shoulders from tile 0, legs from 20; row 1: torso from 0, lower
      // body from 20. Every pose's graphics (the decomp's list, with their tile counts) stop
      // short of the marker's tiles 14-15 in both rows.
      const src = join(ROOT, ".env", "src", "mzm", "src", "data", "samus", "samus_graphics.c");
      if (!existsSync(src)) throw new Skip("no decomp source");
      const max = { Top: [0, 0], Bottom: [0, 0] };
      let n = 0;
      for (const m of readFileSync(src, "utf8").matchAll(/sSamusGfx_(Top|Bottom)\w*\[SAMUS_GFX_SIZE\((\d+), (\d+)\)\]/g)) {
        const k = m[1] as "Top" | "Bottom";
        max[k] = [Math.max(max[k][0], +m[2]), Math.max(max[k][1], +m[3])];
        n++;
      }
      assert.ok(n > 500, `read the poses (${n})`);
      const [shoulders, torso] = max.Top, [legs, lower] = max.Bottom;
      assert.ok(shoulders <= MARKER_TILES[0] && torso <= MARKER_TILES[0], `top ${max.Top}: short of tile 14`);
      assert.ok(20 + legs <= 32 && 20 + lower <= 32, `bottom ${max.Bottom}: within the row`);
    },
  },
];
