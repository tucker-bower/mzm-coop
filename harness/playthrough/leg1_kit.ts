// What leg 1's segments share: the steps they're made of (doors, items, the co-op moments), and a
// saved pair of games per segment while the leg is being built (LEG1_DIR; never committed).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { playing } from "../lib.ts";
import { Leg, gearOf, roomKey, samus } from "./leg.ts";
import { doorGoal, doorTo, touchGoal, ballGoal, type Goal } from "./pilot.ts";
import type { Game } from "../lib.ts";

const DIR = process.env.LEG1_DIR ?? join(process.env.TMPDIR ?? "/tmp", "leg1");
export type Who = "a" | "b";
export class Stop extends Error {}
export const mustGo = (l: Leg, ok: boolean, what: string) => { if (!ok) throw new Stop(`${what}: A ${roomKey(l.A)} ${JSON.stringify(samus(l.A))} B ${roomKey(l.B)} ${JSON.stringify(samus(l.B))}`); };

/** Both through the doors to these rooms, one after another ("a:r" for another area's). */
export function rooms(l: Leg, list: (number | string)[], lead: Who = "a"): void {
  for (const r of list) {
    const g = lead === "a" ? l.A : l.B;
    const [ar, ro] = typeof r === "string" ? r.split(":").map(Number) : [undefined, r];
    const d = doorTo(g, ro, ar);
    mustGo(l, !!d, `no door to ${r} from ${roomKey(g)}`);
    mustGo(l, l.go({ goal: (gg) => doorGoal(gg, d!.id), lead }), `door to ${r}`);
  }
}
const gearStr = (g: Game) => JSON.stringify(gearOf(g));
/** One of them takes an item (a tank's block, or an item statue's ball); the other comes along,
 *  or waits where they are (`alone`: somewhere that hurts). */
export function take(l: Leg, what: string, who: Who, at?: [number, number], o: { alone?: boolean } = {}): void {
  const g = who === "a" ? l.A : l.B, was = gearStr(g);
  const taken = (q: Game) => gearStr(q) !== was;
  const goal: Goal = at ? touchGoal(at[0], at[1], taken, what) : ballGoal(taken, what);
  mustGo(l, l.go({ goal: () => goal, lead: who, follow: !o.alone }), what);
  settle(l);
  mustGo(l, gearStr(l.A) === gearStr(l.B), `${what}: shared (A ${gearStr(l.A)} B ${gearStr(l.B)})`);
}
/** Banners and status screens dismissed, both back in play. */
export function settle(l: Leg, n = 5): void {
  let calm = 0;
  for (let i = 0; i < 1800 && calm < n; i++) {
    l.step(l.pa.hold(), l.pb.hold());
    calm = playing(l.A) && playing(l.B) && l.pa.free && l.pb.free ? calm + 1 : 0;
  }
}

export function save(l: Leg, name: string): void {
  if (!process.env.LEG1_DIR) return;
  mkdirSync(DIR, { recursive: true });
  writeFileSync(join(DIR, `${name}.a`), l.A.saveState());
  writeFileSync(join(DIR, `${name}.b`), l.B.saveState());
}
export function load(l: Leg, name: string): void {
  if (!existsSync(join(DIR, `${name}.a`))) throw new Error(`no saved pair ${name} in ${DIR}`);
  l.A.loadState(new Uint8Array(readFileSync(join(DIR, `${name}.a`))));
  l.B.loadState(new Uint8Array(readFileSync(join(DIR, `${name}.b`))));
  l.note(`SET-UP: both games loaded from the saved pair "${name}"`);
  l.run(30);
}
