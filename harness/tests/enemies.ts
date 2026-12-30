// Shared enemies (M4, docs/design/shared-enemies.md): two real games in one room, one the
// authority. Brinstar room 4 has three Skrees on the ceiling (x 9, 12 and 39) that dive
// at Samus when she's below; Samus enters at x 44.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, G, Key, sprites, placeSamus, core, coopRom, type Game } from "../lib.ts";
import { CoopHost } from "../../web/src/link/host.ts";
import { defaults } from "../../web/src/settings.ts";

const ROOM = { area: 0, room: 4 };
const SKREE = 0x1f; // PSPRITE_SKREE_GREEN
const DROPS = new Set([0x1a, 0x1b, 0x1c, 0x1d, 0x1e]);

const skree = (g: Game, x: number) => sprites(g).find((s) => s.id === SKREE && !s.secondary && Math.abs(s.x - x) < 3);
const enemyShape = (g: Game) =>
  sprites(g).filter((s) => s.id === SKREE || DROPS.has(s.id)).map((s) => `${s.slot}:${s.id}`).join(" ");

/** Both players in the Skree room, A first by a second: A is its authority. */
async function inSkreeRoom(rules = defaults()) {
  const p = await linkedPair(rules);
  warp(p.a.game, ROOM.area, ROOM.room, 0xff, () => p.step());
  p.run(60);
  warp(p.b.game, ROOM.area, ROOM.room, 0xff, () => p.step());
  p.run(10);
  return p;
}

/** B taps fire, aiming up, for n frames. */
const fireUp = (f: number) => Key.Up | (f % 8 < 2 ? Key.B : 0);

