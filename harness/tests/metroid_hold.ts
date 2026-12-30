// A Metroid and one of two players (#73, #74), in Tourian's 4:14, in both roles. It wakes for
// whoever has it on screen, takes hold of whoever it touches, and that player's own bombs get it
// off, in both games. Its way to Samus is its own; only its start is placed.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, G, Key, sprites, placeSamus, playing, type Game } from "../lib.ts";

const AREA = 4, ROOM = 14;
const HELD = 0x43, AWAKE = 8; // metroid.c: METROID_POSE_SAMUS_GRABBED, _MOVING_INIT
const NEAR = 10, FAR = 30; // block columns: with the Metroid (16) on screen, and off it
type Role = "authority" | "guest";

const at = (slot: number) => G.gSpriteData + slot * G.SPRITE_SIZE;
const metroid = (g: Game) => sprites(g).find((s) => s.id === G.PSPRITE_METROID && !s.secondary);
const held = (g: Game) => metroid(g)?.pose === HELD;
/** gEquipment.grabbedByMetroid, which slows her: the byte after suitType. */
const slowed = (g: Game) => g.read8(G.gEquipment + G.EQ_SUIT_TYPE + 1) !== 0;
const energy = (g: Game) => g.read16(G.gEquipment + G.EQ_CUR_ENERGY);
const samusX = (g: Game) => g.read16(G.gSamusData + G.SD_X) / 64;
const onScreen = (g: Game, x: number) => { const cam = g.read16(G.gBg1XPosition) / 64; return x > cam - 0.4 && x < cam + 15.4; }; // (an unborn one is 5 pixels to a side)

/** `who` under the Metroid, the other at `other`: by default far off, the Metroid off their screen. */
async function room(who: Role, delay = 0, other = FAR) {
  const p = await linkedPair(undefined, undefined, delay);
  p.run(5);
  const a = p.a.game, b = p.b.game, q = G.gEquipment;
  for (const g of [a, b]) {
    for (const o of [G.EQ_BEAMS, G.EQ_BEAMS_ON]) g.write8(q + o, G.BBF_BOMBS);
    for (const o of [G.EQ_SUIT, G.EQ_SUIT_ON]) g.write8(q + o, G.SMF_MORPH_BALL);
    for (const o of [G.EQ_MAX_ENERGY, G.EQ_CUR_ENERGY]) g.write16(q + o, 1299);
  }
  const here = (g: Game) => playing(g) && g.read8(G.gCurrentArea) === AREA && g.read8(G.gCurrentRoom) === ROOM;
  for (const g of [a, b]) if (!here(g)) warp(g, AREA, ROOM, 0xff, () => p.step());
  assert.equal(p.a.enemies.role, G.COOP_ROLE_AUTHORITY);
  const me = who === "guest" ? b : a, them = who === "guest" ? a : b;
  placeSamus(me, NEAR);
  placeSamus(them, other);
  /** Frames, with keys for `me`. */
  const step = (k = 0) => (who === "guest" ? p.step(0, k) : p.step(k, 0));
  const until = (f: () => boolean, max: number, keys: (i: number) => number = () => 0) => {
    for (let i = 0; i < max; i++) { if (f()) return i; step(keys(i)); }
    return -1;
  };
  return { p, a, b, me, them, step, until };
}

function wakeTest(who: Role): Test {
  return {
    name: `a Metroid wakes for the ${who} alone, off the other's screen`,
    async run() {
      needRom();
      const m = await room(who);
      m.until(() => false, 30);
      assert.ok(onScreen(m.me, 16.5) && !onScreen(m.them, 16.5), "on one player's screen only");
      const n = m.until(() => (metroid(m.a)?.pose ?? 0) >= AWAKE && (metroid(m.b)?.pose ?? 0) >= AWAKE, 600);
      assert.ok(n >= 0, `awake in both games (poses ${metroid(m.a)?.pose}, ${metroid(m.b)?.pose})`);
      m.p.done();
    },
  };
}

function bombTest(who: Role, delay = 0, together = false): Test {
  return {
    name: `a Metroid holds the ${who}${together ? " beside the other player" : " alone"}, and the ${who}'s own bombs get it off in both games${delay ? ` (${delay} frames apart)` : ""}`,
    async run() {
      needRom();
      const m = await room(who, delay, together ? NEAR + 3 : FAR);
      const { me, them } = m;
      m.until(() => (metroid(m.a)?.pose ?? 0) >= AWAKE, 600);
      m.a.write16(at(metroid(m.a)!.slot) + G.SP_X, samusX(me) * 64); // it starts over her
      let run = 0;
      const got = m.until(() => (run = held(m.a) && held(m.b) ? run + 1 : 0) >= 30, 900);
      assert.ok(got >= 0, `takes hold, for good, in both games (poses ${metroid(m.a)?.pose}, ${metroid(m.b)?.pose})`);
      assert.ok([m.a, m.b].every((g) => Math.abs(metroid(g)!.x - samusX(me)) < 1), "of her");
      assert.deepEqual([slowed(me), slowed(them)], [true, false], "slowing her, and not the other");
      const e0 = energy(me);
      let off = 0, bombs = 0;
      const n = m.until(() => (off = !slowed(me) && held(m.a) === held(m.b) && held(m.a) === slowed(them) ? off + 1 : 0) >= 12, 400, (i) => {
        if (i < 40) return i % 12 < 3 ? Key.Down : 0; // into the ball
        if (i % 14 === 0) { bombs++; return Key.B; }
        return 0;
      });
      assert.ok(n >= 0, `off in both games (${bombs} bombs, poses ${metroid(m.a)?.pose}, ${metroid(m.b)?.pose}, energy ${e0} to ${energy(me)})`);
      if (!together) assert.deepEqual([held(m.a), held(m.b), slowed(them)], [false, false, false], "nobody held"); // (beside her, it may go for the other next)
      m.p.done();
    },
  };
}

const goneTest: Test = {
  name: "a Metroid holding the guest lets go when they leave the room, and doesn't jump onto the authority",
  async run() {
    needRom();
    const m = await room("guest");
    assert.ok(m.until(() => held(m.a) && held(m.b), 1500) >= 0, "it holds the guest");
    warp(m.b, 0, 4, 0xff, () => m.p.step());
    m.p.run(5);
    const it = metroid(m.a)!;
    assert.notEqual(it.pose, HELD, "let go");
    assert.ok(Math.abs(it.x - samusX(m.a)) > 3, `not on the authority (${it.x} vs ${samusX(m.a)})`);
    assert.deepEqual([slowed(m.a), slowed(m.b)], [false, false], "nobody slowed");
    m.p.done();
  },
};

export const tests: Test[] = [
  wakeTest("authority"), wakeTest("guest"),
  bombTest("authority"), bombTest("guest"), bombTest("guest", 5),
  bombTest("authority", 0, true), bombTest("guest", 0, true),
  goneTest,
];
