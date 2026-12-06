// The Ruins Test fought together, like a boss (D62, Tucker; module/bosses.c): in Chozodia's
// room 42, both in the Zero Suit. Entering brings the partner in; either of you turning from
// the statue starts it; the guest's symbol shots count (a shot at a shown symbol is a hit
// like any boss's); and either of you stepping into the reflection at the end sets both
// in place, and both get the Fully Powered Suit.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, G, sprites, Key, type Game } from "../lib.ts";
import { event } from "../fight.ts";
import { defaults } from "../../web/src/settings.ts";

const RUINS_TEST_POSE_CHECK_SAMUS_NOT_FACING_BACKGROUND = 0x4;
const RUINS_TEST_POSE_MOTIONLESS = 0x8;

const test = (g: Game) => sprites(g).find((s) => s.id === G.PSPRITE_RUINS_TEST && !s.secondary);
const reflection = (g: Game) => sprites(g).find((s) => s.id === G.SSPRITE_RUINS_TEST_SAMUS_REFLECTION_END && s.secondary);
const symbols = (g: Game) => g.read16(G.gSubSpriteData1 + G.SSD_HEALTH);
const samusPose = (g: Game) => g.read8(G.gSamusData + G.SD_POSE);
const samusX = (g: Game) => g.read16(G.gSamusData + G.SD_X);

/** Both in the Zero Suit, A walks in; B is brought in; both wait facing the statue. Boss
 *  aggro is off, so the authority's test sees only A: what B does reaches it through ours. */
async function atTheTest() {
  const p = await linkedPair({ ...defaults(), aggro: 0 });
  p.run(5);
  for (const g of [p.a.game, p.b.game]) g.write8(G.gEquipment + G.EQ_SUIT_TYPE, G.SUIT_SUITLESS);
  warp(p.a.game, 6, 42, 0xff, () => p.step());
  p.run(300);
  /** A frame, with both kept alive (the test's lightning finds a Samus standing still). */
  const step = (ka = 0, kb = 0) => {
    for (const g of [p.a.game, p.b.game]) g.write16(G.gEquipment + G.EQ_CUR_ENERGY, 999);
    p.step(ka, kb);
  };
  return { ...p, step };
}

/** The guest shoots each symbol as it shows, until the last. */
function shootSymbols(p: Awaited<ReturnType<typeof atTheTest>>, frames: number): void {
  const B = p.b.game;
  let shot = -99;
  for (let f = 0; f < frames && symbols(p.a.game) < 4; f++) {
    p.step();
    const t = test(B);
    if (!t) continue;
    const at = G.gSpriteData + t.slot * G.SPRITE_SIZE;
    if (!(B.read16(at + G.SP_STATUS) & G.SPRITE_STATUS_IGNORE_PROJECTILES) && t.health === 100 && f - shot > 10) {
      shot = f;
      B.write16(at + G.SP_HEALTH, 96); // a charged pistol shot, as the game's collision leaves it
      B.write8(at + G.SP_ISFT, 4);
    }
  }
}

/** The guest shoots every symbol; then one of you steps into the reflection, the other away. */
function ending(who: "a" | "b"): Test {
  return {
    name: who === "b"
      ? "the guest's symbol shots count; the guest stepping into the reflection gives both the suit"
      : "the authority stepping into the reflection sets the guest in place too, and both get the suit",
    async run() {
      needRom();
      const p = await atTheTest();
      const A = p.a.game, B = p.b.game;
      const [inside, away] = who === "b" ? [B, A] : [A, B];
      // The other walks off to the left (and starts it).
      for (let i = 0; i < 40; i++) who === "b" ? p.step(Key.Left, 0) : p.step(0, Key.Left);
      shootSymbols(p, 60 * 90);
      assert.equal(symbols(A), 4, "four symbols, all the guest's");
      for (let i = 0; i < 5; i++) p.step(); // the guest takes it with the next snapshot
      assert.equal(symbols(B), 4, "the guest's game follows");
      for (let i = 0; i < 900 && !reflection(inside); i++) p.step();
      const r = reflection(inside);
      assert.ok(r, "the reflection waits");
      assert.ok(Math.abs(samusX(away) - r.x * 64) > 64, "the other is away from it");
      for (let i = 0; i < 60; i++) {
        inside.write16(G.gSamusData + G.SD_X, Math.round(r.x * 64));
        p.step();
      }
      assert.equal(samusX(away), Math.round(r.x * 64), "the other is set in place too");
      for (let i = 0; i < 1200 && !(event(A, G.EVENT_FULLY_POWERED_SUIT_OBTAINED) && event(B, G.EVENT_FULLY_POWERED_SUIT_OBTAINED)); i++) p.step();
      p.run(600);
      for (const [n, g] of [["A", A], ["B", B]] as const) {
        assert.ok(event(g, G.EVENT_FULLY_POWERED_SUIT_OBTAINED), `${n}'s event`);
        assert.equal(g.read8(G.gEquipment + G.EQ_SUIT_TYPE), G.SUIT_FULLY_POWERED, `${n} has the suit`);
      }
      p.done();
    },
  };
}

export const tests: Test[] = [
  {
    name: "walking into the Ruins Test brings the partner in, and both face the statue",
    async run() {
      needRom();
      const p = await atTheTest();
      for (const g of [p.a.game, p.b.game]) {
        assert.deepEqual([g.read8(G.gCurrentArea), g.read8(G.gCurrentRoom)], [6, 42]);
        assert.equal(test(g)?.pose, RUINS_TEST_POSE_CHECK_SAMUS_NOT_FACING_BACKGROUND, "waiting for Samus to turn");
        assert.equal(samusPose(g), G.SPOSE_FACING_THE_BACKGROUND_SUITLESS);
      }
      assert.equal(p.a.enemies.role, G.COOP_ROLE_AUTHORITY);
      assert.equal(p.b.enemies.role, G.COOP_ROLE_GUEST, "one test, the authority's");
      p.done();
    },
  },
  {
    name: "the guest turning from the statue starts it, in both games",
    async run() {
      needRom();
      const p = await atTheTest();
      for (let i = 0; i < 20; i++) p.step(0, Key.Left);
      p.run(5);
      assert.equal(samusPose(p.a.game), G.SPOSE_FACING_THE_BACKGROUND_SUITLESS, "A hasn't moved");
      assert.ok(test(p.a.game)!.pose >= RUINS_TEST_POSE_MOTIONLESS, `started in A's game (pose ${test(p.a.game)!.pose})`);
      assert.ok(test(p.b.game)!.pose >= RUINS_TEST_POSE_MOTIONLESS, "and in B's");
      p.done();
    },
  },
  {
    name: "a Samus left facing the statue once it's free (the test saw the other) is let go",
    async run() {
      needRom();
      const p = await atTheTest();
      for (let i = 0; i < 20; i++) p.step(Key.Left);
      p.run(5);
      // B posed as the test poses Samus, and not let go: as if its game saw A when it freed her.
      const B = p.b.game;
      B.write8(G.gSamusData + G.SD_LAST_WALL_MID_AIR, 1);
      p.step();
      assert.equal(B.read8(G.gSamusData + G.SD_LAST_WALL_MID_AIR), 0, "free to turn");
      const x = samusX(B);
      for (let i = 0; i < 30; i++) p.step(0, Key.Left);
      assert.ok(samusX(B) < x, "and she walks");
      p.done();
    },
  },
  ending("b"),
  ending("a"),
];
