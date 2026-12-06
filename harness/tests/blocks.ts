// Blocks (D45, docs/design/shared-world.md), in real games: a block that never reforms, broken
// in one game, is broken in the other's (in its list, and in its room at once if it's there);
// and in a shared room, what either breaks, the other sees break, and reform.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, G, Key, type Game } from "../lib.ts";
import { readMaps, hatchCells } from "../../web/src/link/room_blocks.ts";
import { readBroken } from "../../web/src/link/never_reform.ts";

type Pair = Awaited<ReturnType<typeof linkedPair>>;

/** Brinstar's room 3: a row of shot blocks that never reform, (7, 56) to (10, 56); Samus shoots
 * the first from 3 blocks right, standing on row 58. */
const ROOM = 3, BX = 7, BY = 56;
const ROW = [[7, 56], [8, 56], [9, 56], [10, 56]];
const behaviour = (g: Game, x: number, y: number) => {
  const m = readMaps(g)!;
  return g.read16(g.read32(G.gTilemapAndClipPointers + 8) + 2 * m.clip[y * m.w + x]);
};
const brokenIn = (g: Game, room: number) => readBroken(g).filter((b) => b[0] === 0 && b[1] === room).map((b) => `${b[2]},${b[3]}`);
const room = (g: Game) => g.read8(G.gCurrentRoom);

/** Samus stands 3 blocks right of the block, facing it. */
function standByBlock(p: Pair, g: Game, keys: (k: number) => [number, number]): void {
  g.write16(G.gSamusData + G.SD_X, (BX + 3) * 64 + 32);
  g.write16(G.gSamusData + G.SD_Y, (BY + 2) * 64);
  p.run(20, ...keys(Key.Left));
  p.run(20);
}
/** ... and shoots six times. */
function shootBlock(p: Pair, g: Game, keys: (k: number) => [number, number]): void {
  standByBlock(p, g, keys);
  for (let i = 0; i < 6; i++) {
    p.run(2, ...keys(Key.B));
    p.run(8);
  }
}
const asA = (k: number): [number, number] => [k, 0];

/** The two rooms' maps, the same but for hatches (each game's own). */
function differing(a: Game, b: Game): string[] {
  const ma = readMaps(a)!, mb = readMaps(b)!;
  const skip = new Set([...hatchCells(a, ma.w), ...hatchCells(b, mb.w)]);
  const out: string[] = [];
  for (let i = 0; i < ma.clip.length; i++) {
    if (!skip.has(i) && (ma.clip[i] !== mb.clip[i] || ma.bg1[i] !== mb.bg1[i])) out.push(`${i % ma.w},${Math.floor(i / ma.w)}`);
  }
  return out;
}

