// Boss sweep: Deorem (the Charge Beam's owner) at its first place (0:12) and its second (0:19).
// It comes out for a Samus with missiles under its middle; its eye takes missiles when the jaw is
// open; hit once, it leaves after 15 s (30 s at the second place).
//   node harness/playthrough/boss_deorem.ts [first|second] [seed]
import { runBoss, KITS, EV, K, G, sprites, pos, vulnerable, table, event, type BossSpec, type Ctx } from "./boss_ai.ts";
import { Sniper } from "./boss_sniper.ts";
import type { Game } from "../lib.ts";

const eye = (g: Game) => sprites(g).find((s) => s.secondary && s.id === G.SSPRITE_DEOREM_EYE);
const body = (g: Game, id: number) => sprites(g).find((s) => !s.secondary && s.id === id);
export const THORN = 11;

let last = -1;
/** Logs each drop of the eye's health, with its timer. */
function hits(c: Ctx) {
  const e = eye(c.p.a.game);
  if (e && e.health !== last) {
    c.log(`f${c.frame}: eye health ${last} -> ${e.health}; its timer ${c.p.a.game.read16(G.gSpriteData + e.slot * G.SPRITE_SIZE + G.SP_Y_SPAWN)}`);
    last = e.health;
  }
}
export function deoremBot(g: Game, seed: number, midX: number, side: number) {
  // A hit shuts its jaw: wait for the next opening (its flag drops, then rises).
  let hp = -1, shut = 0;
  const s = new Sniper(g, seed, {
    mark: (g) => {
      const e = eye(g);
      if (!e || e.health === 0) return null;
      const open = vulnerable(g, e.slot);
      if (hp >= 0 && e.health < hp) shut = 24;
      hp = e.health;
      if (shut > 0) shut--;
      if (!open) { return null; }
      // Only from below (the jaw covers its sides), so not while it's down.
      return shut > 0 || e.y * 16 > 84 || e.y * 16 < 30 ? null : { x: e.x * 16, y: e.y * 16 + 5, r: 8 };
    },
    weapon: () => "missile", minX: midX - 76, maxX: midX + 76, near: 44, far: 100, gap: 11, lines: ["up"],
    rest: (g) => { const e = eye(g); return e ? (e.x * 16 > midX ? e.x * 16 - 52 - side : e.x * 16 + 52 + side) : midX; },
    hazards: (g) => sprites(g).filter((x) => x.secondary && x.id === THORN).map((x) => ({ x: x.x * 16, y: x.y * 16 })),
  });
  return Object.assign(() => s.keys(), { s });
}
/** `half`: "Enemy health" at 50%, so the pair's Deorem has a lone one's three missiles of health. */
export function deorem(second: boolean, seed = 1, die = true, half = false): BossSpec {
  const id = second ? G.PSPRITE_DEOREM_SECOND_LOCATION : G.PSPRITE_DEOREM_FIRST_LOCATION;
  let fa: (() => number) | null = null, fb: (() => number) | null = null;
  const midX = 20 * 16;
  return {
    name: second ? "Deorem 2nd" : "Deorem 1st", area: 0, ante: second ? 16 : 7, room: second ? 19 : 12,
    kit: second ? KITS.deorem2 : KITS.deorem1, watchEvents: [EV.DEOREM_FIRST, EV.DEOREM_SECOND, EV.DEOREM_KILLED],
    rules: half ? { enemyHp: 50 } : undefined,
    dier: die ? "b" : undefined, dierEnergy: 12,
    fight: (c: Ctx) => {
      const A = c.p.a.game, B = c.p.b.game;
      if (!eye(A) && (body(A, id)?.pose ?? 0) === 8) { // both walk under its middle: its body walls them in
        const ax = pos(A).x, bx = pos(B).x;
        return [ax < midX - 4 && (ax < 280 || bx > 262) ? K.Right : 0, bx < 292 ? K.Right : 0];
      }
      hits(c);
      fa ??= deoremBot(A, seed * 7, midX, 0); fb ??= deoremBot(B, seed * 13, midX, 12);
      return [fa(), fb()];
    },
    beaten: (g) => event(g, EV.DEOREM_FIRST) && event(g, EV.DEOREM_SECOND) && !eye(g),
    present: (g) => !!body(g, id),
    ended: (c) => ((body(c.p.a.game, id)?.pose ?? 0) === 0x44 ? "it LEFT: its timer ran out (15 s from the first hit at 0:12, 30 s at 0:19)" : null),
  };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const which = process.argv[2] ?? "first", seed = Number(process.argv[3] ?? 1);
  const r = await runBoss(deorem(which === "second", seed, !process.argv.includes("nodie"), process.argv.includes("half")));
  console.log(table([r]));
  process.exit(r.fails.length ? 1 : 0);
}
