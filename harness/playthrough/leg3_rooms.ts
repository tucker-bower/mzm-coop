// Leg 3's Metroid rooms: both players sweep a room, freeze and missile what wakes, and leave by
// the next door. Buttons only. Workaround for #64 (hits on a frozen Metroid aren't shared, and
// only the player who kills the last one gets the doors released): both fire at every Metroid,
// and a player is "clear" when their own game's doors are released.
import { K, playing, samus, roomKey, hasEvent, locked, metroids, energy, missiles, supers, type Metroid } from "./leg3_kit.ts";
import { Hunter } from "./leg3_hunter.ts";
import { Pilot, doorGoal, doorTo, pointGoal } from "./pilot.ts";
import type { Leg } from "./leg.ts";
import type { Game } from "../lib.ts";

/** Clears the Metroid room both are in. Returns whether both games' doors are released. */
export function clearRoom(leg: Leg, event: number, seed: number, max = 60 * 150): boolean {
  const hs = [new Hunter(leg.A, seed), new Hunter(leg.B, seed + 50)];
  const ps = [leg.pa, leg.pb], gs = [leg.A, leg.B];
  const clear = (g: Game) => hasEvent(g, event) && !locked(g);
  const goalOf = ["", ""];
  const start = leg.frame;
  const key = (i: number): number => {
    const g = gs[i], p: Pilot = ps[i];
    if (!playing(g)) return p.hold();
    const k = hs[i].keys();
    if (k !== null) { if (goalOf[i]) { p.setGoal(null); goalOf[i] = ""; } return k; }
    // Nothing awake in view: go and wake the nearest one left.
    const me = samus(g);
    const m = metroids(g).sort((a: Metroid, b: Metroid) => Math.hypot(a.px - me.x, a.py - me.y) - Math.hypot(b.px - me.x, b.py - me.y))[0];
    if (!m) return p.hold();
    const want = `${m.slot}`;
    if (goalOf[i] !== want || p.reached) { goalOf[i] = want; p.setGoal(pointGoal(m.px, m.py + 32, 70, `metroid${m.slot}`)); }
    return p.keys();
  };
  while (leg.frame - start < max && !(clear(leg.A) && clear(leg.B))) {
    leg.step(key(0), key(1));
    if ((leg.frame - start) % 900 === 0) leg.note(`  ${gs.map((g, i) => `${"AB"[i]} ${samus(g).x | 0},${samus(g).y | 0} e${energy(g)} m${missiles(g)} s${supers(g)} left ${metroids(g).map((m) => `${m.px | 0},${m.py | 0}:hp${m.health}${m.frozen ? "F" : ""}`).join(" ") || "none"}`).join(" | ")}`);
  }
  const ok = clear(leg.A) && clear(leg.B);
  leg.note(`${roomKey(leg.A)} ${ok ? "cleared" : "NOT CLEARED"} in ${leg.frame - start} f; latches A ${hs[0].latches} B ${hs[1].latches}; missiles A ${hs[0].stats.missiles} B ${hs[1].stats.missiles}; doors A ${locked(leg.A) ? "locked" : "open"} B ${locked(leg.B) ? "locked" : "open"}`);
  for (const p of ps) p.setGoal(null);
  return ok;
}

/** Both through the door to `room`. */
export function through(leg: Leg, room: number, lead: "a" | "b" = "a"): boolean {
  const d = doorTo(lead === "a" ? leg.A : leg.B, room);
  if (!d) throw new Error(`no door to ${room} from ${roomKey(leg.A)}`);
  return leg.go({ goal: (g) => doorGoal(g, d.id), lead, max: 60 * 90 }, `to 4:${room}`);
}
void K;