export const tests: Test[] = [
  {
    name: "a block that never reforms, broken in one game, is broken in the other's: in its list, and when it comes in",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      const A = p.a.game, B = p.b.game;
      warp(A, 0, ROOM, 0xff, () => p.step());
      p.run(5);
      assert.ok(behaviour(A, BX, BY) !== 0, "the block is there");
      shootBlock(p, A, asA);
      assert.equal(behaviour(A, BX, BY), 0, "A broke it");
      const mine = brokenIn(A, ROOM);
      assert.ok(mine.includes(`${BX},${BY}`), `in A's list (${mine})`);
      assert.notEqual(room(B), ROOM, "B is elsewhere");
      p.run(60);
      assert.deepEqual(brokenIn(B, ROOM).sort(), mine.sort(), "B's list has what A broke there");
      warp(B, 0, ROOM, 0xff, () => p.step());
      p.run(5);
      for (const c of mine) {
        const [x, y] = c.split(",").map(Number);
        assert.equal(behaviour(B, x, y), 0, `gone from B's room (${c})`);
      }
      // A leaves and comes back: the game's own list, as A's door merged it.
      warp(A, 0, 0, 0xff, () => p.step());
      p.run(40);
      warp(A, 0, ROOM, 0xff, () => p.step());
      p.run(5);
      assert.equal(behaviour(A, BX, BY), 0, "still gone in A's");
      p.run(60);
      assert.deepEqual(brokenIn(B, ROOM).sort(), brokenIn(A, ROOM).sort(), "the same lists, nothing twice");
      p.done();
    },
  },
  {
    name: "in a shared room, the partner's block breaks in yours as it breaks in theirs",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      const A = p.a.game, B = p.b.game;
      warp(B, 0, ROOM, 0xff, () => p.step());
      p.run(10);
      warp(A, 0, ROOM, 0xff, () => p.step());
      p.run(30);
      assert.deepEqual(differing(A, B), [], "the same room to start");
      standByBlock(p, A, asA);
      let broke = -1, seen = -1;
      for (let f = 0; f < 120 && seen < 0; f++) {
        p.step(f % 10 < 2 ? Key.B : 0);
        if (broke < 0 && behaviour(A, BX, BY) === 0) broke = f;
        if (seen < 0 && behaviour(B, BX, BY) === 0) seen = f;
      }
      assert.ok(broke >= 0 && seen >= 0, `broken in both (${broke}, ${seen})`);
      assert.ok(seen - broke <= 3, `in B's within a few frames, not at the next list read (${seen - broke})`);
      p.run(60);
      assert.deepEqual(differing(A, B), [], "the same room after");
      assert.ok(brokenIn(B, ROOM).includes(`${BX},${BY}`), "and in B's list, for B's next visit");
      assert.ok(p.a.blocks.stats.sentCells > 0);
      p.done();
    },
  },
  {
    name: "in a shared room, blocks that reform break in both, and reform in both",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      const A = p.a.game, B = p.b.game;
      // Brinstar's room 22: shot blocks that reform; A shoots (10, 22) from 2 blocks left.
      warp(B, 0, 22, 0xff, () => p.step());
      p.run(10);
      warp(A, 0, 22, 0xff, () => p.step());
      p.run(30);
      assert.deepEqual(differing(A, B), [], "the same room to start");
      A.write16(G.gSamusData + G.SD_X, 8 * 64 + 32);
      A.write16(G.gSamusData + G.SD_Y, 23 * 64);
      let brokeInB = false;
      for (let f = 0; f < 120; f++) {
        p.step(f < 15 ? Key.Right : f % 12 < 2 && f >= 30 ? Key.B : 0);
        if (behaviour(B, 10, 22) === 0) brokeInB = true;
      }
      assert.equal(behaviour(A, 10, 22), 0, "A broke (10, 22)");
      assert.ok(brokeInB, "and it broke in B's");
      p.run(10);
      assert.deepEqual(differing(A, B), [], "the same room while they're broken");
      p.run(600);
      assert.deepEqual(differing(A, B), [], "and after they reform");
      // (A reformed block isn't the tile it started as: the game puts its own back.)
      assert.equal(behaviour(A, 10, 22), 0x1a, "reformed in A's");
      assert.equal(behaviour(B, 10, 22), 0x1a, "and in B's");
      p.done();
    },
  },
  {
    name: "a broken block from the partner goes in the game's list the game's way: its room's group, a new group, or the room Samus is in",
    async run() {
      needRom();
      const p = await linkedPair();
      p.la.close();
      p.lb.close();
      p.run(5);
      const B = p.b.game;
      const count = () => B.read16(G.COOP_STATE + G.COOP_STATE_NEVER_REFORM);
      const here = () => B.read16(G.COOP_STATE + G.COOP_STATE_BLOCKS_BROKEN_HERE);
      // A group of the game's own, room 3's: B breaks one there and leaves.
      warp(B, 0, ROOM, 0xff, () => p.step());
      p.run(5);
      shootBlock(p, B, (k) => [0, k]);
      warp(B, 0, 0, 0xff, () => p.step());
      p.run(30);
      const before = brokenIn(B, ROOM);
      assert.ok(before.length > 0, "B's own group for room 3");
      const cmd = (...a: number[]) => {
        p.b.mailbox.command(G.COOP_CMD_BROKEN, ...a);
        p.run(3);
      };
      cmd(0, 35, 14, 9); // a new group, room 35's, after room 3's
      cmd(0, ROOM, 8, 28); // into room 3's group, not the last (a 2 × 2 block's corner)
      cmd(0, ROOM, 8, 28); // again: nothing
      cmd(0, 35, 14, 9);
      assert.equal(count(), 2, "two in, the repeats not");
      assert.deepEqual(brokenIn(B, ROOM).sort(), [...before, "8,28"].sort());
      assert.deepEqual(brokenIn(B, 35), ["14,9"]);
      assert.equal(here(), 0);
      // Into the room: both gone when B comes in.
      warp(B, 0, 35, 0xff, () => p.step());
      p.run(5);
      assert.equal(behaviour(B, 14, 9), 0, "room 35's, gone");
      // The room B is in: gone at once, and kept when B leaves.
      warp(B, 0, ROOM, 0xff, () => p.step());
      p.run(5);
      const left = ROW.filter(([cx, cy]) => behaviour(B, cx, cy) !== 0);
      assert.ok(left.length > 0, "one of the blocks is still there");
      const [x, y] = left[0];
      cmd(0, ROOM, x, y);
      assert.equal(behaviour(B, x, y), 0, "gone at once");
      assert.equal(here(), 1);
      cmd(0, ROOM, x, y);
      assert.equal(count(), 3, "again: nothing");
      // A 2 × 2 block, by its corner: all of it.
      assert.ok(behaviour(B, 10, 28) !== 0 && behaviour(B, 11, 29) !== 0, "room 3's other 2 × 2 block is there");
      cmd(0, ROOM, 10, 28);
      assert.ok([[10, 28], [11, 28], [10, 29], [11, 29]].every(([cx, cy]) => behaviour(B, cx, cy) === 0), "all of it gone");
      warp(B, 0, 0, 0xff, () => p.step());
      p.run(30);
      assert.ok(brokenIn(B, ROOM).includes(`${x},${y}`), "merged into room 3's group as B leaves");
      assert.equal(brokenIn(B, ROOM).filter((c) => c === `${x},${y}`).length, 1, "once");
      warp(B, 0, ROOM, 0xff, () => p.step());
      p.run(5);
      assert.equal(behaviour(B, x, y), 0, "still gone");
      assert.equal(behaviour(B, 8, 28), 0, "and the partner's in its group");
      assert.equal(behaviour(B, 9, 29), 0, "all of its 2 × 2");
      p.done();
    },
  },
];
