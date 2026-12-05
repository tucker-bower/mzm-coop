// Shared bosses (M6, docs/design/shared-bosses.md): both games run their own boss, and
// its health is one pool. A's hits come off B's boss and B's off A's; a kill in one game
// kills it in the other, which plays its own death and sets its own "killed" event.
//
// A's hits are made by lowering its boss's health in memory: that's all the module sees
// of a hit (a drop it didn't cause), and boss rooms need set-up we can't script yet. B's
// side is the game's own: our command and the boss's AI.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, placeSamus, G, Key, sprites, type Game } from "../lib.ts";

interface Fight {
  name: string;
  area: number;
  room: number;
  /** The sprite whose health a real shot lowers. */
  id: number;
  secondary: boolean;
  /** The event its death sets, if it sets one by itself. */
  event?: number;
  /** Samus beside it first (block columns from it): sprites off screen don't run. */
  near?: number;
  /** Starting the fight: keys held for some frames (it ignores shots before). */
  start?: { keys: number; frames: number };
  /** Whether B's boss is dead or dying, when it sets no event of its own. By default: the
   *  game has removed the sprite (health 0 alone is only what our command wrote). */
  dead?: (g: Game) => boolean;
}

const pose = (g: Game, id: number) => sprites(g).find((s) => s.id === id && !s.secondary)?.pose ?? -1;

const FIGHTS: Fight[] = [
  { name: "Kraid", area: 1, room: 30, id: G.PSPRITE_KRAID, secondary: false, event: G.EVENT_KRAID_KILLED },
  // Imago's event waits for its Super Missile tank to be taken (ImagoSetEvent), and its
  // dying flight for Samus: dying is its own AI moving it on from the pose the kill set.
  { name: "Imago", area: 3, room: 19, id: G.PSPRITE_IMAGO, secondary: false,
    start: { keys: Key.Left, frames: 420 }, dead: (g) => pose(g, G.PSPRITE_IMAGO) > G.SPRITE_POSE_DESTROYED },
  { name: "a cocoon vine", area: 2, room: 34, id: G.SSPRITE_IMAGO_COCOON_VINE, secondary: true },
  // Mecha Ridley's first phase: the cover over its core (the part with health). Breaking it
  // exposes the core, which is its body's own health, shared as Kraid's is.
  { name: "Mecha Ridley's cover", area: 6, room: 72, id: G.SSPRITE_MECHA_RIDLEY_PART, secondary: true,
    dead: (g) => sprites(g).some((s) => s.id === G.PSPRITE_MECHA_RIDLEY && !s.secondary &&
      !(g.read16(G.gSpriteData + s.slot * G.SPRITE_SIZE + G.SP_STATUS) & G.SPRITE_STATUS_IGNORE_PROJECTILES)) },
  // One sprite is Zebetites one and three in turn: breaking the first sets its event and
  // re-spawns the sprite as the third.
  { name: "a Zebetite", area: 4, room: 4, id: G.PSPRITE_ZEBETITE_ONE_AND_THREE, secondary: false, near: -3,
    event: G.EVENT_ZEBETITE_ONE_DESTROYED },
];

/** The one a shot lowers: of the fight's sprites, the one with the most health. */
const target = (g: Game, f: Fight) =>
  sprites(g).filter((s) => s.id === f.id && s.secondary === f.secondary && s.health > 1).sort((x, y) => y.health - x.health)[0];
const healthAt = (g: Game, slot: number) => g.read16(G.gSpriteData + slot * G.SPRITE_SIZE + G.SP_HEALTH);
const exists = (g: Game, slot: number) => (g.read16(G.gSpriteData + slot * G.SPRITE_SIZE + G.SP_STATUS) & 1) === 1;
const event = (g: Game, e: number) => ((g.read32(G.gEventsTriggered + (e >> 5) * 4) >>> (e & 31)) & 1) === 1;
/** A hit, as the module sees one: the health drops by `n` in a frame. */
const hit = (g: Game, slot: number, n: number) => g.write16(G.gSpriteData + slot * G.SPRITE_SIZE + G.SP_HEALTH, Math.max(0, healthAt(g, slot) - n));

/** Both players in the fight's room, on the same frame of it (B takes A's state). */
async function inFight(f: Fight) {
  const p = await linkedPair();
  warp(p.a.game, f.area, f.room, 0xff, () => p.step());
  p.run(90);
  if (f.near !== undefined) {
    const it = sprites(p.a.game).find((s) => s.id === f.id && s.secondary === f.secondary)!;
    placeSamus(p.a.game, Math.floor(it.x) + f.near);
    p.run(60);
  }
  if (f.start) p.run(f.start.frames, f.start.keys);
  p.b.game.loadState(p.a.game.saveState());
  p.run(10);
  const t = target(p.a.game, f);
  assert.ok(t, `${f.name} is in ${f.area}:${f.room}`);
  assert.notEqual(p.a.enemies.role, G.COOP_ROLE_ALONE, "together");
  return { ...p, slot: t.slot };
}

