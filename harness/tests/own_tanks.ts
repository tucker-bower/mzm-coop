// "Share tanks" and "Share upgrades" off (#67): each player finds their own, by real pickups in
// two linked games. A shared room's blocks are still shared (D45), but not whether a tank is
// there: that follows each game's own items. (Sharing on is progress.ts's.)
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, playing, sprites, equip, itemsOf, G, Key, type Game } from "../lib.ts";
import { defaults, type Values } from "../../web/src/settings.ts";
import { readMaps } from "../../web/src/link/room_blocks.ts";

type Pair = Awaited<ReturnType<typeof linkedPair>>;
type Who = "a" | "b";
type Place = { area: number; room: number; x: number; y: number };

const OWN: Values = { ...defaults(), shareTanks: 0, shareAbilities: 0 };
/** A missile tank in Brinstar, and an energy tank hidden in a ceiling there (found by scanning rooms). */
const TANK: Place = { area: 0, room: 1, x: 13, y: 7 };
const HIDDEN: Place = { area: 0, room: 2, x: 28, y: 2 };
const ELSEWHERE = 4;

const behaviour = (g: Game, t: Place) => {
  const m = readMaps(g)!;
  return g.read16(g.read32(G.gTilemapAndClipPointers + G.TC_CLIP_BEHAVIORS) + 2 * m.clip[t.y * m.w + t.x]);
};
const tankIn = (g: Game) => behaviour(g, TANK) === G.CLIP_BEHAVIOR_MISSILE_TANK;
const press = (p: Pair, who: Who, k: number) => (who === "a" ? p.step(k) : p.step(0, k));
const enter = (p: Pair, who: Who, t: Place, room = t.room) => {
  warp(p[who].game, t.area, room, 0xff, () => p.step());
  p.run(30);
};

/** Presses A now and then until the player is back in play: a banner, then a first one's status screen. */
function dismiss(p: Pair, who: Who): void {
  const g = p[who].game;
  for (let i = 0, calm = 0; i < 2400 && calm < 40; i++) {
    calm = playing(g) && !g.read16(G.gPreventMovementTimer) ? calm + 1 : 0;
    press(p, who, !calm && i % 24 < 3 ? Key.A : 0);
  }
  p.run(30);
}

/** Samus put at the tank (set-up); the game's own touch takes it. */
function take(p: Pair, who: Who, t: Place): void {
  const g = p[who].game;
  g.write16(G.gSamusData + G.SD_X, t.x * 64 + 32);
  g.write16(G.gSamusData + G.SD_Y, (t.y + 1) * 64 - 1);
  p.run(20);
  dismiss(p, who);
}
const missiles = (p: Pair) => [equip(p.a.game).maxMissiles, equip(p.b.game).maxMissiles];

