// Chozo statues, as the navigator needs them. A hint statue that hasn't been used stands in the
// way: a player rolls into its hand as a ball, watches the hint, and it sits down and can be
// climbed over. (Statues with an item sit from the start: their ball is shot open and touched.)
import { G, type Game } from "../lib.ts";
import type { Terrain } from "./room.ts";

const SSPRITE_CHOZO_STATUE_PART = G.SSPRITE_CHOZO_BALL + 1; // the next in the game's enum
const PART_ARM = 0;
/** ChozoStatuePartPose: an arm waiting to grab a ball for a hint. */
const ARM_WAITS_FOR_HINT = 0x9;
/** The same, for a refill. */
const ARM_WAITS_TO_REFILL = 0x25;
export const SPOSE_GRABBED = 32;

export interface HintStatue {
  /** Where a ball must sit for the statue to take it (pixels, feet). */
  hand: { x: number; y: number };
  /** The solid blocks that go when it sits. */
  body: { x: number; y: number }[];
}

/** The room's hint statue still standing, if any (its arm waits for a ball). */
export function hintStatue(g: Game, t: Terrain): HintStatue | null {
  for (let s = 0; s < G.SPRITE_SLOTS; s++) {
    const a = G.gSpriteData + s * G.SPRITE_SIZE;
    if (!(g.read16(a + G.SP_STATUS) & 1)) continue;
    if (!(g.read8(a + G.SP_PROPERTIES) & G.SP_PROPS_SECONDARY)) continue;
    if (g.read8(a + G.SP_ID) !== SSPRITE_CHOZO_STATUE_PART || g.read8(a + G.SP_ROOM_SLOT) !== PART_ARM || g.read8(a + G.SP_POSE) !== ARM_WAITS_FOR_HINT) continue;
    const flip = (g.read16(a + G.SP_STATUS) & 0x40) !== 0, f = flip ? 1 : -1;
    const ax = g.read16(a + G.SP_X), ay = g.read16(a + G.SP_Y);
    const hx = ax + f * 56, hy = ay - 17;
    const bx = hx >> 6, by = hy >> 6; // the ball's block; the hand's is under it
    const cells: { x: number; y: number }[] = [];
    // the body: hand, two beside it, and the column behind (ChozoStatueStandingChangeClipdata)
    for (const [dx, dy] of [[0, 1], [1, 1], [1, -1], [2, 3], [2, 2], [2, 1], [2, 0], [2, -1]]) {
      const x = bx - f * dx, y = by + dy;
      if (t.solid(x, y)) cells.push({ x, y });
    }
    return { hand: { x: hx / 4, y: hy / 4 }, body: cells };
  }
  return null;
}

/** Where a ball must rest (still) for a used statue to refill energy and ammo, or null: the arm of a
 *  statue whose item or hint was taken waits for it. */
export function refillHand(g: Game): { x: number; y: number } | null {
  for (let s = 0; s < G.SPRITE_SLOTS; s++) {
    const a = G.gSpriteData + s * G.SPRITE_SIZE;
    if (!(g.read16(a + G.SP_STATUS) & 1) || !(g.read8(a + G.SP_PROPERTIES) & G.SP_PROPS_SECONDARY)) continue;
    if (g.read8(a + G.SP_ID) !== SSPRITE_CHOZO_STATUE_PART || g.read8(a + G.SP_ROOM_SLOT) !== PART_ARM || g.read8(a + G.SP_POSE) !== ARM_WAITS_TO_REFILL) continue;
    return { x: (g.read16(a + G.SP_X) + ((g.read16(a + G.SP_STATUS) & 0x40) ? 56 : -56)) / 4, y: (g.read16(a + G.SP_Y) - 17) / 4 };
  }
  return null;
}

/** An item statue's ball, still closed (shoot it) or open (touch it). */
export function chozoBall(g: Game): { x: number; y: number; closed: boolean } | null {
  for (let s = 0; s < G.SPRITE_SLOTS; s++) {
    const a = G.gSpriteData + s * G.SPRITE_SIZE;
    if (!(g.read16(a + G.SP_STATUS) & 1) || !(g.read8(a + G.SP_PROPERTIES) & G.SP_PROPS_SECONDARY)) continue;
    if (g.read8(a + G.SP_ID) !== G.SSPRITE_CHOZO_BALL) continue;
    return { x: g.read16(a + G.SP_X) / 4, y: g.read16(a + G.SP_Y) / 4, closed: g.read8(a + G.SP_SAMUS_COLLISION) === 1 };
  }
  return null;
}
