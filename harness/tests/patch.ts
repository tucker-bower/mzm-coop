// The patch and the mailbox's layout: what the page applies to the player's ROM.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { retailRom, coopRom, coopPatch, needRom, gameAt, G } from "../lib.ts";
import { applyPatch, fromBase64, PatchError } from "../../web/src/patch.ts";
import { readLayout, Mailbox, FIELDS, COOP_VERSION, SNAPSHOT_SPRITES } from "../../web/src/link/mailbox.ts";

export const tests: Test[] = [
  {
    name: "the patch carries none of the game's own bytes",
    run() {
      needRom();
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
      needRom();
      const rom = coopRom();
      assert.ok(readLayout(rom), "header");
      const dv = new DataView(rom.buffer);
      for (const h of coopPatch().hooks) {
        assert.equal(dv.getUint32(h.at - 0x08000000, true), h.value, h.name);
        assert.equal(dv.getUint32(h.chain - 0x08000000, true), h.retail, `${h.name} chain`);
      }
    },
  },
  {
    name: "patching a randomizer-style ROM chains to its pointers, not retail's",
    run() {
      needRom();
      const rom = retailRom().slice();
      const patch = coopPatch();
      const h = patch.hooks[0];
      const moved = 0x08001235;
      new DataView(rom.buffer).setUint32(h.at - 0x08000000, moved, true);
      const out = applyPatch(rom, patch);
      assert.equal(new DataView(out.buffer).getUint32(h.chain - 0x08000000, true), moved);
      assert.throws(() => applyPatch(out, patch), PatchError, "a patched ROM isn't patched twice");
    },
  },
  {
    name: "mailbox layout: the header the host reads matches the running module",
    async run() {
      needRom();
      const l = readLayout(coopRom())!;
      assert.equal(l.version, COOP_VERSION);
      assert.ok(l.mailbox + l.linkSize <= 0x02040000, "the mailbox stays inside EWRAM's tail");
      assert.ok(G.COOP_STATE >= 0x01040100 && G.COOP_RAM_END <= 0x01080000, "module RAM lives in COOP_EXT_RAM (#41)");
      // Every offset is inside the struct, and none is left at zero by a header/TS mismatch.
      const inSamus = new Set(["offValid", "offArea", "offRoom", "offPalette", "offData", "offPhysics", "offDataX", "offDataY", "offCamX", "offCamY"]);
      for (const f of FIELDS) {
        if (f === "samusSize" || f === "ringSize" || f === "spriteSize") continue;
        if (inSamus.has(f)) assert.ok(l[f] < l.samusSize && (l[f] > 0 || f === "offValid"), `${f} = ${l[f]}`);
        else assert.ok(l[f] > 0 && l[f] < l.linkSize, `${f} = ${l[f]}`);
      }
      assert.ok(l.offPartner === l.offSelf + l.samusSize, "partner follows self");
      assert.ok(l.offSnapshot >= l.offSelf + 2 * l.samusSize, "the snapshot follows partner");
      assert.equal(l.spriteSize, G.SPRITE_SIZE);
      assert.equal(l.offSnapBoss, l.offSnapshot + SNAPSHOT_SPRITES + G.SPRITE_SLOTS * l.spriteSize, "the boss block follows the snapshot's sprites");
      assert.equal(l.bossSize, G.COOP_BOSS_STATE_SIZE);
      assert.equal(l.offSnapBoss + l.bossSize, l.linkSize, "and ends the struct");
      assert.equal(l.ringSize, 16);
      assert.equal(l.offToHost - l.offToGame, 4 + 16 * 8, "rings are 4 + 16 messages of 8 bytes");
      // In play the module wrote its magic where the layout says, and its presence fields agree with the game's.
      const g = await gameAt();
      const mb = Mailbox.of(g);
      g.runFrame(0);
      assert.ok(mb.ready);
      const p = mb.presence(mb.readSelf());
      assert.equal(p.area, g.read8(G.gCurrentArea));
      assert.equal(p.room, g.read8(G.gCurrentRoom));
      assert.equal(p.x, g.read16(G.gSamusData + G.SD_X));
      g.destroy();
    },
  },
];
