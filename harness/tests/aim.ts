// Enemies go for the nearer Samus (D47, module/aim.c), in real games: in Brinstar's room 4
// (a Skree on the ceiling at x 39; the door at x 44), a Skree dives at whichever of
// you is under it, in both games.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, G, sprites, placeSamus, type Game } from "../lib.ts";

const SKREE = G.PSPRITE_SKREE_GREEN;
const skree = (g: Game, x: number) => sprites(g).find((s) => s.id === SKREE && !s.secondary && Math.abs(s.x - x) < 3);
const aims = (g: Game) => g.read16(G.COOP_STATE + G.COOP_STATE_ENEMY_AIMS);
/** Whether the enemy in this slot goes for the partner (module/aim.c's flag). */
const aimed = (g: Game, slot: number) =>
  (g.read8(G.COOP_STATE + G.COOP_STATE_SLOTS + slot * G.COOP_SLOT_SIZE + G.COOP_SLOT_FLAGS) & G.COOP_SLOT_AIM_PARTNER) !== 0;

/** Both in the Skree room, A first: A is its authority. Both stand at the door. */
async function inSkreeRoom() {
  const p = await linkedPair();
  // These tests move Samus by writing her position: the partner's prediction (D65) would
  // ease each jump in over a few frames, as it would a real one. Here, where they are is what counts.
  p.a.predict = p.b.predict = false;
  warp(p.a.game, 0, 4, 0xff, () => p.step());
  p.run(60);
  warp(p.b.game, 0, 4, 0xff, () => p.step());
  p.run(10);
  return p;
}

export const tests: Test[] = [
  {
    name: "the authority's Skree dives at the guest under it, A at the door: in A's game and B's",
    async run() {
      needRom();
      const p = await inSkreeRoom();
      const A = p.a.game, B = p.b.game;
      assert.equal(p.a.enemies.role, G.COOP_ROLE_AUTHORITY);
      assert.ok(skree(A, 39)!.y <= 3, "on the ceiling to start");
      placeSamus(B, 39);
      p.run(45);
      const inA = skree(A, 39), inB = skree(B, 39);
      assert.ok(inA && inA.y > 3.5, `it dives in A's game, at B (y ${inA?.y})`);
      assert.ok(inB && inB.y > 3.5, `and in B's (y ${inB?.y})`);
      assert.ok(aims(A) > 0, "A's game ran it seeing B");
      p.done();
    },
  },
  {
    name: "the nearer wins: A under the Skree, B at the door: A's game runs it seeing A, B's seeing A",
    async run() {
      needRom();
      const p = await inSkreeRoom();
      const A = p.a.game, B = p.b.game;
      placeSamus(A, 39);
      p.run(45);
      const inA = skree(A, 39);
      assert.ok(inA && inA.y > 3.5, `it dives at A (y ${inA?.y})`);
      assert.equal(aims(A), 0, "A's own Samus, the nearer, in A's game");
      assert.ok(aims(B) > 0, "the partner's, the nearer, in B's game (its prediction goes A's way)");
      p.done();
    },
  },
  {
    name: "it turns back to the nearer, but not for less than two blocks",
    async run() {
      needRom();
      const p = await inSkreeRoom();
      const A = p.a.game, B = p.b.game;
      const slot = skree(A, 39)!.slot, y = A.read16(G.gSamusData + G.SD_Y);
      const at = (g: Game, x: number) => {
        g.write16(G.gSamusData + G.SD_X, x * 64);
        g.write16(G.gSamusData + G.SD_Y, y);
      };
      // (The Skree is at x 39.5.) Nearer by a block: not enough to turn from A.
      at(A, 40.5);
      at(B, 41.5);
      p.run(2);
      at(A, 41.5);
      at(B, 40.5);
      p.run(3);
      assert.ok(!aimed(A, slot), "a block nearer isn't enough");
      // Three blocks nearer: B's.
      at(A, 42.5);
      at(B, 39.5);
      p.run(3);
      assert.ok(aimed(A, slot), "B is three blocks nearer");
      // A comes back nearer: A's again.
      at(A, 39.5);
      at(B, 43.5);
      p.run(3);
      assert.ok(!aimed(A, slot), "back to A, now the nearer");
      p.done();
    },
  },
  {
    name: "a partner down, gone or unlinked is nobody's target (A's game alone, its partner record as we write it)",
    async run() {
      needRom();
      const p = await inSkreeRoom();
      const A = p.a.game, m = p.a.mailbox, l = m.layout;
      const partner = l.mailbox + l.offPartner;
      const start = A.saveState();
      /** B's record says B is under the Skree; A's game runs alone, without its host. */
      const dives = (options: number, change: () => void = () => {}) => {
        A.loadState(start);
        A.write16(partner + l.offDataX, 39 * 64 + 32);
        change();
        m.options = options;
        for (let i = 0; i < 45; i++) A.runFrame(0);
        return skree(A, 39)!.y > 3.5;
      };
      assert.ok(dives(G.COOP_OPT_LINKED), "linked, B under it: it dives");
      assert.ok(!dives(0), "unlinked");
      assert.ok(!dives(G.COOP_OPT_LINKED, () => A.write8(partner + l.offValid, 0)), "not valid");
      assert.ok(!dives(G.COOP_OPT_LINKED, () => A.write8(partner + l.offArea, 1)), "room 4 of another area");
      assert.ok(!dives(G.COOP_OPT_LINKED, () => A.write8(partner + l.offSelfFlags, G.COOP_SELF_FALLEN)), "down");
      assert.ok(!dives(G.COOP_OPT_LINKED, () => A.write8(partner + l.offSelfFlags, G.COOP_SELF_DYING)), "dying");
      p.done();
    },
  },
  {
    name: "a partner in another room is nobody's target",
    async run() {
      needRom();
      const p = await inSkreeRoom();
      const A = p.a.game, B = p.b.game;
      warp(B, 0, 3, 0xff, () => p.step());
      p.run(10);
      // B is where the Skree's x would be, in a room of its own.
      B.write16(G.gSamusData + G.SD_X, 39 * 64 + 32);
      B.write16(G.gSamusData + G.SD_Y, A.read16(G.gSamusData + G.SD_Y));
      const before = aims(A);
      p.run(45);
      assert.ok(skree(A, 39)!.y <= 3, `stays on A's ceiling (y ${skree(A, 39)!.y})`);
      assert.equal(aims(A), before);
      p.done();
    },
  },
];