function fightTest(f: Fight): Test {
  return {
    name: `${f.name}: one health pool, and a kill in one game kills it in both`,
    async run() {
      needRom();
      const { a, b, step, run, done, slot } = await inFight(f);
      const start = healthAt(b.game, slot);
      assert.equal(healthAt(a.game, slot), start, "the same health to begin with");
      // A hits it: it comes off B's, once.
      hit(a.game, slot, 3);
      run(6);
      assert.equal(healthAt(b.game, slot), start - 3, "A's hit came off B's");
      assert.equal(healthAt(a.game, slot), start - 3, "and wasn't sent back to A");
      // B hits it, and both hit it in the same frame: every hit counts once, in both.
      hit(b.game, slot, 2);
      run(6);
      hit(a.game, slot, 1);
      hit(b.game, slot, 1);
      run(6);
      assert.equal(healthAt(a.game, slot), start - 7, "A has every hit");
      assert.equal(healthAt(b.game, slot), start - 7, "B has every hit");
      // A finishes it: B's dies too, its own way.
      hit(a.game, slot, 0xffff);
      let killed = false;
      for (let i = 0; i < 2400 && !killed; i++) {
        step();
        killed = f.event !== undefined ? event(b.game, f.event)
          : f.dead ? f.dead(b.game) : !exists(b.game, slot);
      }
      const poses = (g: Game = b.game) => sprites(g).filter((x) => !x.secondary).map((x) => `${x.id}:${x.pose.toString(16)}`).join(" ");
      assert.ok(killed, `${f.event !== undefined ? `B's game set ${f.name}'s killed event` : `B's ${f.name} died`} (B: ${poses()}; A: ${poses(a.game)})`);
      done();
    },
  };
}

export const tests: Test[] = [
  ...FIGHTS.map(fightTest),
  {
    name: "bosses: coming back in, your boss catches up with the partner's on their next hit",
    async run() {
      needRom();
      const f = FIGHTS[0];
      const p = await linkedPair();
      // A goes in to Kraid, which brings B (together.ts); B leaves, and A fights on alone.
      // (Or B was busy when A came in, and came later.)
      warp(p.a.game, f.area, f.room, 0xff, () => p.step());
      p.run(90);
      warp(p.b.game, 0, 4, 0xff, () => p.step());
      p.run(30);
      const slot = target(p.a.game, f)!.slot;
      const full = healthAt(p.a.game, slot);
      const bossIn = p.b.enemies.stats.bossIn;
      hit(p.a.game, slot, 100);
      p.run(5);
      assert.equal(p.b.enemies.stats.bossIn, bossIn, "apart: nothing sent");
      // B walks back in to a fresh Kraid of their own.
      warp(p.b.game, f.area, f.room, 0xff, () => p.step());
      p.run(90);
      assert.notEqual(p.b.enemies.role, G.COOP_ROLE_ALONE, "together");
      assert.equal(healthAt(p.b.game, slot), full, "B's Kraid is fresh");
      hit(p.a.game, slot, 1);
      p.run(6);
      assert.equal(healthAt(p.b.game, slot), full - 101, "B's Kraid took A's lower health");
      assert.equal(healthAt(p.a.game, slot), full - 101, "A's is as it was");
      assert.equal(p.a.together.stats.pulls + p.b.together.stats.pulls, 1, "coming back in pulls no one");
      p.done();
    },
  },
  {
    name: "bosses: apart, nothing is shared",
    async run() {
      needRom();
      const f = FIGHTS[0];
      const p = await linkedPair();
      warp(p.a.game, f.area, f.room, 0xff, () => p.step());
      p.run(90);
      const st = p.a.game.saveState();
      p.b.game.loadState(st);
      warp(p.b.game, 0, 4, 0xff, () => p.step()); // B leaves for Brinstar
      p.run(10);
      const t = target(p.a.game, f)!;
      const before = healthAt(p.a.game, t.slot);
      hit(p.a.game, t.slot, 5);
      p.run(6);
      assert.equal(p.a.enemies.role, G.COOP_ROLE_ALONE);
      assert.equal(p.b.enemies.stats.bossIn, 0, "nothing sent");
      assert.equal(healthAt(p.a.game, t.slot), before - 5);
      p.done();
    },
  },
];
