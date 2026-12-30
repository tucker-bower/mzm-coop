// Repro: with two linked players a Metroid's health doubles each time it freezes or thaws.
// Its sprite's id changes (METROID <-> FROZEN_METROID), and the module takes that for a new
// enemy and applies "Enemy health" (200%) again (module/enemies.c Remember/ScaleNewEnemies).
// Set-up: Tourian's first Metroid room, A with Ice + missiles. Then buttons only: A freezes it.
//   node harness/playthrough/repro_metroidhp.ts          linked pair: 200 -> 400 -> 800 ...
//   node harness/playthrough/repro_metroidhp.ts alone    control, one player: stays 100
import { startAt, metroids, energy } from "./leg3_kit.ts";
import { Hunter } from "./leg3_hunter.ts";
const alone = process.argv[2] === "alone";
const leg = await startAt("repro_metroidhp", 4, 14, 13);
if (alone) { leg.p.la.close(); leg.p.lb.close(); leg.run(700); }
const h = new Hunter(leg.A, 3);
h.noMissiles = true; // only freezes it: nothing here lowers its health
let last = "", freezes = 0, hp0 = 0, hp = 0;
for (let i = 0; i < 3600 && freezes < 5; i++) {
  leg.step(h.keys() ?? (i < 100 ? 0x20 : 0), 0);
  const m = metroids(leg.A)[0];
  if (!m) continue;
  hp = m.health;
  if (!hp0) hp0 = hp;
  const s = `${m.id === metroids(leg.A)[0].id && m.frozen ? "frozen" : "free"} hp ${m.health}`;
  if (s !== last) { console.log(`frame ${i}: id 0x${m.id.toString(16)} ${s}`); if (m.frozen) freezes++; last = s; }
}
console.log(`${alone ? "alone" : "linked"}: ${freezes} freezes, no missile fired: health ${hp0} -> ${hp} (expected ${hp0}); A energy ${energy(leg.A)}`);
process.exit(hp === hp0 ? 0 : 1);
