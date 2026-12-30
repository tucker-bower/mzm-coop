// Check: does a Metroid wake for whoever sees it? One player walks up to Tourian's first one and
// stands under it; the other stays by the door, too far away to have it on screen.
//   node harness/playthrough/repro_metroidwake.ts guest | auth (control)
import { G, K, startAt, metroids, samus } from "./leg3_kit.ts";
const who = process.argv[2] ?? "guest";
const leg = await startAt("repro_metroidwake", 4, 14, 13);
const goesA = (leg.p.a.enemies.role === G.COOP_ROLE_AUTHORITY) === (who === "auth");
const V = goesA ? leg.A : leg.B;
let woke = -1;
for (let i = 0; i < 1500 && woke < 0; i++) {
  const k = samus(V).x > 260 ? K.Left : 0;
  leg.step(goesA ? k : 0, goesA ? 0 : k);
  if (metroids(V).some((m) => m.pose >= 8)) woke = i;
}
console.log(`${who} at ${samus(V).x | 0}, the other at ${samus(goesA ? leg.B : leg.A).x | 0}: ${woke >= 0 ? `awake after ${woke} frames` : "NEVER WOKE in 1500 frames"}`);
process.exit(woke >= 0 ? 0 : 1);
