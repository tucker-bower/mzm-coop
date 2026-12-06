// Shared-boss fights for the tests (bosses.ts, late_bosses.ts): putting both players in a
// boss's room on the same frame of the fight, and the test every boss gets (D36).
//
// Hits are made by lowering a boss's health in memory: that's all the module sees of a
// hit (a drop the snapshot didn't make).
import assert from "node:assert/strict";
import type { Test } from "./test.ts";
import { needRom, linkedPair, warp, placeSamus, G, sprites, type Game } from "./lib.ts";
import { defaults, type Values } from "../web/src/settings.ts";

export interface Fight {
  name: string;
  area: number;
  room: number;
  /** The sprite whose health a real shot lowers. */
  id: number;
  secondary: boolean;
  /** The event its death sets, if it sets one by itself. */
  event?: number;
  /** Set-up in the authority's file before going in: the story events the boss waits on. */
  prep?: (g: Game) => void;
  /** Samus beside it first (block columns from it): sprites off screen don't run. */
  near?: number;
  /** The (primary) sprite `near` counts from, if not this one: one that isn't out yet. */
  around?: number;
  /** Starting the fight some other way, frame by frame, in the authority's game. */
  begin?: (g: Game, step: () => void) => void;
  /** Starting the fight: keys held for some frames (it ignores shots before). */
  start?: { keys: number; frames: number };
  /** Whether a game's boss is dead or dying, when it sets no event of its own. By default:
   *  the game has removed the sprite. */
  dead?: (g: Game) => boolean;
}

export const pose = (g: Game, id: number) => sprites(g).find((s) => s.id === id && !s.secondary)?.pose ?? -1;



/** The one a shot lowers: of the fight's sprites, the one with the most health. */
export const target = (g: Game, f: Fight) =>
  sprites(g).filter((s) => s.id === f.id && s.secondary === f.secondary && s.health > 1).sort((x, y) => y.health - x.health)[0];
export const healthAt = (g: Game, slot: number) => g.read16(G.gSpriteData + slot * G.SPRITE_SIZE + G.SP_HEALTH);
export const exists = (g: Game, slot: number) => (g.read16(G.gSpriteData + slot * G.SPRITE_SIZE + G.SP_STATUS) & 1) === 1;
/** Sets a story event in a game's file (test set-up). */
export const setEvent = (g: Game, e: number) =>
  g.write32(G.gEventsTriggered + (e >> 5) * 4, g.read32(G.gEventsTriggered + (e >> 5) * 4) | (1 << (e & 31)));
export const event = (g: Game, e: number) => ((g.read32(G.gEventsTriggered + (e >> 5) * 4) >>> (e & 31)) & 1) === 1;
/** A hit, as the module sees one: the health drops by `n` in a frame. */
export const hit = (g: Game, slot: number, n: number) => g.write16(G.gSpriteData + slot * G.SPRITE_SIZE + G.SP_HEALTH, Math.max(0, healthAt(g, slot) - n));
/** A kill, as the game's own ProjectileDealDamage makes one. */
export function kill(g: Game, slot: number): void {
  const at = G.gSpriteData + slot * G.SPRITE_SIZE;
  g.write16(at + G.SP_HEALTH, 0);
  g.write8(at + G.SP_PROPS, g.read8(at + G.SP_PROPS) | G.SP_PROPS_DESTROYED);
  g.write8(at + G.SP_POSE, G.SPRITE_POSE_DESTROYED);
  g.write8(at + G.SP_FREEZE, 0);
}
export const energy = (g: Game) => g.read16(G.gEquipment + G.EQ_CUR_ENERGY);
export const tableHealth = (g: Game, id: number) => g.read16(G.sPrimarySpriteStats + id * G.SPRITE_STATS_ROW);
export const state32 = (g: Game, off: number) => g.read32(G.COOP_STATE + off);

/** Both players in the fight's room, on the same frame of it (B takes A's state). */
export async function inFight(f: Fight, rules: Values = defaults()) {
  const p = await linkedPair(rules);
  p.run(5); // the link settles: enemy health is for two from here
  // The story so far, in both files (the world is shared, D43).
  f.prep?.(p.a.game);
  f.prep?.(p.b.game);
  warp(p.a.game, f.area, f.room, 0xff, () => p.step());
  p.run(90);
  // B is brought in (D35), and a scene on the way in plays for both: past it.
  for (let i = 0; i < 1800 && (p.a.together.held || p.b.together.held); i++) p.step();
  if (f.near !== undefined) {
    const it = sprites(p.a.game).find((s) => (f.around !== undefined ? s.id === f.around && !s.secondary : s.id === f.id && s.secondary === f.secondary))!;
    placeSamus(p.a.game, Math.floor(it.x) + f.near);
    p.run(60);
  }
  f.begin?.(p.a.game, () => p.step());
  if (f.start) p.run(f.start.frames, f.start.keys);
  p.b.game.loadState(p.a.game.saveState());
  p.run(10);
  const t = target(p.a.game, f);
  assert.ok(t, `${f.name} is in ${f.area}:${f.room}`);
  const [auth, guest] = p.a.enemies.role === G.COOP_ROLE_AUTHORITY ? [p.a, p.b] : [p.b, p.a];
  assert.equal(auth.enemies.role, G.COOP_ROLE_AUTHORITY, "one runs the fight");
  assert.equal(guest.enemies.role, G.COOP_ROLE_GUEST, "the other takes it");
  return { ...p, auth, guest, slot: t.slot };
}

export function fightTest(f: Fight): Test {
  return {
    name: `${f.name}: one boss; the guest's hits come off it, and a kill kills it in both games`,
    async run() {
      needRom();
      const { auth, guest, step, run, done, slot } = await inFight(f);
      const A = auth.game, B = guest.game;
      const start = healthAt(A, slot);
      assert.equal(healthAt(B, slot), start, "the guest's is the authority's");
      // The guest hits it: it comes off the one boss, once.
      hit(B, slot, 3);
      run(6);
      assert.equal(healthAt(A, slot), start - 3, "the guest's hit came off the boss");
      assert.equal(healthAt(B, slot), start - 3, "and the guest's game shows it, once");
      // The authority hits it, and both in the same frame.
      hit(A, slot, 2);
      run(6);
      hit(A, slot, 1);
      hit(B, slot, 1);
      run(6);
      assert.equal(healthAt(A, slot), start - 7, "every hit, once");
      assert.equal(healthAt(B, slot), start - 7, "the guest's follows");
      // The guest finishes it: it dies in both games, each its own way.
      hit(B, slot, 0xffff);
      const dead = (g: Game) => f.event !== undefined ? event(g, f.event) : f.dead ? f.dead(g) : !exists(g, slot);
      let a = false, b = false;
      for (let i = 0; i < 2400 && !(a && b); i++) {
        step();
        a ||= dead(A);
        b ||= dead(B);
      }
      const poses = (g: Game) => sprites(g).filter((x) => !x.secondary).map((x) => `${x.id}:${x.pose.toString(16)}`).join(" ");
      assert.ok(a, `the authority's ${f.name} died (${poses(A)})`);
      assert.ok(b, `the guest's ${f.name} died too, in its own game (${poses(B)})`);
      done();
    },
  };
}

