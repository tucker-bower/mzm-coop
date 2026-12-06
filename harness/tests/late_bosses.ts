// The bosses that come after story events (D36, docs/design/shared-bosses.md): Ridley, the
// Acid Worm and Deorem, fought together as the others are (bosses.ts). Each test sets the
// events its boss waits on in the file first. Deorem judges "still at full health" with a
// constant, so its eye shows its AI our health in the game's scale (bosses.c DeoremView).
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, warp, G, sprites, type Game } from "../lib.ts";
import { type Fight, pose, setEvent, healthAt, hit, inFight, fightTest } from "../fight.ts";
import { readMaps } from "../../web/src/link/room_blocks.ts";

const missiles = (g: Game) => {
  g.write16(G.gEquipment + G.EQ_MAX_MISSILES, 10); // Deorem comes out only for a Samus with missiles
  g.write16(G.gEquipment + G.EQ_CUR_MISSILES, 10);
};
/** Deorem is dying (its death starts at this pose) or gone. */
const deoremDead = (g: Game, id: number) => pose(g, id) < 0 || pose(g, id) >= G.DEOREM_POSE_CALL_SPAWN_CHARGE_BEAM;

/** The Acid Worm rises for a Samus on the zipline over its pit: she's put there, as if
 *  riding it, until it starts to come up. */
function zipline(g: Game, step: () => void): void {
  const worm = () => sprites(g).find((s) => s.id === G.PSPRITE_ACID_WORM && !s.secondary)!;
  const x = g.read16(G.gSpriteData + worm().slot * G.SPRITE_SIZE + G.SP_X_SPAWN);
  for (let i = 0; i < 30 && worm().pose < G.ACID_WORM_POSE_SPAWN_EXTEND; i++) {
    g.write16(G.gSamusData + G.SD_X, x);
    g.write8(G.gSamusData + G.SD_POSE, G.SPOSE_ON_ZIPLINE);
    step();
  }
  for (let i = 0; i < 240; i++) step(); // it comes up; Samus drops off the "zipline"
}

/** Deorem comes out for a Samus under the middle of it (within half a block): she's put there. */
const underDeorem = (id: number) => (g: Game, step: () => void) => {
  const d = sprites(g).find((s) => s.id === id && !s.secondary)!;
  g.write16(G.gSamusData + G.SD_X, Math.round(d.x * 64) + DEOREM_HALF_WIDTH);
  for (let i = 0; i < 300; i++) step(); // it comes up from the floor, and its eye opens
};
const DEOREM_HALF_WIDTH = 13 * 64 / 2;

const DEOREM: Fight = {
  name: "Deorem", area: 0, room: 12, id: G.SSPRITE_DEOREM_EYE, secondary: true, prep: missiles,
  begin: underDeorem(G.PSPRITE_DEOREM_FIRST_LOCATION), dead: (g) => deoremDead(g, G.PSPRITE_DEOREM_FIRST_LOCATION),
};

export const FIGHTS: Fight[] = [
  { name: "Ridley", area: 3, room: 12, id: G.PSPRITE_RIDLEY, secondary: false, event: G.EVENT_RIDLEY_KILLED,
    prep: (g) => setEvent(g, G.EVENT_GRAVITY_SUIT_OBTAINED) }, // he waits for this one (RidleyInit)
  { name: "the Acid Worm", area: 1, room: 5, id: G.PSPRITE_ACID_WORM, secondary: false, event: G.EVENT_ACID_WORM_KILLED,
    prep: (g) => setEvent(g, G.EVENT_ZIPLINES_ACTIVATED), begin: zipline },
  DEOREM,
  { ...DEOREM, name: "Deorem, the second time", room: 19,
    begin: underDeorem(G.PSPRITE_DEOREM_SECOND_LOCATION), dead: (g) => deoremDead(g, G.PSPRITE_DEOREM_SECOND_LOCATION) },
];

const eye = (g: Game) => sprites(g).find((s) => s.id === G.SSPRITE_DEOREM_EYE && s.secondary)!;
const timer = (g: Game, slot: number) => g.read16(G.gSpriteData + slot * G.SPRITE_SIZE + G.SP_Y_SPAWN);

