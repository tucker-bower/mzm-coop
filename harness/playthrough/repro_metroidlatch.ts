// Check: can a player bomb off a Metroid that latched on? Tourian's first Metroid room, real play:
// one player walks up to the Metroid and is grabbed, the other stands at the far end. Then the
// grabbed one goes into ball form and lays bombs, as the game teaches.
//   node harness/playthrough/repro_metroidlatch.ts guest   the guest is grabbed
//   node harness/playthrough/repro_metroidlatch.ts auth    control: the authority is grabbed
//   node harness/playthrough/repro_metroidlatch.ts alone   control: one player
import { G, K, startAt, metroids, energy, grabbed, samus, pose } from "./leg3_kit.ts";
import type { Game } from "../lib.ts";
const who = process.argv[2] ?? "guest";
const leg = await startAt("repro_metroidlatch", 4, 14, 13);
const aAuth = leg.p.a.enemies.role === G.COOP_ROLE_AUTHORITY;
if (who === "alone") { leg.p.la.close(); leg.p.lb.close(); leg.run(700); }
const victimIsA = who === "alone" || aAuth === (who === "auth");
const V = victimIsA ? leg.A : leg.B, O = victimIsA ? leg.B : leg.A;
const step = (kv: number, ko: number) => (victimIsA ? leg.step(kv, ko) : leg.step(ko, kv));
/** A Metroid holding on to this Samus, in this game (pose 0x43, METROID_POSE_SAMUS_GRABBED). */
const on = (g: Game) => metroids(g).some((m) => m.pose === 0x43 && Math.abs(m.px - samus(g).x) < 10 && Math.abs(m.py - samus(g).y) < 50);
// The victim walks to the Metroid; the other steps in to x 350 so it wakes (it only wakes on the
// authority's screen: repro_metroidwake.ts), then backs off to the door.
const other = () => { const x = samus(O).x, up = metroids(V).some((m) => m.pose >= 8); return who === "alone" ? 0 : !up ? (x > 350 ? K.Left : 0) : x < 460 ? K.Right : 0; };
let i = 0, held = 0;
for (; i < 3000 && held < 30; i++) {
  const m = metroids(V)[0], dx = (m?.px ?? 260) - samus(V).x;
  held = on(V) ? held + 1 : 0;
  step(held ? 0 : i < 120 ? (samus(V).x > 260 ? K.Left : 0) : Math.abs(dx) > 6 ? (dx < 0 ? K.Left : K.Right) : 0, other());
}
if (held < 30) { console.log("never latched on"); process.exit(2); }
console.log(`${who}: latched on at frame ${i}; roles A ${leg.p.a.enemies.role} B ${leg.p.b.enemies.role}; grabbedByMetroid victim ${grabbed(V)} other ${grabbed(O)}; energy ${energy(V)}`);
const e0 = energy(V);
let bombs = 0, off = -1, offRun = 0, last = -1;
for (let t = 0; t < 1200; t++) {
  const ball = [16, 17, 18, 20].includes(pose(V));
  let k = 0;
  if (!ball) k = t % 12 < 3 ? K.Down : 0; else if (t % 14 === 0) { k = K.B; bombs++; }
  step(k, other());
  offRun = on(V) ? 0 : offRun + 1;
  if (offRun === 1) last = t;
  if (offRun >= 15) { off = last; break; }
}
console.log(off >= 0 ? `came off after ${off} frames, ${bombs} bombs, energy ${e0} -> ${energy(V)}` : `STILL ON after 1200 frames and ${bombs} bombs; energy ${e0} -> ${energy(V)}; grabbed flag ${grabbed(V)}`);
process.exit(off >= 0 ? 0 : 1);
