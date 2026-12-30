// Boss sweep: Mother Brain (4:4), from the long hall (4:3) by its door 7. Her four Zebetites
// first (missiles; they heal), then through the gap over her wall (x 19, row 11), her glass, and
// her eye when it's open. Rinkas, cannons and acid all the way.
//   node harness/playthrough/boss_mother_brain.ts [seed] [die]
import { runBoss, KITS, EV, K, G, sprites, pos, spose, missiles, supers, playing, dying, event, table, statusOf, rng, type BossSpec, type Ctx } from "./boss_ai.ts";
import { Hopper, type Plat } from "./boss_hopper.ts";
import type { Game } from "../lib.ts";

const Y = 272;
/** Row 17's ledges (blocks). */
const PLATS: Plat[] = ([[14, 14], [17, 17], [22, 23], [28, 28], [30, 30], [33, 33], [36, 36], [38, 38], [40, 40], [43, 43], [46, 50], [53, 55], [60, 63]] as const)
  .map(([a, b]) => ({ x0: a * 16, x1: b * 16 + 16, y: a === 60 ? 288 : Y }));
const zeb = (g: Game) => sprites(g).filter((s) => !s.secondary && (s.id === G.PSPRITE_ZEBETITE_ONE_AND_THREE || s.id === G.PSPRITE_ZEBETITE_TWO_AND_FOUR) && s.health > 0 && s.pose < 0x62).sort((a, b) => b.x - a.x)[0];
export const mb = (g: Game) => sprites(g).find((s) => !s.secondary && s.id === G.PSPRITE_MOTHER_BRAIN);
const part = (g: Game, slot: number) => sprites(g).find((s) => s.secondary && s.id === G.SSPRITE_MOTHER_BRAIN_PART && g.read8(G.gSpriteData + s.slot * G.SPRITE_SIZE + G.SP_ROOM_SLOT) === slot);
const immune = (g: Game, slot: number) => (g.read8(G.gSpriteData + slot * G.SPRITE_SIZE + G.SP_PROPERTIES) & 0x20) !== 0;
const eyeOpen = (g: Game) => { const e = part(g, 2); return !!e && e.health > 0 && !immune(g, e.slot); };

export function motherBrainBot(g: Game, seed: number, who: 0 | 1): () => number {
  const h = new Hopper(PLATS), r = rng(seed);
  let t = 0, cool = 0, sel = 0, superOn = false, jump = 0;
  const shoot = (sup: boolean): number => {
    if (sup && supers(g) === 0) sup = false;
    if (!sup && missiles(g) === 0) sup = supers(g) > 0;
    if (sup !== superOn) { superOn = sup; sel = 4; return 0; }
    if (cool > 0) { cool--; return K.R | (cool > 9 ? K.B : 0); }
    cool = 11 + Math.floor(r() * 3);
    return K.R | K.B;
  };
  return () => {
    t++;
    if (!playing(g) || dying(g)) return 0;
    if (sel > 0) { sel--; return sel === 2 ? K.Select : 0; }
    const me = pos(g), p = spose(g), left = (g.read8(G.gSamusData + 14) & K.Left) !== 0;
    const z = zeb(g);
    if (z) {
      // The nearest standing Zebetite: from a ledge on its right.
      const zx = z.x * 16, spots = PLATS.map((q, i) => ({ i, q })).filter((s) => s.q.x0 > zx - 20 && s.q.x1 > zx + 20 && s.q.y === Y);
      const s = spots[Math.min(who, spots.length - 1)] ?? spots[0];
      const x = Math.max(zx + 22, Math.min(s.q.x1 - 4, s.q.x0 + 8 + (s.q.x1 - s.q.x0 > 20 ? 14 + who * 12 : 0)));
      const k = h.go(g, s.i, x);
      if (k !== null) return k;
      if (p === 4) return K.Up;
      if (!left) return K.Left;
      return shoot(false);
    }
    // Over her wall.
    if (me.x > 318) {
      if (p === 21) return t % 16 < 8 ? K.Up | K.Left | K.A : 0;
      const at = h.on(g);
      if (at !== 2 && me.y > 200 && !(jump > 0)) { const k = h.go(g, 2, 358); if (k !== null) return k; }
      if (jump === 0) jump = 60;
      jump--;
      return (jump > 24 ? K.A : 0) | (me.y < 215 || jump < 54 ? K.Left : 0);
    }
    if (me.x > 296 && me.y < 200) {
      jump = 0;
      if (p === 21) return t % 16 < 8 ? K.Up | K.Left | K.A : 0;
      if (p === 1 || p === 4) return t % 10 < 3 ? K.Down : 0;
      return K.Left;
    }
    // Her side: A on the ledge nearer her (14), B on the other (17).
    const k = h.go(g, who === 0 ? 0 : 1);
    if (k !== null) return k;
    if (!left) return K.Left;
    // Her eye and glass are below a standing cannon: crouch.
    if (p !== 4 && p !== 5 && p !== 6) return t % 8 < 3 ? K.Down : 0;
    const glass = part(g, 3), e = part(g, 2);
    if (glass && glass.pose <= 0x13 && !(statusOf(g, glass.slot) & G.SPRITE_STATUS_IGNORE_PROJECTILES) && (e?.health ?? 0) === 0) return shoot(false);
    if (glass && (e?.health ?? 0) === 0 && glass.health > 0) return shoot(false);
    return eyeOpen(g) ? shoot(true) : 0;
  };
}
export function motherBrain(seed = 1, die = false): BossSpec {
  let fa: (() => number) | null = null, fb: (() => number) | null = null, last = "";
  return {
    name: "Mother Brain", area: 4, ante: 3, room: 4, exitDoor: 9, kit: { ...KITS.tourian, missiles: 100 },
    events: [EV.CHARGE, EV.HIJUMP_OBT, EV.VARIA_OBT, EV.SCREW_OBT, EV.KRAID, EV.RIDLEY, EV.KRAID_STATUE_OPENED, EV.RIDLEY_STATUE_OPENED],
    watchEvents: [EV.MOTHER_BRAIN, EV.ZEBETITE1, EV.ZEBETITE2, EV.ZEBETITE3, EV.ZEBETITE4],
    dier: die ? "b" : undefined, dierEnergy: 350,
    fight: (c: Ctx) => {
      const { a, b } = c.p;
      fa ??= motherBrainBot(a.game, seed * 7 + 1, 0); fb ??= motherBrainBot(b.game, seed * 11 + 2, 1);
      const z = [1, 2, 3, 4].map((i) => +event(a.game, 60 + i)).join("") + "/" + [1, 2, 3, 4].map((i) => +event(b.game, 60 + i)).join("");
      const e = part(a.game, 2), gl = part(a.game, 3), l = `zebetites ${z} glass ${gl?.health ?? "-"} eye ${e?.health ?? "-"}`;
      if (l.replace(/\d+$/, (d) => String(Math.floor(+d / 400))) !== last) { c.log(`f${c.frame} ${l}; A ${pos(a.game).x.toFixed(0)},${pos(a.game).y.toFixed(0)} B ${pos(b.game).x.toFixed(0)},${pos(b.game).y.toFixed(0)}`); last = l.replace(/\d+$/, (d) => String(Math.floor(+d / 400))); }
      return [fa(), fb()];
    },
    beaten: (g) => event(g, EV.MOTHER_BRAIN),
    present: (g) => !!mb(g),
    stall: 2400,
  };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await runBoss(motherBrain(Number(process.argv[2] ?? 1), process.argv[3] === "die"));
  console.log(table([r]));
  process.exit(r.fails.length ? 1 : 0);
}
