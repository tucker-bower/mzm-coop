// Seeing each other: the partner drawn in your game, in the right place, in their colour,
// and never over the game's own graphics.
import assert from "node:assert/strict";
import { join } from "node:path";
import type { Test } from "../test.ts";
import { needRom, linkedPair, gameAt, warp, retailRom, screenshot, OUT, G, Key, Region } from "../lib.ts";
import { recolor } from "../../web/src/link/mailbox.ts";
import { spritesetSlots } from "../spriteset.ts";
import { bankObjects, EXT_PALETTE } from "../ext.ts";
import { SUIT_COLOURS } from "../../web/src/settings.ts";
import { Font } from "../../web/src/art.ts";

const PALRAM_OBJ = 0x200;
const countDiff = (x: Uint8Array, y: Uint8Array) => {
  let n = 0;
  for (let i = 0; i < x.length; i += 4) if (x[i] !== y[i] || x[i + 1] !== y[i + 1] || x[i + 2] !== y[i + 2]) n++;
  return n;
};

export const tests: Test[] = [
  {
    name: "two games see each other, and the partner goes when unheard",
    async run() {
      needRom();
      const { a, b, run, done } = await linkedPair();
      run(25, 0, Key.Left);
      run(10);
      assert.ok(a.partnerPresence && b.partnerPresence, "each has the other's presence");
      assert.notEqual(a.partnerPresence.x, a.self().x, "B moved away from A");
      assert.ok(a.mailbox.partnerOamCount > 0, "A draws B");
      assert.ok(b.mailbox.partnerOamCount > 0, "B draws A");
      screenshot(a.game, join(OUT, "test-two-a.png"));
      a.rules = { ...a.rules, showPartner: 0 };
      run(3);
      assert.equal(a.mailbox.partnerOamCount, 0, "hidden when off");
      a.rules = { ...a.rules, showPartner: 1 };
      for (let i = 0; i < 130; i++) a.step(0);
      assert.equal(a.partnerPresence, null, "gone after two silent seconds");
      done();
    },
  },
  {
    // The game's frame counter jumps back when a game is reset or reloaded; presence is
    // numbered by the host, so the partner keeps seeing you.
    name: "a partner whose game went back in time is still seen",
    async run() {
      needRom();
      const { a, b, run, done } = await linkedPair();
      const early = b.game.saveState();
      run(200, 0, Key.Left);
      b.game.loadState(early); // B's game is 200 frames younger now
      run(20, 0, Key.Right);
      run(10); // B stands still, so a frame's lag doesn't matter
      const seen = a.partnerPresence!;
      assert.equal(seen.x, b.self().x, "A sees where B is now");
      done();
    },
  },
  {
    name: "the partner is drawn whole in a room whose enemies fill every slot, and the game's own sprites are untouched",
    async run() {
      needRom();
      // Brinstar's room 10 loads all eight sprite graphics slots (D23 once drew nothing there,
      // D48 a marker). A control game without a partner shows what the game's own VRAM,
      // palettes and OAM should hold.
      for (const room of [10, 26]) {
        const { a, b, step, done } = await linkedPair();
        const control = await gameAt();
        warp(a.game, 0, room, 0xff, () => step());
        warp(b.game, 0, room, 0xff, () => step());
        warp(control, 0, room);
        if (room === 10) assert.equal(spritesetSlots(a.game), 0xff, "every slot is the room's");
        // Bring all three to the same frame of the room: reload B and the control from A.
        const st = a.game.saveState();
        b.game.loadState(st);
        control.loadState(st);
        for (let i = 0; i < 90; i++) {
          step(i < 40 ? Key.Right : 0, i < 20 ? Key.Right : 0);
          control.runFrame(i < 40 ? Key.Right : 0);
        }
        const objs = bankObjects(a.game);
        assert.ok(a.mailbox.partnerOamCount >= 3 && objs.length >= a.mailbox.partnerOamCount, `B drawn in A's bank (${a.mailbox.partnerOamCount} objects)`);
        assert.ok(objs.some((o) => (o[2] & 0x3ff) >= 64), "the arm cannon too (rows 2-3 of the sheet)");
        assert.deepEqual(a.game.region(Region.VRAM), control.region(Region.VRAM), `room ${room}: the game's VRAM`);
        assert.deepEqual(a.game.region(Region.PALETTE), control.region(Region.PALETTE), `room ${room}: the game's palettes`);
        assert.deepEqual(a.game.region(Region.OAM), control.region(Region.OAM), `room ${room}: the game's OAM`);
        const differ = countDiff(a.game.video(), control.video());
        assert.ok(differ > 150, `room ${room}: B is on A's screen (${differ} pixels differ from the control)`);
        screenshot(a.game, join(OUT, `test-partner-room-${room}.png`));
        control.destroy();
        done();
      }
    },
  },
  {
    name: "suit colours: the module's recolour is the host's, for you and your partner",
    async run() {
      needRom();
      const { a, b, run, done } = await linkedPair();
      a.suit = 1; // Fusion
      b.suit = 3; // Dread
      a.partner = { name: "B", suit: 3 };
      b.partner = { name: "A", suit: 1 };
      run(25, 0, Key.Left);
      run(5);
      const code = SUIT_COLOURS[1].code;
      const pal = a.game.region(Region.PALETTE);
      const u16 = (m: Uint8Array, o: number) => m[o] | (m[o + 1] << 8);
      const src = a.game.readBytes(G.gSamusPalette, 32);
      let changed = 0;
      for (let i = 0; i < 16; i++) {
        const want = recolor(u16(src, i * 2), code);
        assert.equal(u16(pal, PALRAM_OBJ + i * 2), want, `own colour ${i}`);
        if (want !== u16(src, i * 2)) changed++;
      }
      assert.ok(changed >= 4, "Fusion visibly changes the armour");
      // On B's screen, A is drawn in A's colour too.
      const bp = b.game.region(Region.EXT);
      const srcA = a.mailbox.readSelf().subarray(a.mailbox.layout.offPalette, a.mailbox.layout.offPalette + 32);
      for (let i = 1; i < 16; i++) assert.equal(u16(bp, EXT_PALETTE + i * 2), recolor(u16(srcA, i * 2), code), `A on B's screen, colour ${i}`);
      done();
    },
  },
  {
    name: "font: every character the UI uses has a real glyph",
    run() {
      needRom();
      const f = new Font(retailRom());
      const qm = f.glyph("?");
      for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,:;!'-/()%+◀▶▲▼") {
        const g = f.glyph(ch);
        assert.ok(g.width > 0 && g.width <= 16, ch);
        if (ch !== " ") assert.notDeepEqual(g.pixels, qm.pixels, `${ch} falls back to ?`);
      }
    },
  },
];
