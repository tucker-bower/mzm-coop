// The mod's work mustn't slow a boss's fight down (#66): the game alone has little time to
// spare in the big ones (Deorem is some twenty sprites), and lag there is slow motion in
// both games. A lag frame is one where the game's own frame counter doesn't move.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, G, Key, sprites } from "../lib.ts";
import { inFight } from "../fight.ts";
import { FIGHTS } from "./late_bosses.ts";

const FRAMES = 600;
/** The retail game doesn't lag in these fights at all, or once; a frame or two is no one's to notice. */
const BUDGET = 6;

export const tests: Test[] = FIGHTS.map((f) => ({
  name: `neither game lags in the fight with ${f.name}, both players moving, jumping and shooting (#66)`,
  async run() {
    needRom();
    const { auth, guest, step, done } = await inFight(f);
    const games = [auth.game, guest.game];
    const count = () => games.map((g) => g.read16(G.gFrameCounter16Bit));
    const lag = [0, 0];
    let last = count(), least = Infinity;
    for (let i = 0; i < FRAMES; i++) {
      for (const g of games) g.write16(G.gEquipment + G.EQ_CUR_ENERGY, g.read16(G.gEquipment + G.EQ_MAX_ENERGY));
      const keys = (i % 12 < 6 ? Key.B : 0) | (i % 60 < 20 ? Key.A : 0) | (i % 240 < 120 ? Key.Left : Key.Right);
      step(keys, keys);
      const now = count();
      now.forEach((n, k) => { if (n === last[k]) lag[k]++; });
      last = now;
      least = Math.min(least, sprites(auth.game).filter((s) => s.id === f.id).length);
    }
    assert.ok(least > 0, `${f.name} is there throughout: the fight is on`);
    assert.ok(lag[0] <= BUDGET && lag[1] <= BUDGET, `lag frames of ${FRAMES}: the authority's ${lag[0]}, the guest's ${lag[1]}`);
    done();
  },
}));