export const tests: Test[] = [
  {
    name: "in one room both fight the authority's enemies: a Skree dives at A on B's screen too",
    async run() {
      needRom();
      const p = await inSkreeRoom();
      const { a, b } = p;
      assert.equal(a.enemies.role, G.COOP_ROLE_AUTHORITY, "A came first");
      assert.equal(b.enemies.role, G.COOP_ROLE_GUEST);
      // A control game: B's game as it is now, alone from here, with B's inputs.
      const c = new CoopHost((await core()).newGame(coopRom()), defaults(), true);
      c.game.loadState(b.game.saveState());
      // A steps under the Skree at x 39; B stays at the door, out of its reach.
      placeSamus(a.game, 39);
      for (let i = 0; i < 45; i++) {
        p.step();
        c.step(0);
      }
      const inA = skree(a.game, 39), inB = sprites(b.game).find((s) => s.slot === inA?.slot), inC = skree(c.game, 39);
      assert.ok(inA && inA.y > 3.5, `the Skree dives at A (y ${inA?.y})`);
      assert.ok(inB && inB.id === SKREE && Math.abs(inB.y - inA.y) < 0.5, `B sees it dive too (y ${inB?.y})`);
      assert.ok(inC && inC.y <= 3, `without sharing it stays on B's ceiling (control y ${inC?.y})`);
      c.game.destroy();
      p.done();
    },
  },
  {
    name: "the guest's real shots kill the authority's Skree: one kill, one drop, in both",
    async run() {
      needRom();
      const p = await inSkreeRoom();
      const { a, b } = p;
      for (const h of [a, b]) placeSamus(h.game, 39);
      const slot = skree(a.game, 39)!.slot;
      const start = skree(a.game, 39)!.health;
      for (let f = 0; f < 120; f++) p.step(Key.Up, fireUp(f));
      const inA = sprites(a.game).find((s) => s.slot === slot);
      assert.ok(b.enemies.stats.hitsOut >= 2, `B hit it (${b.enemies.stats.hitsOut} hits for ${start} health)`);
      assert.ok(!inA || inA.id !== SKREE, "it's dead in A's game, which never fired");
      const drops = (g: Game) => sprites(g).filter((s) => DROPS.has(s.id) && Math.abs(s.x - 39) < 3).length;
      assert.ok(drops(a.game) <= 1 && drops(b.game) === drops(a.game), `one drop at most, the same in both (A ${drops(a.game)}, B ${drops(b.game)})`);
      assert.equal(enemyShape(b.game), enemyShape(a.game), "B's enemies are A's");
      p.done();
    },
  },
  {
    name: "a Skree the authority kills is gone for the guest",
    async run() {
      needRom();
      const p = await inSkreeRoom();
      const { a, b } = p;
      placeSamus(a.game, 39);
      const slot = skree(a.game, 39)!.slot;
      for (let f = 0; f < 120; f++) p.step(fireUp(f), 0);
      assert.equal(b.enemies.stats.hitsOut, 0, "B never hit it");
      assert.notEqual(sprites(b.game).find((s) => s.slot === slot)?.id, SKREE, "gone for B");
      assert.equal(enemyShape(b.game), enemyShape(a.game));
      p.done();
    },
  },
  {
    name: "whoever entered first runs the room; when they leave, the other keeps the enemies as they are",
    async run() {
      needRom();
      const p = await linkedPair();
      const { a, b } = p;
      warp(b.game, ROOM.area, ROOM.room, 0xff, () => p.step());
      p.run(60);
      warp(a.game, ROOM.area, ROOM.room, 0xff, () => p.step());
      p.run(10);
      assert.equal(b.enemies.role, G.COOP_ROLE_AUTHORITY, "B was there first, though A is senior");
      assert.equal(a.enemies.role, G.COOP_ROLE_GUEST);
      // B lures the Skree at x 12 down, then leaves.
      placeSamus(b.game, 12);
      p.run(25);
      const before = skree(a.game, 12)!;
      warp(b.game, 0, 5, 0xff, () => p.step());
      assert.equal(a.enemies.role, G.COOP_ROLE_ALONE);
      const after = sprites(a.game).find((s) => s.slot === before.slot);
      assert.ok(after && after.id === SKREE && after.y >= before.y, `A keeps it where it was, mid-dive (y ${before.y} -> ${after?.y})`);
      p.done();
    },
  },
  {
    name: "enemy health: Medium is the game's own alone, doubled with a partner; Easy halves both",
    async run() {
      needRom();
      const p = await inSkreeRoom();
      const linked = skree(p.a.game, 9)!.health;
      p.done();
      const q = await inSkreeRoom({ ...defaults(), level: 0, enemyHp: 50 });
      const easy = skree(q.a.game, 9)!.health;
      q.done();
      const tmp = await linkedPair();
      const solo = new CoopHost((await core()).newGame(coopRom()), defaults(), true);
      solo.game.loadState(tmp.a.game.saveState());
      tmp.done();
      warp(solo.game, ROOM.area, ROOM.room, 0xff, () => solo.step(0));
      for (let i = 0; i < 10; i++) solo.step(0);
      const alone = skree(solo.game, 9)!.health;
      assert.equal(linked, alone * 2, `200% with a partner (${linked} vs ${alone})`);
      assert.equal(easy, alone, "Easy with a partner: the game's own");
      solo.game.destroy();
    },
  },
  {
    name: "the guest's own sprites are never overwritten: A takes the Morph Ball, B's is still there",
    async run() {
      needRom();
      // Abilities not shared: B doesn't get it, so B's ball stays (a shared one leaves, #49).
      const p = await linkedPair({ ...defaults(), shareAbilities: 0 });
      const { a, b } = p;
      p.run(20);
      assert.equal(b.enemies.role, G.COOP_ROLE_GUEST, "both in the first room: B is the guest");
      const ball = (g: Game) => sprites(g).find((s) => s.id === 0x21 && !s.secondary);
      const s = ball(a.game)!;
      a.game.write16(G.gSamusData + G.SD_X, Math.round(s.x * 64));
      a.game.write16(G.gSamusData + G.SD_Y, Math.round(s.y * 64));
      for (let f = 0; f < 400; f++) p.step(f > 200 && f % 30 < 3 ? Key.A : 0, 0);
      assert.ok(!ball(a.game), "A took it");
      assert.ok(ball(b.game), "B's is still in B's world");
      p.done();
    },
  },
  {
    name: "guest 0-damage freeze (Ripper/Metroid Ice Beam) freezes on the authority too",
    async run() {
      needRom();
      const p = await inSkreeRoom();
      const { a, b } = p;
      assert.equal(b.enemies.role, G.COOP_ROLE_GUEST);
      const s = skree(b.game, 9)!;
      const at = G.gSpriteData + s.slot * G.SPRITE_SIZE;
      // Simulate a 0-damage Ice Beam freeze on the guest (as on Rippers and Metroids).
      b.game.write8(at + G.SP_FREEZE, 240);
      p.run(15);
      const authFreeze = a.game.read8(at + G.SP_FREEZE);
      assert.ok(authFreeze > 0, `authority froze the enemy (freezeTimer=${authFreeze})`);
      assert.ok(b.game.read8(at + G.SP_FREEZE) > 0, "guest kept it frozen");
      p.done();
    },
  },
];
