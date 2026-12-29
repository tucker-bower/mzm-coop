// Shared progression (M2) on real games, by real pickups: the game's own code collects a
// tank or an item, and the partner's game gets it through the module.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, G, Key, equip, itemsOf, core, coopRom, ready, playing, sprites } from "../lib.ts";
import type { Game } from "../lib.ts";
import { CoopHost } from "../../web/src/link/host.ts";
import { localPair, pump } from "../../web/src/link/protocol.ts";
import { defaults } from "../../web/src/settings.ts";

// A missile tank in Brinstar room 1, at block (13, 7) (found by scanning rooms' clipdata).
const TANK = { area: 0, room: 1, x: 13, y: 7 };

/** Puts Samus on the tank (setup), then plays: the game collects it, and A dismisses the banner. */
function collectTank(g: Game, step: () => void, pressA: (on: boolean) => void): void {
  g.write16(G.gSamusData + G.SD_X, TANK.x * 64 + 32);
  g.write16(G.gSamusData + G.SD_Y, (TANK.y + 1) * 64 - 1);
  for (let i = 0; i < 400; i++) {
    pressA(i > 200 && i % 30 < 3);
    step();
  }
  pressA(false);
}

function clip(g: Game, x: number, y: number): number {
  const clipPtr = g.read32(G.gBgPointersAndDimensions + G.BG_CLIP_DECOMP);
  const w = g.read16(G.gBgPointersAndDimensions + G.BG_CLIP_WIDTH);
  const beh = g.read32(G.gTilemapAndClipPointers + G.TC_CLIP_BEHAVIORS);
  return g.read16(beh + g.read16(clipPtr + (y * w + x) * 2) * 2);
}

/** The Morph Ball item in the first room: Samus put on it, the game's own pickup runs. */
// A major item's banner, once dismissed, opens the status screen (GM_MAP_SCREEN), and the
// game switches the item on there: the player has it once they're back in play.
function collectMorphBall(g: Game, step: () => void, press: (key: number) => void): void {
  for (let i = 0; i < G.SPRITE_SLOTS; i++) {
    const s = G.gSpriteData + i * G.SPRITE_SIZE;
    if (g.read16(s + G.SP_STATUS) & 1 && g.read8(s + G.SP_ID) === 0x21) {
      g.write16(G.gSamusData + G.SD_X, g.read16(s + G.SP_X));
      g.write16(G.gSamusData + G.SD_Y, g.read16(s + G.SP_Y));
    }
  }
  for (let i = 0; i < 400; i++) {
    press(i > 200 && i % 30 < 3 ? Key.A : 0);
    step();
  }
  for (let i = 0; i < 900 && !(playing(g) && g.read8(G.gEquipment + G.EQ_SUIT_ON) & 0x40); i++) {
    press(g.read16(G.gMainGameMode) === G.GM_MAP_SCREEN && i % 20 < 2 ? Key.A : 0);
    step();
  }
  press(0);
}

/** The Morph Ball's sprites (the ball and the glow behind it) live in a game's room. */
const morphBallIn = (g: Game) =>
  sprites(g).filter((s) => (s.secondary ? s.id === G.SSPRITE_MORPH_BALL_OUTSIDE : s.id === G.PSPRITE_MORPH_BALL)).length;

/** A takes the Morph Ball with B in the room; how many of its sprites B's room still has. */
async function morphBallLeftInB(rules = defaults()): Promise<{ before: number; after: number; bHas: boolean }> {
  const { a, b, step, done } = await linkedPair(rules);
  for (let i = 0; i < 10; i++) step();
  const before = morphBallIn(b.game);
  let ka = 0;
  collectMorphBall(a.game, () => step(ka, 0), (k) => (ka = k));
  for (let i = 0; i < 30; i++) step();
  const r = { before, after: morphBallIn(b.game), bHas: (equip(b.game).suit & G.SMF_MORPH_BALL) !== 0 };
  done();
  return r;
}

