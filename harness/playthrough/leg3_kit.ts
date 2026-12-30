// Leg 3's set-up and shared bits: the equipment and story a normal run has just after Ridley,
// a segment's start (both warped, set-up only), reading Metroids and other sprites.
import { G, Key, playing, sprites, warp, type Game, type Sprite } from "../lib.ts";
import { Leg, setEvent, hasEvent } from "./leg.ts";
import { samus, roomKey, area, roomNo, doorsOf, doorTarget, hatches, romSym } from "./room.ts";
import type { Values } from "../../web/src/settings.ts";

export { G, Key, playing, sprites, samus, roomKey, hasEvent, setEvent };
export const K = Key;

/** After Ridley, a normal run: about half the tanks; the three unknown items (Plasma Beam,
 *  Space Jump, Gravity Suit) are owned but can't be used before the Fully Powered Suit. */
export const KIT = {
  energy: 699, missiles: 100, supers: 12, pbs: 6,
  beams: 0x9f, beamsOn: 0x97, // long, ice, wave, charge, bombs (plasma: unknown item)
  suit: 0xff, suitOn: 0xdb, // high jump, speed, screw, varia, ball, grip (space jump, gravity: unknown items)
};
/** Events by the decompilation's enum order, counted from ones the module exports. */
export const EV = {
  KRAID: G.EVENT_KRAID_KILLED, RIDLEY: G.EVENT_RIDLEY_KILLED, MB: G.EVENT_MOTHER_BRAIN_KILLED,
  ZEB1: G.EVENT_ZEBETITE_ONE_DESTROYED, ESCAPED: G.EVENT_ESCAPED_ZEBES,
  // FIRST, THIRD, FIFTH, SECOND, SIXTH, FOURTH then ZEBETITE_ONE (constants/event.h)
  M14: G.EVENT_ZEBETITE_ONE_DESTROYED - 6, M1: G.EVENT_ZEBETITE_ONE_DESTROYED - 5, M2: G.EVENT_ZEBETITE_ONE_DESTROYED - 4,
  M15: G.EVENT_ZEBETITE_ONE_DESTROYED - 3, M16: G.EVENT_ZEBETITE_ONE_DESTROYED - 2, M19: G.EVENT_ZEBETITE_ONE_DESTROYED - 1,
  KRAID_STATUE: G.EVENT_ZEBETITE_ONE_DESTROYED - 8, RIDLEY_STATUE: G.EVENT_ZEBETITE_ONE_DESTROYED - 7,
};

/** The story up to Ridley's death (constants/event.h, less what a run may skip). */
export function storyToRidley(g: Game): void {
  const first = G.EVENT_STATUE_LONG_BEAM_GRABBED;
  // The statues' items, abilities, bosses and doors on the way, in enum order up to Ridley.
  const upTo = G.EVENT_RIDLEY_KILLED;
  for (let e = first; e <= upTo; e++) setEvent(g, e);
  setEvent(g, G.EVENT_RIDLEY_KILLED + 5); // VIEWED_STATUE_ROOM
  setEvent(g, G.EVENT_ZIPLINES_ACTIVATED);
}

export function giveKit(g: Game): void {
  const q = G.gEquipment;
  g.write16(q + G.EQ_MAX_ENERGY, KIT.energy); g.write16(q + G.EQ_CUR_ENERGY, KIT.energy);
  g.write16(q + G.EQ_MAX_MISSILES, KIT.missiles); g.write16(q + G.EQ_CUR_MISSILES, KIT.missiles);
  g.write8(q + G.EQ_MAX_SUPERS, KIT.supers); g.write8(q + 10, KIT.supers);
  g.write8(q + G.EQ_MAX_PBS, KIT.pbs); g.write8(q + G.EQ_CUR_PBS, KIT.pbs);
  g.write8(q + G.EQ_BEAMS, KIT.beams); g.write8(q + G.EQ_BEAMS_ON, KIT.beamsOn);
  g.write8(q + G.EQ_SUIT, KIT.suit); g.write8(q + G.EQ_SUIT_ON, KIT.suitOn);
}

