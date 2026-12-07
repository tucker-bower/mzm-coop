// Partner's sounds (#22, D71, docs/design/partner-sounds.md): hear your partner's Samus
// sounds (shots, jumps, morph, bombs, pickups) in your room, attenuated by distance,
// never in another room, never echoed back, and disabled when Partner's sounds is off.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, placeSamus, G, Key, type Game } from "../lib.ts";

const played = (g: Game) => g.read16(G.COOP_STATE + G.COOP_STATE_PARTNER_SOUNDS);
const activeVol = (g: Game) => {
  let max = 0;
  for (let t = 2; t < 9; t++) {
    const v = g.read8(G.COOP_STATE + G.COOP_STATE_PARTNER_SFX_VOL + t);
    if (v > max) max = v;
  }
  return max;
};

export const tests: Test[] = [
  {
    name: "partner's real shots and jumps play in your room, attenuated by distance, with zero echo",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(15);
      const A = p.a.game, B = p.b.game;
      assert.equal(played(A), 0, "A starts silent");
      assert.equal(played(B), 0, "B starts silent");

      // Both are right beside each other in Brinstar 0:0: B fires a real beam shot!
      p.run(4, 0, Key.B);
      p.run(10);
      const afterShot = played(A);
      assert.ok(afterShot >= 1, `A heard B's beam shot (${afterShot})`);
      assert.equal(played(B), 0, "A did not echo B's shot back to B");

      // B jumps beside A: A hears B's jump at near distance volume (0x2C < full 0x40).
      p.run(4, 0, Key.A);
      let seenNearVol = 0;
      for (let i = 0; i < 12; i++) {
        p.step();
        seenNearVol = Math.max(seenNearVol, activeVol(A));
      }
      assert.ok(played(A) > afterShot, `A heard B's jump (${played(A)} > ${afterShot})`);
      assert.equal(seenNearVol, 0x2c, `near distance volume attenuated to 0x2c (got 0x${seenNearVol.toString(16)})`);
      assert.equal(played(B), 0, "still zero echo back to B");
      p.done();
    },
  },
  {
    name: "partner's sounds attenuate with distance and go silent > 400 px away or in another room",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(10);
      const A = p.a.game, B = p.b.game;
      // Brinstar room 4 is wide enough to test mid-distance (~180 px) and out-of-range (> 400 px).
      warp(A, 0, 4, 0xff, () => p.step());
      warp(B, 0, 4, 0xff, () => p.step());
      placeSamus(A, 10);
      placeSamus(B, 21); // 11 blocks = 176 px -> VOL_MID (0x20)
      p.run(10);
      const base = played(A);
      p.run(4, 0, Key.B);
      let midVol = 0;
      for (let i = 0; i < 12; i++) {
        p.step();
        midVol = Math.max(midVol, activeVol(A));
      }
      assert.ok(played(A) > base, "A heard B at mid distance (176 px)");
      assert.equal(midVol, 0x20, `mid-distance volume is 0x20 (got 0x${midVol.toString(16)})`);

      // Move B 30 blocks (480 px > 400 px) away in the same room: silent.
      placeSamus(B, 40);
      p.run(10);
      const beforeFar = played(A);
      p.run(4, 0, Key.B);
      p.run(15);
      assert.equal(played(A), beforeFar, "silent when partner is > 400 px away");

      // Move B to a different room (0:5): silent.
      warp(B, 0, 5, 0xff, () => p.step());
      p.run(10);
      const beforeOther = played(A);
      p.run(4, 0, Key.B);
      p.run(15);
      assert.equal(played(A), beforeOther, "silent when partner is in a different room");
      p.done();
    },
  },
  {
    name: "turning Partner's sounds off silences partner SFX completely",
    async run() {
      needRom();
      const p = await linkedPair();
      p.a.partnerSounds = false;
      p.run(15);
      const A = p.a.game;
      p.run(4, 0, Key.B);
      p.run(4, 0, Key.A);
      p.run(15);
      assert.equal(played(A), 0, "no partner sounds played when setting is off");
      p.done();
    },
  },
];
