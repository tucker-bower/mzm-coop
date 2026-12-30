// Boss sweep: Kraid (1:30), from the eye door's room (1:29). Missiles into his open mouth
// from the ledge by the door; B goes down early (low energy, jumps at him), A has to finish.
import { runBoss, KITS, EV, K, G, sprites, pos, rng, AIR, spose, missiles, dying, playing, table, type BossSpec, type Ctx } from "./boss_ai.ts";
import type { Game } from "../lib.ts";

const kraid = (g: Game) => sprites(g).find((s) => s.id === G.PSPRITE_KRAID && !s.secondary);
const NAIL = 29;

/** A Kraid player (kraid.c KraidCheckProjectilesCollision): only shots level with his mouth,
 *  going left, count; a charged beam on the closed mouth opens it for 3 s, and missiles then
 *  hurt. So: charge, release at mouth height (hopping to it), then missiles while it's open. */
export function kraidBot(g: Game, seed: number, o: { minX: number; maxX: number; reckless?: boolean }) {
  const r = rng(seed);
  let t = 0, charge = 0, lastShot = -99, hop = 0, walk = 0, walkDir = 0;
  return (): number => {
    t++;
    if (!playing(g) || dying(g)) return 0;
    const k0 = kraid(g), me = pos(g);
    if (!k0) return 0;
    if (o.reckless) return K.Left | (t % 30 < 12 ? K.A : 0) | (t % 9 === 0 ? K.B : 0);
    const mouthY = k0.y * 16;
    const open = g.read8(G.gSubSpriteData1 + 14) > 0;
    const win = me.y > mouthY + 2 && me.y < mouthY + 24;
    const air = AIR.has(spose(g));
    let k = 0;
    if (walk > 0) { walk--; k |= walkDir; } else if (!air && r() < 0.01) { walk = 4 + Math.floor(r() * 14); walkDir = r() < 0.5 ? K.Left : K.Right; }
    if (walk === 0) k |= t % 7 === 0 ? K.Left : 0; // face him
    if (hop > 0) { hop--; k |= K.A; }
    if (open && missiles(g) > 0) {
      charge = 0;
      k |= K.R;
      if (win && t - lastShot > 9 + Math.floor(r() * 6)) { k |= K.B; lastShot = t; }
      else if (!win && !air && hop === 0 && me.y > mouthY + 24) hop = 6 + Math.floor(r() * 10);
    } else {
      charge++;
      if (charge < 64 || !win) k |= K.B; else charge = 0; // release at mouth height
      if (charge > 50 && !win && !air && hop === 0 && me.y > mouthY + 24) hop = 6 + Math.floor(r() * 10);
    }
    if (me.x < o.minX - 6) k = (k & ~K.Left) | K.Right;
    if (me.x > o.maxX + 6) k = (k & ~K.Right) | K.Left;
    if (sprites(g).some((s) => s.secondary && s.id === NAIL && Math.abs(s.x * 16 - me.x) < 40 && s.y * 16 > me.y - 48 && s.y * 16 < me.y + 8) && !air) k |= K.A;
    return k;
  };
}

export function kraidSpec(): BossSpec {
  let ba: (() => number) | null = null, bb: (() => number) | null = null;
  return {
    name: "Kraid", area: 1, ante: 29, room: 30, kit: KITS.kraid,
    events: [EV.KRAID_GADORA, EV.CHARGE, EV.HIJUMP_OBT],
    dier: "b", dierEnergy: 25, exitDoor: 81, afterRoom: 37,
    watchEvents: [EV.KRAID],
    fight: (c: Ctx) => {
      const { a, b } = c.p;
      ba ??= kraidBot(a.game, 7, { minX: 418, maxX: 468 });
      bb ??= kraidBot(b.game, 13, { minX: 410, maxX: 462, reckless: true });
      return [ba(), bb()];
    },
    beaten: (g) => ((g.read32(G.gEventsTriggered + 0) >>> EV.KRAID) & 1) === 1,
    present: (g) => !!kraid(g),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await runBoss(kraidSpec());
  console.log(table([r]));
  console.log(r.fails.join("\n"));
  console.log(r.assists.join("\n"));
  process.exit(0);
}
