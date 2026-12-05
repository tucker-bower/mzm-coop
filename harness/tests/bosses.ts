// Shared bosses (M6, D36, docs/design/shared-bosses.md): one boss, fought together. The
// authority's game runs it; the guest's takes its sprites and the fight's state each frame
// and runs the same fight. The guest's hits come off the one boss; a kill kills it in both
// games, and each plays its death and sets its event. The boss goes for one Samus at a
// time and switches ("Boss aggro"); its health is "Enemy health" times the players.
//
// Hits are made by lowering a boss's health in memory: that's all the module sees of a
// hit (a drop the snapshot didn't make), and boss rooms need set-up we can't script yet.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, placeSamus, core, coopRom, G, Key, sprites, type Game } from "../lib.ts";
import { CoopHost } from "../../web/src/link/host.ts";
import { defaults, applyLevel, type Values } from "../../web/src/settings.ts";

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
  /** Whether a game's boss is dead or dying, when it sets no event of its own. By default:
   *  the game has removed the sprite. */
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
  // exposes the core.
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
/** A kill, as the game's own ProjectileDealDamage makes one. */
function kill(g: Game, slot: number): void {
  const at = G.gSpriteData + slot * G.SPRITE_SIZE;
  g.write16(at + G.SP_HEALTH, 0);
  g.write8(at + G.SP_PROPS, g.read8(at + G.SP_PROPS) | G.SP_PROPS_DESTROYED);
  g.write8(at + G.SP_POSE, G.SPRITE_POSE_DESTROYED);
  g.write8(at + G.SP_FREEZE, 0);
}
const energy = (g: Game) => g.read16(G.gEquipment + G.EQ_CUR_ENERGY);
const tableHealth = (g: Game, id: number) => g.read16(G.sPrimarySpriteStats + id * G.SPRITE_STATS_ROW);
const state32 = (g: Game, off: number) => g.read32(G.COOP_STATE + off);

/** Both players in the fight's room, on the same frame of it (B takes A's state). */
async function inFight(f: Fight, rules: Values = defaults()) {
  const p = await linkedPair(rules);
  p.run(5); // the link settles: enemy health is for two from here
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
  const [auth, guest] = p.a.enemies.role === G.COOP_ROLE_AUTHORITY ? [p.a, p.b] : [p.b, p.a];
  assert.equal(auth.enemies.role, G.COOP_ROLE_AUTHORITY, "one runs the fight");
  assert.equal(guest.enemies.role, G.COOP_ROLE_GUEST, "the other takes it");
  return { ...p, auth, guest, slot: t.slot };
}

