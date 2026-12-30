// Repro check: do the guest's missiles on a frozen Metroid count in the authority's game?
// Set-up: Tourian's first Metroid room, both players. Buttons only after: both freeze it, then
// only one player fires missiles.
//   node harness/playthrough/repro_metroidguest.ts guest   the guest fires
//   node harness/playthrough/repro_metroidguest.ts auth    control: the authority fires
import { G, startAt, metroids, missiles, energy, locked, EV, hasEvent } from "./leg3_kit.ts";
import { Hunter } from "./leg3_hunter.ts";
import { sprites } from "../lib.ts";
import { hatches } from "./room.ts";
const who = process.argv[2] === "auth" ? "auth" : "guest";
const leg = await startAt("repro_metroidguest", 4, 14, 13);
const aAuth = leg.p.a.enemies.role === G.COOP_ROLE_AUTHORITY;
console.log(`roles: A ${leg.p.a.enemies.role} B ${leg.p.b.enemies.role} (authority is ${aAuth ? "A" : "B"})`);
const a = new Hunter(leg.A, 3), b = new Hunter(leg.B, 53);
a.noMissiles = aAuth !== (who === "auth");
b.noMissiles = !a.noMissiles;
const [auth, guest] = aAuth ? [leg.A, leg.B] : [leg.B, leg.A];
let last = "";
for (let i = 0; i < 2400 && !(hasEvent(auth, EV.M14) && hasEvent(guest, EV.M14)); i++) {
  leg.step(a.keys() ?? (i < 100 ? 0x20 : 0), b.keys() ?? (i < 100 ? 0x20 : 0));
  const f = (g: typeof auth) => { const m = metroids(g)[0]; return m ? `0x${m.id.toString(16)} hp ${m.health} ${m.frozen ? "frozen" : "free"}` : "none"; };
  const s = `authority: ${f(auth)} | guest: ${f(guest)} | missiles auth ${missiles(auth)} guest ${missiles(guest)}`;
  if (s !== last && i % 4 === 0) { console.log(`frame ${i}: ${s}`); last = s; }
}
console.log(`cleared: authority ${hasEvent(auth, EV.M14)} guest ${hasEvent(guest, EV.M14)}`);
// Afterwards: does the other game still have a live one, and its doors locked?
for (let i = 1; i <= 1200; i++) {
  leg.step(0, 0);
  if (i % 300 === 0) for (const [n, g] of [["authority", auth], ["guest", guest]] as const) {
    if (process.env.ALL) console.log("   ", n, sprites(g).map((s) => `${s.secondary ? "s" : ""}${s.id.toString(16)}@${s.x.toFixed(0)},${s.y.toFixed(0)} hp${s.health} p${s.pose.toString(16)}`).join(" "), JSON.stringify(hatches(g).map((h) => [h.type, h.locked, h.state])));
    console.log(`  +${i} ${n}: doors ${locked(g) ? "LOCKED" : "open"}, Metroids ${metroids(g).map((m) => `hp ${m.health} ${m.frozen ? "frozen" : "free"}`).join(", ") || "none"}, energy ${energy(g)}`);
  }
}
process.exit(0);
