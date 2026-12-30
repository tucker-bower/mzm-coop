// Repro: with both players together, a Metroid can hold on to the guest for good. The guest stands
// under it (it aims at her), the authority walks up beside her; the authority's Samus is touched,
// and the Metroid's grab is run on the guest. Then the held player bombs, as the game teaches.
//   node harness/playthrough/repro_metroidstuck.ts [bomber]   bomber: held (default) | both
// Control, one player held and bombing: repro_metroidlatch.ts alone | auth (off after 61 frames).
import { G, K, startAt, metroids, energy, grabbed, samus, pose } from "./leg3_kit.ts";
import type { Game } from "../lib.ts";
const both = process.argv[2] === "both";
const leg = await startAt("repro_metroidstuck", 4, 14, 13);
const aAuth = leg.p.a.enemies.role === G.COOP_ROLE_AUTHORITY;
const X = aAuth ? leg.A : leg.B, P = aAuth ? leg.B : leg.A; // authority, guest
const step = (kx: number, kp: number) => (aAuth ? leg.step(kx, kp) : leg.step(kp, kx));
const held = (g: Game) => metroids(g).find((m) => m.pose === 0x43);
const go = (g: Game, x: number) => { const d = x - samus(g).x; return Math.abs(d) < 4 ? 0 : d < 0 ? K.Left : K.Right; };
let i = 0, n = 0;
for (; i < 4000 && n < 30; i++) {
  const m = metroids(X)[0], mx = m?.px ?? 260, awake = !!m && m.pose >= 8;
  n = held(X) && held(P) ? n + 1 : 0;
  // The guest under it; the authority 60 px behind until it's awake a while, then beside her.
  step(go(X, !awake ? 340 : i % 400 < 200 ? samus(P).x + 90 : samus(P).x), n ? 0 : go(P, Math.min(Math.max(mx, 100), 400)));
}
if (n < 30) { console.log("no hold in both games"); process.exit(2); }
const at = (g: Game) => { const m = held(g); return m ? `${m.px | 0},${m.py | 0}` : "off"; };
const who = Math.abs((held(X)!.px) - samus(P).x) < Math.abs(held(X)!.px - samus(X).x) ? "guest" : "authority";
console.log(`held at frame ${i} on the ${who}: Metroid ${at(X)} / ${at(P)}, guest ${samus(P).x | 0},${samus(P).y | 0}, authority ${samus(X).x | 0},${samus(X).y | 0}; grabbedByMetroid authority ${grabbed(X)} guest ${grabbed(P)}`);
const e0 = energy(P);
let bombs = 0, off = 0;
const bomb = (g: Game, t: number) => { if (![16, 17, 18, 20].includes(pose(g))) return t % 12 < 3 ? K.Down : 0; if (t % 14) return 0; bombs++; return K.B; };
let t = 0;
for (; t < 1200 && off < 15; t++) { step(both ? bomb(X, t) : go(X, samus(P).x + 90), bomb(P, t)); off = held(X) ? 0 : off + 1; }
console.log(`${off >= 15 ? `came off after ${t - 15} frames` : "STILL HELD after 1200 frames"}, ${bombs} bombs by ${both ? "both" : "the guest"}; guest energy ${e0} -> ${energy(P)}`);
process.exit(off >= 15 ? 0 : 1);