export const tests: Test[] = [
  {
    name: "an upgrade one takes leaves the partner's room too, and stays there when it isn't shared (#49)",
    async run() {
      needRom();
      const shared = await morphBallLeftInB();
      assert.ok(shared.before >= 2, `B's room had the ball and its glow (${shared.before})`);
      assert.ok(shared.bHas, "B got the Morph Ball");
      assert.equal(shared.after, 0, `gone from B's room (${shared.after} of its sprites left)`);
      // Control: with abilities not shared, nobody took B's, and B's room keeps it.
      const own = await morphBallLeftInB({ ...defaults(), shareAbilities: 0 });
      assert.ok(!own.bHas, "B didn't get it");
      assert.equal(own.after, own.before, `still in B's room (${own.before} -> ${own.after})`);
    },
  },
  {
    name: "a Chozo statue's item the partner gets leaves its hand in your room (#49)",
    async run() {
      needRom();
      const { a, b, step, done } = await linkedPair();
      warp(a.game, 1, 34, 0xff, () => step()); // Kraid: the Speed Booster statue
      warp(b.game, 1, 34, 0xff, () => step());
      for (let i = 0; i < 20; i++) step();
      const balls = (g: Game) => sprites(g).filter((s) => s.secondary && s.id === G.SSPRITE_CHOZO_BALL).length;
      const statue = sprites(b.game).find((s) => !s.secondary && s.id === G.PSPRITE_CHOZO_STATUE_SPEEDBOOSTER);
      assert.ok(statue, "the statue is in B's room");
      assert.equal(balls(b.game), 1, "holding its ball");
      // Setup: A has it (as if just taken); the module reports it and B's game gets it.
      a.game.write8(G.gEquipment + G.EQ_SUIT, a.game.read8(G.gEquipment + G.EQ_SUIT) | G.SMF_SPEEDBOOSTER);
      for (let i = 0; i < 30; i++) step();
      assert.ok(equip(b.game).suit & G.SMF_SPEEDBOOSTER, "B got it");
      assert.equal(balls(b.game), 0, "the ball is gone from B's statue");
      assert.ok(sprites(b.game).some((s) => s.slot === statue.slot && s.id === statue.id), "the statue stays");
      done();
    },
  },
  {
    name: "a real tank one takes: both get it, once, and it's gone from the partner's room",
    async run() {
      needRom();
      const { a, b, step, done } = await linkedPair();
      warp(a.game, TANK.area, TANK.room, 0xff, () => step());
      warp(b.game, TANK.area, TANK.room, 0xff, () => step());
      const before = equip(b.game);
      assert.equal(clip(b.game, TANK.x, TANK.y), G.CLIP_BEHAVIOR_MISSILE_TANK, "B's room has the tank");
      let ka = 0;
      collectTank(a.game, () => step(ka, 0), (on) => (ka = on ? Key.A : 0));
      for (let i = 0; i < 30; i++) step();
      assert.equal(equip(a.game).maxMissiles, 5, "A collected it (the game's own code)");
      assert.equal(equip(b.game).maxMissiles, before.maxMissiles + 5, "B's maximum rose once");
      assert.equal(equip(b.game).curMissiles, before.curMissiles, "Tanks refill: Finder");
      assert.deepEqual(itemsOf(b.game, 0), [[TANK.room, 1, TANK.x, TANK.y]], "in B's collected list");
      assert.notEqual(clip(b.game, TANK.x, TANK.y), G.CLIP_BEHAVIOR_MISSILE_TANK, "gone from B's room");
      for (let i = 0; i < 120; i++) step();
      assert.equal(equip(a.game).maxMissiles, 5, "no echo back to A");
      assert.equal(equip(b.game).maxMissiles, before.maxMissiles + 5, "still once");
      assert.ok(b.notes.some((n) => /Missile Tank/.test(n)), "B is told");
      done();
    },
  },
  {
    name: "a real upgrade one takes, the other can use",
    async run() {
      needRom();
      const { a, b, step, done } = await linkedPair();
      let ka = 0;
      collectMorphBall(a.game, () => step(ka, 0), (k) => (ka = k));
      for (let i = 0; i < 30; i++) step();
      assert.ok(equip(a.game).suit & 0x40, "A took the Morph Ball");
      assert.ok(equip(b.game).suit & 0x40, "B has it");
      assert.ok(b.game.read8(G.gEquipment + G.EQ_SUIT_ON) & 0x40, `B has it on (A: ${a.game.read16(G.gMainGameMode)} ${a.game.read8(G.gEquipment + G.EQ_SUIT_ON)})`);
      const poses = new Set<number>();
      for (const k of [Key.Down, 0, Key.Down, 0, 0, 0, 0]) {
        for (let i = 0; i < 6; i++) {
          step(0, k);
          poses.add(b.game.read8(G.gSamusData + G.SD_POSE));
        }
      }
      assert.ok(poses.has(G.SPOSE_MORPH_BALL), `B morphs (poses ${[...poses]})`);
      done();
    },
  },
  {
    name: "a partner who joins late catches up on everything",
    async run() {
      needRom();
      const c = await core();
      const st = await ready();
      // A plays alone first and takes the tank.
      const a = new CoopHost(c.newGame(coopRom()), defaults(), true);
      a.game.loadState(st);
      warp(a.game, TANK.area, TANK.room, 0xff, () => a.step(0));
      let ka = 0;
      collectTank(a.game, () => a.step(ka), (on) => (ka = on ? Key.A : 0));
      assert.equal(equip(a.game).maxMissiles, 5);
      // Then B links.
      const b = new CoopHost(c.newGame(coopRom()), defaults(), false);
      b.game.loadState(st);
      const [la, lb] = localPair();
      a.attach(la);
      b.attach(lb);
      for (let i = 0; i < 30; i++) {
        a.step(0);
        b.step(0);
        pump(la);
        pump(lb);
      }
      assert.equal(equip(b.game).maxMissiles, 5, "B caught up");
      assert.deepEqual(itemsOf(b.game, 0), [[TANK.room, 1, TANK.x, TANK.y]]);
      // A reconnect sends it all again: nothing doubles.
      a.attach(la);
      b.attach(lb);
      for (let i = 0; i < 30; i++) {
        a.step(0);
        b.step(0);
        pump(la);
        pump(lb);
      }
      assert.equal(equip(b.game).maxMissiles, 5, "still once after a resync");
      assert.equal(equip(a.game).maxMissiles, 5);
      a.game.destroy();
      b.game.destroy();
    },
  },
  {
    name: "a partner on the pause screen gets the tank when they come back",
    async run() {
      needRom();
      const { a, b, step, done } = await linkedPair();
      warp(a.game, TANK.area, TANK.room, 0xff, () => step());
      // B pauses (Start opens the map).
      for (let i = 0; i < 60; i++) step(0, i < 3 ? Key.Start : 0);
      assert.equal(b.game.read16(G.gMainGameMode), G.GM_MAP_SCREEN, "B paused");
      let ka = 0;
      collectTank(a.game, () => step(ka, 0), (on) => (ka = on ? Key.A : 0));
      assert.equal(equip(b.game).maxMissiles, 0, "nothing changes while paused");
      for (let i = 0; i < 120; i++) step(0, i < 3 ? Key.Start : 0);
      assert.equal(b.game.read16(G.gMainGameMode), G.GM_INGAME, "B unpaused");
      for (let i = 0; i < 20; i++) step();
      assert.equal(equip(b.game).maxMissiles, 5, "applied on return to play");
      done();
    },
  },
  {
    name: "with sharing off, a real tank stays the finder's",
    async run() {
      needRom();
      const { a, b, step, done } = await linkedPair({ ...defaults(), shareAbilities: 0, shareTanks: 0 });
      warp(a.game, TANK.area, TANK.room, 0xff, () => step());
      let ka = 0;
      collectTank(a.game, () => step(ka, 0), (on) => (ka = on ? Key.A : 0));
      for (let i = 0; i < 30; i++) step();
      assert.equal(equip(a.game).maxMissiles, 5);
      assert.equal(equip(b.game).maxMissiles, 0);
      assert.deepEqual(itemsOf(b.game, 0), []);
      done();
    },
  },
];