/** Set-up only: a pair with the kit and story, both in `room` by the door from `from`. */
export async function startAt(name: string, ar: number, room: number, from: number | null, events: number[] = [], seed = 1, rules: Partial<Values> = {}): Promise<Leg> {
  const leg = await Leg.start(name, { seed, rules });
  for (const g of [leg.A, leg.B]) { giveKit(g); storyToRidley(g); for (const e of events) setEvent(g, e); }
  const d = from === null ? undefined : doorsOf(leg.A, ar, room).find((x) => doorTarget(leg.A, ar, x)?.room === from);
  for (const g of [leg.A, leg.B]) if (roomKey(g) !== `${ar}:${room}`) warp(g, ar, room, d ? d.id : 0xff, () => leg.step());
  leg.until(() => playing(leg.A) && playing(leg.B) && !leg.p.a.together.held && !leg.p.b.together.held, 1800);
  leg.run(30);
  leg.note(`set-up: both in ${roomKey(leg.A)} at ${JSON.stringify(samus(leg.A))} ${JSON.stringify(samus(leg.B))}`);
  return leg;
}

export const energy = (g: Game) => g.read16(G.gEquipment + G.EQ_CUR_ENERGY);
export const missiles = (g: Game) => g.read16(G.gEquipment + G.EQ_CUR_MISSILES);
export const supers = (g: Game) => g.read8(G.gEquipment + 10);
export const pose = (g: Game) => g.read8(G.gSamusData + G.SD_POSE);
export const vy = (g: Game) => (g.read16(G.gSamusData + G.SD_Y_VELOCITY) << 16) >> 16;
export const vx = (g: Game) => (g.read16(G.gSamusData + G.SD_X_VELOCITY) << 16) >> 16;
export const cam = (g: Game) => ({ x: g.read16(G.gBg1XPosition) / 4, y: g.read16(G.gBg1YPosition) / 4 });
export const freezeOf = (g: Game, slot: number) => g.read8(G.gSpriteData + slot * G.SPRITE_SIZE + G.SP_FREEZE);
export const statusOf = (g: Game, slot: number) => g.read16(G.gSpriteData + slot * G.SPRITE_SIZE + G.SP_STATUS);
/** gEquipment.grabbedByMetroid: the byte after suitType. */
export const grabbed = (g: Game) => g.read8(G.gEquipment + G.EQ_SUIT_TYPE + 1) !== 0;

/** A frozen one has the next id (PSPRITE_FROZEN_METROID, constants/sprite.h). */
/** A Metroid holding on to this Samus. Read from the Metroid (pose 0x43, METROID_POSE_SAMUS_GRABBED),
 *  not only from the flag: in co-op the flag can be unset while one is on her. */
export const heldBy = (g: Game) => metroids(g).some((m) => m.pose === 0x43 && Math.abs(m.px - samus(g).x) < 8 && Math.abs(m.py - samus(g).y) < 50);
export interface Metroid extends Sprite { px: number; py: number; frozen: number }
export const metroids = (g: Game): Metroid[] => sprites(g)
  .filter((s) => !s.secondary && (s.id === G.PSPRITE_METROID || s.id === G.PSPRITE_METROID + 1) && s.pose !== 0x62)
  .map((s) => ({ ...s, px: s.x * 16, py: s.y * 16, frozen: freezeOf(g, s.slot) }));
/** Awake: past its spawning. */
export const awake = (m: Metroid) => m.pose >= 8;

/** Doors locked and not released. A released hatch keeps its `locked` field until it's shot
 *  (connection.c): what says it can be opened is gHatchesState.unlocking. */
export const locked = (g: Game) => g.read8(romSym("gHatchesState")) === 0 && hatches(g).some((h) => h.locked !== 0);
export { area, roomNo };
