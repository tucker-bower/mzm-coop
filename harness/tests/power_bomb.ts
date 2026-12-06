// The partner's power bomb (D54, module/power_bomb.c), in real games: A lays one, and B's
// game, in the same room, plays the same blast; B's game hits nothing with it.
import assert from "node:assert/strict";
import { join } from "node:path";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, screenshot, OUT, G, Key, sprites, type Game } from "../lib.ts";

const blast = (g: Game) => ({
  state: g.read8(G.gCurrentPowerBomb),
  x: g.read16(G.gCurrentPowerBomb + 4),
  y: g.read16(G.gCurrentPowerBomb + 6),
  owner: g.read8(G.gCurrentPowerBomb + 0x11),
});

type Pair = Awaited<ReturnType<typeof linkedPair>>;

/** A curls up and lays a power bomb (R and B in the morph ball). */
function layPowerBomb(p: Pair): void {
  const A = p.a.game;
  A.write8(G.gEquipment + G.EQ_SUIT, A.read8(G.gEquipment + G.EQ_SUIT) | G.SMF_MORPH_BALL);
  A.write8(G.gEquipment + G.EQ_SUIT_ON, A.read8(G.gEquipment + G.EQ_SUIT_ON) | G.SMF_MORPH_BALL);
  A.write8(G.gEquipment + G.EQ_BEAMS, A.read8(G.gEquipment + G.EQ_BEAMS) | G.BBF_BOMBS);
  A.write8(G.gEquipment + G.EQ_BEAMS_ON, A.read8(G.gEquipment + G.EQ_BEAMS_ON) | G.BBF_BOMBS);
  A.write8(G.gEquipment + G.EQ_MAX_PBS, 5);
  A.write8(G.gEquipment + G.EQ_CUR_PBS, 5);
  for (let i = 0; i < 2; i++) { p.run(4, Key.Down); p.run(6); }
  assert.equal(A.read8(G.gSamusData + G.SD_POSE), G.SPOSE_MORPH_BALL, "A curled up");
  p.run(6, Key.R);
  p.run(2, Key.R | Key.B);
  p.run(10, Key.R);
  assert.equal(A.read8(G.gEquipment + G.EQ_CUR_PBS), 4, "A laid one");
}

export const tests: Test[] = [
  {
    name: "the partner's power bomb: their blast plays in your game, where theirs is, and hits nothing there",
    async run() {
      needRom();
      const p = await linkedPair();
      const A = p.a.game, B = p.b.game;
      // Brinstar's room 4: a Skree on the ceiling, in both games.
      warp(A, 0, 4, 0xff, () => p.step());
      p.run(30);
      warp(B, 0, 4, 0xff, () => p.step());
      p.run(30);
      B.write8(G.gEquipment + G.EQ_MAX_PBS, 5); // the game hits enemies with a blast only for a Samus with power bombs
      const health = () => sprites(B).filter((s) => !s.secondary).map((s) => s.health);
      const before = health();
      layPowerBomb(p);
      let both = -1;
      for (let f = 0; f < 120 && both < 0; f++) {
        p.step();
        if (blast(A).state && blast(B).state) both = f;
      }
      assert.ok(both >= 0, "B's game plays a blast too");
      assert.equal(blast(B).owner, 1, "the partner's");
      assert.deepEqual([blast(B).x, blast(B).y], [blast(A).x, blast(A).y], "where A's is");
      assert.equal(B.read16(G.COOP_STATE + G.COOP_STATE_PARTNER_BLASTS), 1);
      // B's game hits nothing with it: alone (the link closed, so no hits come from A's), its
      // Skree is as it was through the whole blast.
      p.la.close();
      p.lb.close();
      for (let f = 0; f < 40; f++) p.step();
      screenshot(B, join(OUT, "test-partner-power-bomb.png"));
      for (let f = 0; f < 200 && blast(B).state; f++) p.step();
      assert.deepEqual(health(), before, "B's enemies untouched by the partner's blast");
      p.done();
    },
  },
  {
    name: "the partner's power bomb in another room isn't played here",
    async run() {
      needRom();
      const p = await linkedPair();
      const B = p.b.game;
      warp(p.a.game, 0, 4, 0xff, () => p.step());
      p.run(30);
      layPowerBomb(p);
      for (let f = 0; f < 300 && !blast(p.a.game).state; f++) p.step();
      assert.ok(blast(p.a.game).state, "A's blast");
      p.run(10);
      assert.equal(blast(B).state, 0, "nothing in B's");
      assert.equal(B.read16(G.COOP_STATE + G.COOP_STATE_PARTNER_BLASTS), 0);
      // And it isn't played late, when B comes in during it.
      warp(B, 0, 4, 0xff, () => p.step());
      p.run(30);
      assert.equal(B.read16(G.COOP_STATE + G.COOP_STATE_PARTNER_BLASTS), 0, "not on arriving");
      p.done();
    },
  },
];