function fightTest(f: Fight): Test {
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

export const tests: Test[] = [
  ...FIGHTS.map(fightTest),
  {
    name: "the authority's kill kills the guest's boss too, which plays its own death (Kraid, a Zebetite)",
    async run() {
      needRom();
      for (const f of [FIGHTS[0], FIGHTS[4]]) {
        const { auth, guest, step, done, slot } = await inFight(f);
        kill(auth.game, slot);
        let b = false;
        for (let i = 0; i < 2400 && !b; i++) {
          step();
          b = event(guest.game, f.event!);
        }
        assert.ok(event(auth.game, f.event!), `${f.name}: the authority's event`);
        assert.ok(b, `${f.name}: the guest's game set its own event`);
        done();
      }
    },
  },
  {
    name: "the guest's game runs the same fight, a frame behind",
    async run() {
      needRom();
      const { auth, guest, step, done } = await inFight(FIGHTS[0]);
      const view = (g: Game) => sprites(g).filter((s) => s.id === G.PSPRITE_KRAID || s.secondary)
        .map((s) => [s.slot, s.id, s.x, s.y, s.pose, s.health].join(":")).join(" ");
      const work = (g: Game) => g.readBytes(G.gBossWork, G.BOSS_WORK_SIZE).join();
      let same = 0, workSame = 0;
      const back: string[] = [view(auth.game)], backWork: string[] = [work(auth.game)];
      const N = 600;
      for (let i = 0; i < N; i++) {
        step();
        // The authority's frame reaches the guest's game one or two frames on.
        if (back.slice(-2).includes(view(guest.game))) same++;
        if (backWork.slice(-2).includes(work(guest.game))) workSame++;
        back.push(view(auth.game));
        backWork.push(work(auth.game));
      }
      assert.ok(same >= N * 0.97, `Kraid and its parts as the authority's, ${same} of ${N} frames`);
      assert.ok(workSame >= N * 0.97, `the fight's state as the authority's, ${workSame} of ${N} frames`);
      assert.ok(auth.enemies.stats.bossSnaps > N * 0.9, "sent with every snapshot");
      done();
    },
  },
  {
    name: "the boss turns on each of you in turn (Boss aggro), and never at 0%",
    async run() {
      needRom();
      for (const aggro of [50, 0]) {
        const rules = { ...defaults(), level: 4, aggro };
        const { auth, guest, run, done } = await inFight(FIGHTS[0], rules);
        const A = auth.game, B = guest.game;
        const aimedA = state32(A, G.COOP_STATE_AIMED), aimedB = state32(B, G.COOP_STATE_AIMED);
        const switches0 = A.read16(G.COOP_STATE + G.COOP_STATE_SWITCHES);
        let onGuest = 0;
        for (let i = 0; i < 60 * 60; i++) {
          run(1);
          if (auth.mailbox.boss.target === 1) onGuest++;
        }
        const switches = A.read16(G.COOP_STATE + G.COOP_STATE_SWITCHES) - switches0;
        // A game's boss AI saw the partner's Samus whenever the boss went for the partner.
        const sawB = state32(A, G.COOP_STATE_AIMED) - aimedA, sawA = state32(B, G.COOP_STATE_AIMED) - aimedB;
        if (aggro === 50) {
          assert.ok(switches >= 4 && switches <= 16, `about half of 20 re-rolls switch: ${switches}`);
          assert.ok(onGuest > 600 && onGuest < 3000, `it went for the guest a share of the time (${onGuest} frames)`);
          assert.ok(sawB > 0 && sawA > 0, `each game's boss saw the other Samus when it went for them (${sawB}, ${sawA})`);
        } else {
          assert.equal(switches, 0, "0%: never switches");
          assert.equal(onGuest, 0);
          assert.equal(sawB, 0, "the authority's boss only ever saw its own Samus");
          assert.ok(sawA > 0, "the guest's went for the authority's Samus");
        }
        done();
      }
    },
  },
  {
    name: "a boss's health is Enemy health times the players, in both games",
    async run() {
      needRom();
      const kraid = (g: Game) => sprites(g).find((s) => s.id === G.PSPRITE_KRAID && !s.secondary)!.health;
      const p0 = await linkedPair();
      const own = tableHealth(p0.a.game, G.PSPRITE_KRAID);
      // Alone, Medium: the game's own.
      const solo = new CoopHost((await core()).newGame(coopRom()), defaults(), true);
      solo.game.loadState(p0.a.game.saveState());
      p0.done();
      for (let i = 0; i < 5; i++) solo.step(0);
      warp(solo.game, 1, 30, 0xff, () => solo.step(0));
      assert.equal(kraid(solo.game), own, `alone: Kraid's own ${own}`);
      solo.game.destroy();
      // Two of you: Medium doubles it, Hard triples it (150% each).
      for (const [level, times] of [[1, 2], [2, 3]]) {
        const p = await linkedPair(applyLevel({ ...defaults(), level }));
        p.run(5);
        warp(p.a.game, 1, 30, 0xff, () => p.step());
        p.run(90);
        assert.equal(kraid(p.a.game), own * times, `level ${level}: ${own * times}`);
        assert.equal(kraid(p.b.game), own * times, "the same in the partner's game");
        p.done();
      }
    },
  },
  {
    name: "Damage taken: Nightmare's hits take twice the energy, Easy's half, and Easy spares a hit that would kill",
    async run() {
      needRom();
      // Alone in Kraid's room for 20 s: the same fight each time, so the same hits.
      const lost = async (level: number, start?: number) => {
        const p0 = await linkedPair();
        const h = new CoopHost((await core()).newGame(coopRom()), applyLevel({ ...defaults(), level }), true);
        h.game.loadState(p0.a.game.saveState());
        p0.done();
        for (let i = 0; i < 5; i++) h.step(0);
        warp(h.game, 1, 30, 0xff, () => h.step(0));
        if (start !== undefined) h.game.write16(G.gEquipment + G.EQ_CUR_ENERGY, start);
        const e0 = energy(h.game);
        let dying = false, first = 0;
        for (let i = 0; i < 1200 && !dying; i++) {
          const before = energy(h.game);
          h.step(0);
          if (!first && energy(h.game) < before) first = before - energy(h.game);
          dying = h.game.read8(G.gSamusData) === G.SPOSE_DYING;
        }
        const out = { lost: e0 - energy(h.game), dying, first };
        h.game.destroy();
        return out;
      };
      const medium = await lost(1), nightmare = await lost(3), easy = await lost(0);
      assert.ok(medium.lost > 4, `Kraid hits Samus (${medium.lost})`);
      assert.ok(Math.abs(nightmare.lost - 2 * medium.lost) <= 2, `Nightmare: twice (${nightmare.lost} vs ${medium.lost})`);
      assert.ok(Math.abs(easy.lost * 2 - medium.lost) <= 2, `Easy: half (${easy.lost} vs ${medium.lost})`);
      // Her energy just over half of Kraid's first hit: at 100% that hit kills, at 50% not.
      const left = Math.floor(medium.first / 2) + 1;
      assert.ok(left <= medium.first && medium.first >= 2, `a hit of ${medium.first}`);
      const m = await lost(1, left), e = await lost(0, left);
      assert.ok(m.dying, `Medium: ${left} energy, the hit kills her`);
      assert.equal(e.first, medium.first, "the same hit");
      assert.ok(!e.dying, `Easy: ${left} energy, the same hit spares her`);
    },
  },
];