/** The cells where two games' rooms differ (background 1 or clipdata). */
function differ(a: Game, b: Game): number {
  const x = readMaps(a)!, y = readMaps(b)!;
  assert.equal(`${x.w}x${x.h}`, `${y.w}x${y.h}`, "the same room");
  let n = 0;
  for (let i = 0; i < x.w * x.h; i++) if (x.bg1[i] !== y.bg1[i] || x.clip[i] !== y.clip[i]) n++;
  return n;
}

export const tests: Test[] = [
  ...FIGHTS.map(fightTest),
  {
    name: "the Acid Worm's acid is where the authority's fight has it, in the guest's game too",
    async run() {
      needRom();
      const { auth, guest, step, done } = await inFight(FIGHTS[1]);
      const offset = (g: Game) => (g.read16(G.gEffectYPositionOffset) << 16) >> 16;
      // The acid as the fight moved it before the guest came in: three blocks off what the guest's game has.
      auth.game.write16(G.gEffectYPositionOffset, (offset(auth.game) - 3 * 64) & 0xffff);
      for (let i = 0; i < 10; i++) step();
      assert.ok(Math.abs(offset(guest.game) - offset(auth.game)) <= 4, `the guest's acid (${offset(guest.game)}) is the authority's (${offset(auth.game)})`);
      for (let i = 0; i < 2; i++) step();
      assert.ok(Math.abs(guest.game.read16(G.gEffectYPosition) - auth.game.read16(G.gEffectYPosition)) <= 4, "and so is its surface");
      done();
    },
  },
  {
    name: "a partner who comes back mid-fight gets the room as the fight has made it (Ridley's)",
    async run() {
      needRom();
      for (const f of FIGHTS.slice(0, 1)) {
        const { auth, guest, step, run, done } = await inFight(f);
        const A = auth.game, B = guest.game;
        const full = () => A.write16(G.gEquipment + G.EQ_CUR_ENERGY, 999); // A holds out
        // B steps out; the fight goes on, and changes the room. B comes back (by the map, D40)
        // to the room as it loads, not as the fight has made it: when the fight has changed it.
        let before = 0, asked = 0, set0 = 0;
        for (let tries = 0; tries < 6 && before === 0; tries++) {
          warp(B, 1, 2, 0xff, step);
          for (let i = 0; i < 300; i++) {
            full();
            step();
          }
          asked = guest.blocks.stats.asked;
          set0 = B.read16(G.COOP_STATE + G.COOP_STATE_BLOCKS);
          warp(B, f.area, f.room, 0xff, step);
          before = differ(A, B);
        }
        assert.ok(before > 0, `${f.name}: the fight changed A's room (${before} blocks)`);
        for (let i = 0; i < 30; i++) {
          full();
          step();
        }
        assert.equal(guest.enemies.role, G.COOP_ROLE_GUEST, `${f.name}: B came back to A's room: its guest (A ${JSON.stringify(auth.self())})`);
        assert.equal(guest.blocks.stats.asked, asked + 1, "B asked, once");
        assert.equal(differ(A, B), 0, `${f.name}: B's room is A's`);
        assert.ok(B.read16(G.COOP_STATE + G.COOP_STATE_BLOCKS) > set0, "set in B's game, by its module");
        assert.equal(auth.blocks.stats.asked, 0, "A, there first, never asks");
        run(1);
        done();
      }
    },
  },
  {
    name: "Deorem with two players: twice the health, and untouched it's still at full health",
    async run() {
      needRom();
      const { auth, guest, run, done, slot } = await inFight(DEOREM);
      const own = 3 * 20; // the game's DEOREM_MAX_HEALTH: three missiles
      assert.equal(eye(auth.game).slot, slot);
      assert.equal(healthAt(auth.game, slot), 2 * own, "two players: twice its own");
      assert.equal(healthAt(guest.game, slot), 2 * own, "in both games");
      // The fight's 30 s only run once it's been hit, as in the game.
      const t0 = timer(auth.game, slot);
      run(120);
      assert.equal(timer(auth.game, slot), t0, `full health holds its timer (${t0})`);
      assert.equal(healthAt(auth.game, slot), 2 * own, "and its health is ours");
      hit(auth.game, slot, 1);
      run(120);
      assert.ok(timer(auth.game, slot) < t0, "hit, the timer runs");
      assert.equal(healthAt(auth.game, slot), 2 * own - 1, "one hit off");
      done();
    },
  },
];
