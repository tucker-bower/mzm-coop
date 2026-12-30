// Boss sweep: Ridley (3:12), from the eye door's room (3:11) by its door 28. Both line up
// supers, then missiles, off his body and tail (Sniper). B goes in with little energy, dies, and must stay down until the kill.
//   node harness/playthrough/boss_ridley.ts [seed] [nodie]
import { runBoss, KITS, EV, K, G, sprites, pos, vulnerable, playing, dying, event, table, type BossSpec, type Ctx } from "./boss_ai.ts";
import { Sniper } from "./boss_sniper.ts";
import type { Game } from "../lib.ts";

export const ridleyOf = (g: Game) => sprites(g).find((x) => x.id === G.PSPRITE_RIDLEY && !x.secondary);
/** Lines up, supers first, then missiles, keeps off his body and tail. */
export function ridleyBot(g: Game, seed: number, near: number): () => number {
  const s = new Sniper(g, seed, {
    mark: (g) => { const R = ridleyOf(g); return R && R.health > 0 && vulnerable(g, R.slot) ? { x: R.x * 16, y: R.y * 16 - 4, r: 24 } : null; },
    weapon: () => "super", minX: 204, maxX: 340, near, far: 125, gap: 8, lines: ["straight", "up45", "up"], jump: false,
    rest: () => 272,
    hazards: (g) => { const R = ridleyOf(g); return sprites(g).filter((x) => x.secondary && FIREBALLS.includes(x.id) && !(R && Math.abs(R.x * 16 - pos(g).x) < 70)).map((x) => ({ x: x.x * 16, y: x.y * 16 })); },
  });
  let pit = 0;
  return () => {
    const me = pos(g), R = ridleyOf(g);
    if (!playing(g) || dying(g) || !R) return 0;
    if (me.x < 198 || me.x > 346) {
      const mid = me.x < 272 ? K.Right : K.Left;
      return pit++ % 40 < 34 ? (me.y > 292 && pit % 40 < 8 ? 0 : mid) | K.A : 0;
    }
    pit = 0;
    return s.keys();
  };
}
const FIREBALLS = [33, 67]; // SSPRITE_RIDLEY_FIREBALL, SSPRITE_RIDLEY_BIG_FIREBALL (constants/sprite.h)
export function ridley(seed = 1, die = true): BossSpec {
  let pa: (() => number) | null = null, pb: (() => number) | null = null;
  return {
    name: "Ridley", area: 3, ante: 11, room: 12, startDoor: 28, exitDoor: 30, kit: { ...KITS.ridley, energy: 799, missiles: 80, supers: 12 },
    events: [EV.CHARGE, EV.HIJUMP_OBT, EV.IMAGO, EV.COCOON, EV.RIDLEY_GADORA, EV.GRAVITY], watchEvents: [EV.RIDLEY],
    dier: die ? "b" : undefined, dierEnergy: 180,
    fight: (c: Ctx) => {
      const { a, b } = c.p;
      pa ??= ridleyBot(a.game, seed * 31 + 5, 84); pb ??= ridleyBot(b.game, seed * 57 + 3, 74);
      return [pa(), pb()];
    },
    beaten: (g) => event(g, EV.RIDLEY),
    present: (g) => !!ridleyOf(g),
  };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await runBoss(ridley(Number(process.argv[2] ?? 2), process.argv[3] !== "nodie"));
  console.log(table([r]));
  process.exit(r.fails.length ? 1 : 0);
}
