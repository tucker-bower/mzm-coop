// Metroids shared while frozen too (#64). Freezing one changes its sprite's id (METROID to
// FROZEN_METROID, and back as it thaws), and only a frozen one takes missiles. In Tourian's
// first locked Metroid room (4:14), by real Ice Beam shots and missiles from each player:
// freezing it leaves its health alone, both players' missiles come off the one Metroid, and
// killing it opens the doors in both games, not before.
// Set-up writes: gear, where Samus stands, energy, and the Metroid held in front of the gun while it's
// free. Its health is only ever read.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, G, Key, sprites, placeSamus, playing, type Game } from "../lib.ts";
import { event } from "../fight.ts";

const ROOM = { area: 4, room: 14, event: G.EVENT_FIRST_METROID_ROOM_CLEARED };
const HEALTH = 200; // the game's 100, at 200% with a partner
const ICE = 2;
const AT = { a: 20, b: 21, door: 8 }; // block columns: in the open, and by the way on, to 4:15
const NEXT_ROOM = 15;

const at = (slot: number) => G.gSpriteData + slot * G.SPRITE_SIZE;
const metroid = (g: Game) => sprites(g).find((s) => !s.secondary && (s.id === G.PSPRITE_METROID || s.id === G.PSPRITE_FROZEN_METROID));
const alive = (g: Game) => (metroid(g)?.health ?? 0) > 0;
const frozen = (g: Game) => { const m = metroid(g); return !!m && g.read8(at(m.slot) + G.SP_FREEZE) > 0; };
const cleared = (g: Game) => event(g, ROOM.event);
/** (A released hatch keeps its lock field until it's shot: this is what lets a shot open it.) */
const unlocked = (g: Game) => g.read8(G.gHatchesState + G.HATCHES_UNLOCKING) !== 0;
const missiles = (g: Game) => g.read16(G.gEquipment + G.EQ_CUR_MISSILES);

async function inMetroidRoom(delay = 0) {
  const p = await linkedPair(undefined, undefined, delay);
  p.run(5);
  const a = p.a.game, b = p.b.game, q = G.gEquipment;
  for (const g of [a, b]) {
    g.write8(q + G.EQ_BEAMS, G.BBF_LONG_BEAM | ICE); g.write8(q + G.EQ_BEAMS_ON, G.BBF_LONG_BEAM | ICE);
    g.write8(q + G.EQ_SUIT, G.SMF_HIGH_JUMP); g.write8(q + G.EQ_SUIT_ON, G.SMF_HIGH_JUMP); // the way out is up
    g.write16(q + G.EQ_MAX_ENERGY, 999); g.write16(q + G.EQ_MAX_MISSILES, 200); g.write16(q + G.EQ_CUR_MISSILES, 200);
  }
  const here = (g: Game) => playing(g) && g.read8(G.gCurrentArea) === ROOM.area && g.read8(G.gCurrentRoom) === ROOM.room;
  for (const g of [a, b]) if (!here(g)) warp(g, ROOM.area, ROOM.room, 0xff, () => p.step());
  p.run(30);
  /** Frames either game had the room cleared with its Metroid still alive. */
  const early = { a: 0, b: 0 };
  let front: Game | null = null;
  const step = (ka = 0, kb = 0) => {
    if (front) hold(front);
    for (const g of [a, b]) { g.write16(q + G.EQ_CUR_ENERGY, 999); g.write8(G.gSamusData + G.SD_INVINCIBLE, 30); }
    p.step(ka, kb);
    if (cleared(a) && alive(a)) early.a++;
    if (cleared(b) && alive(b)) early.b++;
  };
  /** The authority's Metroid 3.5 blocks to the right of a player, at gun height, unless it's
   *  frozen. (Left alone it would latch on.) `front`: the player it's held in front of. */
  const hold = (g: Game) => {
    const m = metroid(a);
    if (!m || frozen(a)) return;
    a.write16(at(m.slot) + G.SP_X, g.read16(G.gSamusData + G.SD_X) + 224);
    a.write16(at(m.slot) + G.SP_Y, g.read16(G.gSamusData + G.SD_Y) - 88);
  };
  assert.equal(p.a.enemies.role, G.COOP_ROLE_AUTHORITY);
  assert.equal(p.b.enemies.role, G.COOP_ROLE_GUEST);
  placeSamus(a, AT.a);
  placeSamus(b, AT.b);
  const awake = () => { const m = metroid(a); return !!m && m.pose >= 8 && m.pose < G.SPRITE_POSE_DESTROYED; };
  for (let i = 0; i < 900 && !awake(); i++) step();
  assert.ok(awake(), "the Metroid is out");
  assert.equal(metroid(a)!.health, HEALTH, "at the setting's health");
  front = a;
  for (let i = 0; i < 4; i++) step(Key.Right, Key.Right); // both face it
  for (let i = 0; i < 10; i++) step();
  const keys = (who: Game, k: number): [number, number] => (who === a ? [k, 0] : [0, k]);
  /** A real Ice Beam from `who`, until it's frozen in both games. */
  const freeze = (who: Game) => {
    front = who;
    for (let i = 0; i < 300 && !(frozen(a) && frozen(b)); i++) {
      step(...keys(who, !frozen(who) && i % 12 < 2 ? Key.B : 0));
    }
    assert.ok(frozen(a) && frozen(b), `an Ice Beam freezes it in both games (${JSON.stringify([metroid(a), metroid(b), frozen(a), frozen(b), alive(who)])})`);
  };
  const thaw = () => {
    for (let i = 0; i < 400 && (frozen(a) || frozen(b)); i++) step();
    assert.ok(!frozen(a) && !frozen(b), "it thaws in both");
    for (let i = 0; i < 5; i++) step();
  };
  /** One missile from `who`, and time for it to land and be known in both. */
  const missile = (who: Game) => {
    const had = missiles(who);
    for (let i = 0; i < 40; i++) step(...keys(who, i < 24 ? Key.R | (i >= 4 && i < 6 ? Key.B : 0) : 0));
    assert.equal(missiles(who), had - 1, "one missile fired");
  };
  return { p, a, b, early, step, freeze, thaw, missile, free: () => { front = null; } };
}

