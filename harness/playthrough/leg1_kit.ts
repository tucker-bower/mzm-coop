// What leg 1's segments share: the steps they're made of (doors, items, the co-op moments), and a
// saved pair of games per segment while the leg is being built (LEG1_DIR; never committed).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { playing, sprites, G, Key, type Game } from "../lib.ts";
import { Leg, gearOf, roomKey, samus } from "./leg.ts";
import { doorGoal, doorTo, touchGoal, ballGoal, pointGoal, type Goal } from "./pilot.ts";
import { refillHand, SPOSE_GRABBED } from "./statues.ts";
import { pose, energy } from "./room.ts";
import { world, worldDiff, pairFromSaves } from "./sys_lib.ts";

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

const only = (who: Who, k: number, other = 0): [number, number] => (who === "a" ? [k, other] : [other, k]);
const pilotOf = (l: Leg, who: Who) => (who === "a" ? l.pa : l.pb);
/** One of them walks to a point while the other waits. */
export function to(l: Leg, who: Who, x: number, y: number, r = 8): void {
  const p = pilotOf(l, who), q = pilotOf(l, who === "a" ? "b" : "a");
  p.setGoal(pointGoal(x, y, r));
  mustGo(l, l.until(() => p.reached, 60 * 90, () => only(who, p.keys(), q.hold())), `${who.toUpperCase()} to ${x},${y}`);
}
/** Crouched before a low tunnel closed by shot blocks: shoot it clear, then roll through. */
export function shootTunnel(l: Leg, who: Who, dir: number, roll: number): void {
  const d = dir > 0 ? Key.Right : Key.Left, seq: number[] = [];
  const add = (k: number, n: number) => { for (let i = 0; i < n; i++) seq.push(k); };
  add(d, 3); add(0, 10); add(Key.Down, 3); add(0, 12);
  for (let i = 0; i < 4; i++) { add(Key.B, 2); add(0, 16); }
  add(Key.Down, 3); add(0, 12); add(d, roll);
  for (const k of seq) l.step(...only(who, k));
}
/** Into a used statue's hand as a ball: full energy and ammo. */
export function refill(l: Leg, who: Who): void {
  const g = who === "a" ? l.A : l.B, p = pilotOf(l, who), q = pilotOf(l, who === "a" ? "b" : "a");
  settle(l, 60); // its arm waits a moment after the item
  mustGo(l, !!refillHand(g), "a statue to refill at");
  const still = (gg: Game) => pose(gg) === SPOSE_GRABBED;
  const h = refillHand(g)!, was = `${energy(g)}/${g.read16(G.gEquipment + G.EQ_CUR_MISSILES)}`;
  p.setGoal({ name: "refill", cells: () => [{ x: Math.floor(h.x / 16), y: Math.floor((h.y - 1) / 16), m: 1 }], reached: still });
  mustGo(l, l.until(() => still(g), 60 * 60, () => only(who, p.keys(), q.hold())), `${who.toUpperCase()} into the statue's hand`);
  l.until(() => !still(g), 60 * 20);
  p.setGoal(null);
  l.note(`${who.toUpperCase()} refilled at the statue: ${was} -> ${energy(g)}/${g.read16(G.gEquipment + G.EQ_CUR_MISSILES)}`);
}
/** Both save at the room's station (x in pixels), `first` first; then a fresh pair loaded from the
 *  two files must be the same world. */
export async function saveBoth(l: Leg, x: number, first: Who): Promise<void> {
  const cursor = (g: Game) => sprites(g).some((s) => s.secondary && s.id === G.SSPRITE_SAVE_YES_NO_CURSOR);
  for (const who of [first, first === "a" ? "b" : "a"] as Who[]) {
    const g = who === "a" ? l.A : l.B, host = l.p[who], n = host.jointSave.stats.saved;
    const walk = (i: number) => (Math.abs(samus(g).x - x) < 2 ? 0 : i % 3 === 0 || Math.abs(samus(g).x - x) > 12 ? (samus(g).x < x ? Key.Right : Key.Left) : 0);
    let i = 0;
    mustGo(l, l.until(() => cursor(g), 60 * 20, () => only(who, walk(i++))), `${who.toUpperCase()} on the save station`);
    l.run(40);
    l.step(...only(who, Key.A));
    mustGo(l, l.until(() => host.jointSave.stats.saved > n, 300), `${who.toUpperCase()} saved`);
    let j = 0;
    l.until(() => pose(g) !== G.SPOSE_SAVING_LOADING_GAME, 600, () => only(who, j++ % 30 < 2 ? Key.A : 0));
    l.run(30);
    // Off the station, to make room.
    l.run(30, ...only(who, who === "a" ? Key.Left : Key.Right));
  }
  l.clip("save", "a", 1);
  const live = world(l.A), L = await pairFromSaves(l.A.saveData(), l.B.saveData());
  L.w.run(240);
  const la = world(L.w.p.a.game), lb = world(L.w.p.b.game);
  const bad = [...worldDiff(la, lb), ...worldDiff(la, live).filter((s) => !s.startsWith("map"))];
  if (!L.okA || !L.okB) bad.push(`boot A ${L.okA} B ${L.okB}`);
  L.w.p.done();
  if (bad.length) l.bug(`loaded from the saves in ${roomKey(l.A)}: ${bad.slice(0, 5).join("; ")}`);
  l.feature("save station", `both saved in ${roomKey(l.A)}, ${first.toUpperCase()} first; loaded from the files: ${bad.length ? "DIFFERENT" : "the same world"}`);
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
