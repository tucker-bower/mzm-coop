// Check: after the first Metroid room is cleared by real shots, do the doors open?
//   node harness/playthrough/repro_metroidlock.ts [alone|auth|guest|both]   who fires missiles
// `alone`: the control, both links closed; only A counts.
import { G, K, startAt, metroids, missiles, energy, locked, EV, hasEvent, samus, roomKey } from "./leg3_kit.ts";
import { Hunter } from "./leg3_hunter.ts";
import { hatches } from "./room.ts";
const who = process.argv[2] ?? "both";
const leg = await startAt("repro_metroidlock", 4, 14, 13);
if (who === "alone") { leg.p.la.close(); leg.p.lb.close(); leg.run(10); }
const a = new Hunter(leg.A, 3), b = new Hunter(leg.B, 53);
a.noMissiles = who === "guest";
b.noMissiles = who === "auth";
const done = () => hasEvent(leg.A, EV.M14) && (who === "alone" || hasEvent(leg.B, EV.M14));
let at = -1;
const show = (n: string, g: typeof leg.A) => `${n} event ${hasEvent(g, EV.M14)} doors ${JSON.stringify(hatches(g).map((h) => ({ type: h.type, locked: h.locked, state: h.state })))} Metroids ${metroids(g).map((m) => `hp${m.health}`).join(",") || "none"} at ${roomKey(g)} ${samus(g).x | 0} e${energy(g)} m${missiles(g)}`;
for (let i = 0; i < 6000; i++) {
  leg.step(a.keys() ?? (i < 100 ? 0x20 : 0), b.keys() ?? (i < 100 ? 0x20 : 0));
  if (at < 0 && done()) { at = i; console.log(`event set at frame ${i}`); }
  if (at >= 0 && !locked(leg.A) && (who === "alone" || !locked(leg.B))) { console.log(`doors open ${i - at} frames after`); break; }
  if (at >= 0 && i - at > 1500) { console.log("doors still read locked 1500 frames after the event"); break; }
}
console.log(show("A", leg.A)); console.log(show("B", leg.B));
console.log(`released: A ${!locked(leg.A)} B ${!locked(leg.B)} (authority is ${leg.p.a.enemies.role === G.COOP_ROLE_AUTHORITY ? "A" : "B"})`);
// Try the way on, by buttons: walk to the left door (block row 3-6), hop and shoot it.
const out = (g: typeof leg.A) => roomKey(g) === "4:15";
for (let i = 0; i < 1800 && !(out(leg.A) && out(leg.B)); i++) {
  // 5 s cycles: to x 130, jump straight up shooting the hatch, then run and jump through.
  const k = (g: typeof leg.A) => {
    if (out(g)) return 0;
    const t = i % 300, x = samus(g).x;
    if (t < 80) return x > 134 ? K.Left : x < 126 ? K.Right : 0;
    if (t < 84) return K.Left;
    if (t < 200) return (t % 60 < 30 ? K.A : 0) | (t % 6 < 2 ? K.B : 0);
    return K.Left | (t % 50 < 30 ? K.A : 0);
  };
  leg.step(k(leg.A), who === "alone" ? 0 : k(leg.B));
}
console.log(`after trying the door: A in ${roomKey(leg.A)}, B in ${roomKey(leg.B)} (4:15 is through it)`);
process.exit(out(leg.A) && (who === "alone" || out(leg.B)) ? 0 : 1);