function thawTest(who: "authority" | "guest"): Test {
  return {
    name: `a Metroid frozen and thawed four times by the ${who}'s Ice Beam keeps its health in both games`,
    async run() {
      needRom();
      const m = await inMetroidRoom();
      const seen: string[] = [];
      for (let n = 0; n < 4; n++) {
        m.freeze(who === "guest" ? m.b : m.a);
        seen.push(`${metroid(m.a)!.health}/${metroid(m.b)!.health}`);
        m.thaw();
        seen.push(`${metroid(m.a)!.health}/${metroid(m.b)!.health}`);
      }
      assert.equal(seen.join(" "), Array(8).fill(`${HEALTH}/${HEALTH}`).join(" "), "health (authority/guest), frozen then thawed");
      m.p.done();
    },
  };
}

/** By buttons, over and over: to the left door, shoot its hatch from a jump, and jump through. */
function leaving(g: Game, i: number): number {
  if (g.read8(G.gCurrentRoom) !== ROOM.room) return 0;
  const t = i % 300, x = g.read16(G.gSamusData + G.SD_X) / 64;
  if (t < 80) return x > 8.4 ? Key.Left : x < 7.9 ? Key.Right : 0;
  if (t < 84) return Key.Left;
  if (t < 200) return (t % 60 < 30 ? Key.A : 0) | (t % 6 < 2 ? Key.B : 0);
  return Key.Left | (t % 50 < 30 ? Key.A : 0);
}

function killTest(who: "authority" | "guest" | "both", delay = 0): Test {
  return {
    name: `a frozen Metroid killed by missiles from ${who === "both" ? "both players" : `the ${who} alone`} is dead in both games, and both walk out${delay ? ` (${delay} frames apart)` : ""}`,
    async run() {
      needRom();
      const m = await inMetroidRoom(delay);
      const { a, b } = m;
      const turns = who === "both" ? [a, b] : [who === "guest" ? b : a];
      for (const g of turns) {
        m.freeze(g);
        const before = metroid(a)!.health;
        m.missile(g);
        const [ha, hb] = [metroid(a)!.health, metroid(b)!.health];
        assert.ok(ha < before, `the missile counts in the authority's game (${before} to ${ha})`);
        assert.equal(hb, ha, "and the same in the guest's");
      }
      for (const g of [a, b]) assert.ok(!cleared(g) && !unlocked(g), "still locked");
      for (let n = 0; n < 20 && alive(a) && alive(b); n++) {
        const g = turns[n % turns.length];
        if (!frozen(g)) m.freeze(g);
        m.missile(g);
      }
      m.free();
      for (let i = 0; i < 300; i++) m.step();
      for (const [n, g] of [["authority", a], ["guest", b]] as const) {
        assert.ok(!metroid(g), `gone from the ${n}'s game (${JSON.stringify(metroid(g))})`);
        assert.ok(cleared(g), `the ${n}'s file has the room cleared`);
        assert.ok(unlocked(g), `the ${n}'s doors unlocked`);
      }
      assert.deepEqual(m.early, { a: 0, b: 0 }, "frames a game had the room cleared with its Metroid alive");
      for (const g of [a, b]) placeSamus(g, AT.door);
      const out = (g: Game) => g.read8(G.gCurrentRoom) === NEXT_ROOM;
      for (let i = 0; i < 1500 && !(out(a) && out(b)); i++) m.step(leaving(a, i), leaving(b, i));
      assert.deepEqual([out(a), out(b)], [true, true], "through the door (authority, guest)");
      m.p.done();
    },
  };
}

export const tests: Test[] = [
  thawTest("authority"),
  thawTest("guest"),
  killTest("authority"),
  killTest("guest"),
  killTest("both"),
  killTest("guest", 5),
];