export const tests: Test[] = [
  {
    name: "Share tanks off: a tank one takes stays in the partner's room, there or arriving, and each takes their own once (#67)",
    async run() {
      needRom();
      for (const late of [false, true]) {
        const how = late ? "B comes in after" : "B in the room";
        const p = await linkedPair(OWN);
        enter(p, "a", TANK);
        if (!late) enter(p, "b", TANK);
        take(p, "a", TANK);
        assert.ok(!tankIn(p.a.game), `${how}: A took it`);
        if (late) enter(p, "b", TANK);
        assert.ok(tankIn(p.b.game), `${how}: B's is still there`);
        assert.deepEqual(missiles(p), [5, 0], `${how}: only A's maximum rose`);
        take(p, "b", TANK);
        assert.deepEqual(missiles(p), [5, 5], `${how}: B took their own`);
        assert.ok(!tankIn(p.a.game) && !tankIn(p.b.game), `${how}: gone from both rooms now`);
        assert.deepEqual([itemsOf(p.a.game, 0).length, itemsOf(p.b.game, 0).length], [1, 1], `${how}: once in each list`);
        p.done();
      }
    },
  },
  {
    name: "Share tanks off: a tank you took doesn't come back from the partner's room (#67)",
    async run() {
      needRom();
      const p = await linkedPair(OWN);
      enter(p, "b", TANK);
      take(p, "b", TANK);
      enter(p, "b", TANK, ELSEWHERE);
      enter(p, "a", TANK); // A, first in the room, answers B with a map that has A's tank
      enter(p, "b", TANK);
      assert.ok(tankIn(p.a.game), "A's is there");
      assert.ok(!tankIn(p.b.game), "B's, taken, isn't");
      take(p, "b", TANK);
      assert.deepEqual(missiles(p), [0, 5], "and B can't take it twice");
      p.done();
    },
  },
  {
    name: "Share tanks off: a hidden tank shot open is open for both, and still each player's own (#67)",
    async run() {
      needRom();
      const p = await linkedPair(OWN);
      const A = p.a.game, B = p.b.game;
      enter(p, "a", HIDDEN);
      enter(p, "b", HIDDEN);
      const shut = behaviour(A, HIDDEN);
      assert.equal(behaviour(B, HIDDEN), shut, "hidden in both");
      A.write8(G.gEquipment + G.EQ_BEAMS, 1); // set-up: the Long Beam, to reach the ceiling
      A.write8(G.gEquipment + G.EQ_BEAMS_ON, 1);
      A.write16(G.gSamusData + G.SD_X, HIDDEN.x * 64 + 32);
      p.run(60);
      for (let i = 0; i < 120 && behaviour(A, HIDDEN) === shut; i++) p.step(Key.Up | (i > 20 && i % 12 < 2 ? Key.B : 0));
      p.run(10);
      assert.equal(behaviour(A, HIDDEN), G.CLIP_BEHAVIOR_ENERGY_TANK, "A shot it open");
      assert.equal(behaviour(B, HIDDEN), G.CLIP_BEHAVIOR_ENERGY_TANK, "open in B's room too");
      const [ea, eb] = [equip(A).maxEnergy, equip(B).maxEnergy];
      take(p, "a", HIDDEN);
      assert.ok(equip(A).maxEnergy > ea && equip(B).maxEnergy === eb, "A took it, for A");
      assert.equal(behaviour(A, HIDDEN), 0, "gone from A's room");
      assert.equal(behaviour(B, HIDDEN), G.CLIP_BEHAVIOR_ENERGY_TANK, "B's is still there");
      enter(p, "b", HIDDEN, ELSEWHERE);
      enter(p, "b", HIDDEN);
      assert.equal(behaviour(B, HIDDEN), shut, "B comes back: B's own, hidden again as the game does");
      p.done();
    },
  },
  {
    name: "Share tanks turned on mid-game: a tank found before stays the partner's to take, until a new link shares it (#67)",
    async run() {
      needRom();
      for (const relink of [false, true]) {
        const p = await linkedPair(OWN);
        enter(p, "a", TANK);
        take(p, "a", TANK);
        const rules = { ...OWN, shareTanks: 1 };
        p.a.rules = { ...rules }; // as the session does when the host changes one
        p.la.sendReliable({ t: "rules", rules });
        enter(p, "b", TANK);
        assert.equal(p.b.rules.shareTanks, 1, "the rule reached B");
        assert.ok(tankIn(p.b.game), "B has no credit for it, so B's is there");
        if (relink) {
          p.a.attach(p.la);
          p.b.attach(p.lb);
          p.run(60);
          assert.ok(!tankIn(p.b.game), "shared now: gone from B's room");
        } else take(p, "b", TANK);
        assert.deepEqual(missiles(p), [5, 5], `${relink ? "shared" : "B took it"}: each has it once`);
        p.done();
      }
    },
  },
  {
    name: "Share tanks turned off mid-game: the next tank is each player's own (#67)",
    async run() {
      needRom();
      const p = await linkedPair();
      enter(p, "a", TANK);
      enter(p, "b", TANK);
      p.a.rules = { ...OWN };
      p.la.sendReliable({ t: "rules", rules: OWN });
      p.run(5);
      take(p, "b", TANK);
      assert.ok(tankIn(p.a.game), "A's is still there");
      take(p, "a", TANK);
      assert.deepEqual(missiles(p), [5, 5]);
      p.done();
    },
  },
  {
    name: "Share tanks on: the tank leaves the partner's room as it leaves the finder's",
    async run() {
      needRom();
      const p = await linkedPair();
      enter(p, "a", TANK);
      enter(p, "b", TANK);
      p.a.game.write16(G.gSamusData + G.SD_X, TANK.x * 64 + 32);
      p.a.game.write16(G.gSamusData + G.SD_Y, (TANK.y + 1) * 64 - 1);
      let goneA = -1, goneB = -1;
      for (let f = 0; f < 900 && goneB < 0; f++) {
        p.step(f > 100 && f % 30 < 3 ? Key.A : 0);
        if (goneA < 0 && !tankIn(p.a.game)) goneA = f;
        if (goneB < 0 && !tankIn(p.b.game)) goneB = f;
      }
      assert.ok(goneA >= 0 && goneB >= 0, `gone from both (${goneA}, ${goneB})`);
      assert.ok(goneB - goneA <= 3, `within a few frames (${goneB - goneA})`);
      dismiss(p, "a");
      assert.deepEqual(missiles(p), [5, 5]);
      p.done();
    },
  },
  {
    name: "Share upgrades off: the Morph Ball and a statue's item stay in the partner's room, and each takes their own (#67)",
    async run() {
      needRom();
      const p = await linkedPair(OWN);
      const has = (g: Game, bit: number) => (equip(g).suit & bit) !== 0;
      const balls = (g: Game) => sprites(g).filter((s) => !s.secondary && s.id === G.PSPRITE_MORPH_BALL);
      p.run(10);
      for (const who of ["a", "b"] as const) {
        const g = p[who].game;
        if (who === "b") assert.ok(balls(g).length === 1 && !has(g, G.SMF_MORPH_BALL), "B's ball is still there, untaken");
        const [ball] = balls(g);
        g.write16(G.gSamusData + G.SD_X, ball.x * 64);
        g.write16(G.gSamusData + G.SD_Y, ball.y * 64);
        p.run(200);
        dismiss(p, who);
        assert.ok(has(g, G.SMF_MORPH_BALL), `${who} took it`);
        assert.equal(balls(g).length, 0, `gone from ${who}'s room`);
      }
      // Kraid's Speed Booster statue: its ball, in A's hands (set-up) as if just taken.
      const T: Place = { area: 1, room: 34, x: 0, y: 0 };
      const hand = (g: Game) => sprites(g).filter((s) => s.secondary && s.id === G.SSPRITE_CHOZO_BALL).length;
      enter(p, "a", T);
      enter(p, "b", T);
      assert.equal(hand(p.b.game), 1, "the statue holds its ball in B's room");
      const at = G.gEquipment + G.EQ_SUIT;
      p.a.game.write8(at, p.a.game.read8(at) | 2);
      p.run(60);
      assert.equal(hand(p.b.game), 1, "and still does when A has theirs");
      assert.ok(!has(p.b.game, 2), "B hasn't got it");
      p.done();
    },
  },
];
