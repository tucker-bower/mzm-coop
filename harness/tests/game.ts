// Tests on the real game: need roms/mzm_us.gba (git-ignored). Skipped without it.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Skip, type Test } from "../test.ts";
import { ROOT, OUT, core, retailRom, coopRom, coopPatch, hashRam, hold, Key, screenshot, toFileSelect, toInGame } from "../lib.ts";
import { applyPatch, fromBase64, PatchError } from "../../web/src/patch.ts";
import { readLayout, Mailbox } from "../../web/src/link/mailbox.ts";
import { CoopHost } from "../../web/src/link/host.ts";
import { localPair, pump } from "../../web/src/link/protocol.ts";
import { defaults } from "../../web/src/settings.ts";
import { Font } from "../../web/src/art.ts";

const haveRom = existsSync(join(ROOT, "roms", "mzm_us.gba"));
const need = () => {
  if (!haveRom) throw new Skip("no roms/mzm_us.gba");
};

export const tests: Test[] = [
  {
    name: "the patch carries none of the game's own bytes",
    run() {
      need();
      const rom = retailRom();
      const mod = fromBase64(coopPatch().module);
      const seen = new Set<string>();
      for (let i = 0; i + 16 <= rom.length; i += 16) seen.add(Buffer.from(rom.subarray(i, i + 16)).toString("hex"));
      for (let i = 0; i + 16 <= mod.length; i++) {
        const run = mod.subarray(i, i + 16);
        if (run.every((b) => b === 0 || b === 0xff)) continue;
        assert.equal(seen.has(Buffer.from(run).toString("hex")), false, `module offset ${i}`);
      }
    },
  },
  {
    name: "patching: header found, hooks chain to what was there",
    run() {
      need();
      const rom = coopRom();
      const layout = readLayout(rom);
      assert.ok(layout, "header");
      for (const h of coopPatch().hooks) {
        const dv = new DataView(rom.buffer);
        assert.equal(dv.getUint32(h.at - 0x08000000, true), h.value, h.name);
        assert.equal(dv.getUint32(h.chain - 0x08000000, true), h.retail, `${h.name} chain`);
      }
    },
  },
  {
    name: "patching a randomizer-style ROM chains to its pointers, not retail's",
    run() {
      need();
      const rom = retailRom().slice();
      const patch = coopPatch();
      // A randomizer that moved the in-game frame handler: point it somewhere else in ROM.
      const h = patch.hooks[0];
      const moved = 0x08001235;
      new DataView(rom.buffer).setUint32(h.at - 0x08000000, moved, true);
      const out = applyPatch(rom, patch);
      assert.equal(new DataView(out.buffer).getUint32(h.chain - 0x08000000, true), moved);
      // A ROM already patched (or too big) is refused, not double-patched.
      assert.throws(() => applyPatch(out, patch), PatchError);
    },
  },
  {
    name: "deterministic: two runs of the same input match",
    async run() {
      need();
      const c = await core();
      const a = c.newGame(coopRom()), b = c.newGame(coopRom());
      for (const g of [a, b]) {
        toFileSelect(g);
        hold(g, Key.Right, 60);
      }
      assert.equal(hashRam(a), hashRam(b));
      a.destroy();
      b.destroy();
    },
  },
  {
    name: "module runs in game and its mailbox survives",
    async run() {
      need();
      const g = (await core()).newGame(coopRom());
      const mb = Mailbox.of(g);
      toInGame(g);
      assert.ok(mb.ready, "mailbox ready");
      const f0 = mb.frame;
      hold(g, 0, 600);
      assert.ok(mb.ready, "mailbox intact after ten seconds");
      assert.equal(mb.frame - f0, 600, "module frame counter");
      assert.equal(g.read16(0x03000c70), 4, "still in game");
      g.destroy();
    },
  },
  {
    name: "two games see each other",
    async run() {
      need();
      const c = await core();
      const boot = c.newGame(coopRom());
      toInGame(boot);
      const state = boot.saveState();
      boot.destroy();
      const [la, lb] = localPair();
      const a = new CoopHost(c.newGame(coopRom()), defaults());
      const b = new CoopHost(c.newGame(coopRom()), defaults());
      a.attach(la);
      b.attach(lb);
      a.game.loadState(state);
      b.game.loadState(state);
      // Samus ignores the pad for a moment at the start; then B walks left (right is a wall).
      for (let i = 0; i < 120; i++) {
        a.step(0);
        b.step(i >= 40 && i < 80 ? Key.Left : 0);
        pump(la);
        pump(lb);
      }
      assert.ok(a.partnerPresence, "A has B's presence");
      assert.ok(a.self().valid && b.self().valid, "both in game");
      assert.notEqual(a.partnerPresence.x, a.self().x, "B moved away from A");
      assert.ok(a.mailbox.partnerOamCount > 0, "A draws B");
      assert.ok(b.mailbox.partnerOamCount > 0, "B draws A");
      screenshot(a.game, join(OUT, "test-two-a.png"));
      // Turning "See your partner" off hides them.
      a.rules = { ...a.rules, showPartner: 0 };
      for (let i = 0; i < 3; i++) {
        a.step(0);
        b.step(0);
        pump(la);
        pump(lb);
      }
      assert.equal(a.mailbox.partnerOamCount, 0, "hidden when off");
      // Silence for two seconds and the partner goes.
      a.rules = { ...a.rules, showPartner: 1 };
      for (let i = 0; i < 130; i++) a.step(0);
      assert.equal(a.partnerPresence, null);
      a.game.destroy();
      b.game.destroy();
    },
  },
  {
    name: "font: every character the UI uses has a real glyph",
    run() {
      need();
      const f = new Font(retailRom());
      const qm = f.glyph("?");
      const text = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,:;!'-/()%+◀▶▲▼";
      for (const ch of text) {
        if (ch === "?") continue;
        const g = f.glyph(ch);
        assert.ok(g.width > 0 && g.width <= 16, ch);
        if (ch !== " ") assert.notDeepEqual(g.pixels, qm.pixels, `${ch} falls back to ?`);
      }
    },
  },
];
