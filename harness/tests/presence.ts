// Seeing each other: the partner drawn in your game, in the right place, in their colour,
// and never over the game's own graphics.
import assert from "node:assert/strict";
import { join } from "node:path";
import type { Test } from "../test.ts";
import { needRom, linkedPair, gameAt, warp, retailRom, screenshot, OUT, G, Key, Region } from "../lib.ts";
import { recolor } from "../../web/src/link/mailbox.ts";
import { spritesetSlots } from "../../web/src/link/partner_gfx.ts";
import { SUIT_COLOURS } from "../../web/src/settings.ts";
import { Font } from "../../web/src/art.ts";

const PALRAM_OBJ = 0x200;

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
    name: "the partner never draws over enemy graphics or the freeze palettes",
    async run() {
      needRom();
      // Room 0:26's enemies fill slots 0-5; a control game without a partner shows what
      // the game's own VRAM and palettes should hold.
      const { a, b, step, done } = await linkedPair();
      const control = await gameAt();
      warp(a.game, 0, 26, 0xff, () => step());
      warp(b.game, 0, 26, 0xff, () => step());
      warp(control, 0, 26);
      // Bring all three to the same frame of the room: reload B and the control from A.
      const st = a.game.saveState();
      b.game.loadState(st);
      control.loadState(st);
      for (let i = 0; i < 90; i++) {
        step(i < 40 ? Key.Right : 0, i < 40 ? Key.Right : 0);
        control.runFrame(i < 40 ? Key.Right : 0);
      }
      assert.ok(a.mailbox.partnerOamCount > 0, "the partner is drawn");
      const used = spritesetSlots(a.game);
      assert.ok(!(used & (1 << a.partnerGfx.slotA)) && !(used & (1 << a.partnerGfx.slotB)), "slots the room leaves free");
      const vram = (g: typeof control) => g.region(Region.VRAM);
      for (let s = 0; s < 8; s++) {
        if (!(used & (1 << s))) continue;
        const at = 0x14000 + s * 0x800;
        assert.deepEqual(vram(a.game).subarray(at, at + 0x800), vram(control).subarray(at, at + 0x800), `enemy slot ${s}`);
      }
      const pal = (g: typeof control) => g.region(Region.PALETTE);
      for (let row = 2; row < 16; row++) {
        if (row === 8 + a.partnerGfx.slotA || row === 8 + a.partnerGfx.slotB) continue;
        const at = PALRAM_OBJ + row * 32;
        assert.deepEqual(pal(a.game).subarray(at, at + 32), pal(control).subarray(at, at + 32), `OBJ palette ${row}`);
      }
      control.destroy();
      done();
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
      const bp = b.game.region(Region.PALETTE), row = 8 + b.partnerGfx.slotA;
      const srcA = a.mailbox.readSelf().subarray(a.mailbox.layout.offPalette, a.mailbox.layout.offPalette + 32);
      for (let i = 1; i < 16; i++) assert.equal(u16(bp, PALRAM_OBJ + row * 32 + i * 2), recolor(u16(srcA, i * 2), code), `A on B's screen, colour ${i}`);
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
