// Rooms that lock until their enemies are dead (#65): all ten (bosses' aside). The game unlocks
// the doors inside the last enemy's death; a player whose own game never ran it has to get out
// too. That's forced here by losing the snapshots around the kill, as a bad connection can.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, G, sprites, playing, type Game } from "../lib.ts";
import { event, kill, setEvent } from "../fight.ts";

interface Room { name: string; area: number; room: number; event: number; ids: number[]; needs?: number[] }
const METROIDS = [G.PSPRITE_METROID, G.PSPRITE_FROZEN_METROID];
const ROOMS: Room[] = [
  { name: "the Long Beam's Dessgeega", area: 0, room: 9, event: G.EVENT_LONG_BEAM_DESSGEEGA_KILLED, ids: [G.PSPRITE_DESSGEEGA_AFTER_LONG_BEAM], needs: [G.EVENT_VIEWED_STATUE_ROOM] },
  { name: "the bugs", area: 0, room: 24, event: G.EVENT_BUGS_KILLED, ids: [G.PSPRITE_PARASITE_MULTIPLE] },
  { name: "Kraid's Baristutes", area: 1, room: 7, event: G.EVENT_KRAID_BARISTUTES_KILLED, ids: [G.PSPRITE_BARISTUTE_KRAID_UPPER, G.PSPRITE_BARISTUTE_KRAID_LOWER] },
  { name: "the caterpillars", area: 2, room: 42, event: G.EVENT_CATERPILLAR_KILLED, ids: [G.PSPRITE_IMAGO_LARVA_LEFT, G.PSPRITE_IMAGO_LARVA_RIGHT] },
  { name: "Metroids 1", area: 4, room: 14, event: G.EVENT_FIRST_METROID_ROOM_CLEARED, ids: METROIDS },
  { name: "Metroids 2", area: 4, room: 15, event: G.EVENT_SECOND_METROID_ROOM_CLEARED, ids: METROIDS },
  { name: "Metroids 3", area: 4, room: 1, event: G.EVENT_THIRD_METROID_ROOM_CLEARED, ids: METROIDS },
  { name: "Metroids 4", area: 4, room: 19, event: G.EVENT_FOURTH_METROID_ROOM_CLEARED, ids: METROIDS },
  { name: "Metroids 5", area: 4, room: 2, event: G.EVENT_FIFTH_METROID_ROOM_CLEARED, ids: METROIDS },
  { name: "Metroids 6", area: 4, room: 16, event: G.EVENT_SIXTH_METROID_ROOM_CLEARED, ids: METROIDS },
];

const locked = (g: Game) => g.read16(G.gHatchesState + G.HATCHES_LOCKED) !== 0;
const unlocking = (g: Game) => g.read8(G.gHatchesState + G.HATCHES_UNLOCKING) !== 0;
const here = (g: Game, r: Room) => playing(g) && g.read8(G.gCurrentArea) === r.area && g.read8(G.gCurrentRoom) === r.room;
const enemies = (g: Game, r: Room) => sprites(g).filter((s) => !s.secondary && r.ids.includes(s.id));

async function start(r: Room) {
  const p = await linkedPair();
  p.run(5);
  for (const g of [p.a.game, p.b.game]) {
    for (const o of [G.EQ_BEAMS, G.EQ_BEAMS_ON]) g.write8(G.gEquipment + o, G.BBF_LONG_BEAM | G.BBF_BOMBS); // (the bugs lock only once she has bombs)
    for (const o of [G.EQ_MAX_ENERGY, G.EQ_CUR_ENERGY]) g.write16(G.gEquipment + o, 999);
    for (const e of r.needs ?? []) setEvent(g, e);
  }
  return p;
}

const unlockTest = (r: Room): Test => ({
  name: `${r.name} (${r.area}:${r.room}): killed in the authority's game only, both players' doors unlock`,
  async run() {
    needRom();
    const p = await start(r);
    const [a, b] = [p.a.game, p.b.game];
    for (const g of [a, b]) if (!here(g, r)) warp(g, r.area, r.room, 0xff, () => p.step());
    for (let i = 0; i < 1800 && (p.a.together.held || p.b.together.held); i++) p.step();
    p.run(60);
    assert.equal(p.a.enemies.role, G.COOP_ROLE_AUTHORITY);
    for (const g of [a, b]) assert.ok(here(g, r) && locked(g) && !unlocking(g) && !event(g, r.event), "locked in");
    assert.ok(enemies(a, r).length > 0, "with its enemies");
    // B hears nothing of the room's enemies until they're dead and gone from A's.
    const { receiveSnapshot, applySnapshot } = p.b.enemies;
    p.b.enemies.receiveSnapshot = p.b.enemies.applySnapshot = () => {};
    for (let i = 0; i < 900 && !event(a, r.event); i++) {
      for (const s of enemies(a, r)) if (s.pose < G.SPRITE_POSE_DESTROYED) kill(a, s.slot); // (once: a caterpillar takes a while to die)
      p.step();
    }
    assert.ok(event(a, r.event), "A's file has the room cleared");
    p.run(10);
    p.b.enemies.receiveSnapshot = receiveSnapshot;
    p.b.enemies.applySnapshot = applySnapshot;
    p.run(120);
    assert.ok(event(b, r.event), "and B's");
    assert.deepEqual([unlocking(a), unlocking(b)], [true, true], "doors unlocked (authority, guest)");
    p.done();
  },
});

const lateTest: Test = {
  name: "a player who comes in after the partner cleared a Metroid room finds it empty and unlocked",
  async run() {
    needRom();
    const r = ROOMS.find((x) => x.name === "Metroids 1")!;
    const p = await start(r);
    const [a, b] = [p.a.game, p.b.game];
    warp(a, r.area, r.room, 0xff, () => p.step());
    p.run(60);
    if (here(b, r)) warp(b, 0, 4, 0xff, () => p.step());
    assert.ok(locked(a) && !here(b, r), "A is locked in, B elsewhere");
    for (const s of enemies(a, r)) kill(a, s.slot);
    p.run(120);
    assert.ok(unlocking(a) && event(b, r.event), "A cleared it, and B's file knows");
    warp(b, r.area, r.room, 0xff, () => p.step());
    p.run(120);
    assert.ok(here(b, r), "B comes in");
    assert.equal(enemies(b, r).length, 0, "no Metroid");
    assert.ok(!locked(b) || unlocking(b), "and no lock");
    p.done();
  },
};

export const tests: Test[] = [...ROOMS.map(unlockTest), lateTest];
