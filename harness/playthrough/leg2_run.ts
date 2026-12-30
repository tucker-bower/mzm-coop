// Leg 2's runner: both players over a list of goals (doors, spots, items), each driven by the
// navigator (leg2_nav.ts) in the linked games. They set off a moment apart, wait for each other at
// each goal, and plan again whenever the real game drifts from the plan (an enemy, the partner).
import { G, Key as K, playing, type Game } from "../lib.ts";
import { Mailbox } from "../../web/src/link/mailbox.ts";
import { Leg, gear, setEvent, hasEvent, gearOf, type Gear } from "./leg.ts";
import { samus, roomKey, pose, energy } from "./room.ts";
import * as N from "./leg2_nav.ts";

export { G, K, N, gear, setEvent, hasEvent, gearOf, samus, roomKey, pose, energy, playing };
export type Who = "a" | "b";
export type GoalOf = (g: Game) => N.NavGoal;
export const D = (id: number, extra: Partial<N.NavGoal> = {}): GoalOf => (g) => N.door(g, id, extra);
export const S = (x: number, y: number, extra: Partial<N.NavGoal> = {}): GoalOf => (g) => N.spot(x, y, extra);
export const I = (x: number, y: number, extra: Partial<N.NavGoal> = {}): GoalOf => (g) => N.item(g, x, y, extra);

/** One player following plans. */
export class Mover {
  g: Game; name: string;
  goal: N.NavGoal | null = null;
  reached = false;
  plans = 0; simFrames = 0;
  /** What was played for this goal, for the partner to try first. */
  trail: N.Step[] = [];
  trailFrom = { x: 0, y: 0 };
  lead: Mover | null = null;
  private q: N.Step[] = [];
  private at = 0;
  private seed = 1;
  private t = 0;
  fails = 0;
  constructor(g: Game, name: string) { this.g = g; this.name = name; }
  set(goal: N.NavGoal | null, lead: Mover | null = null): void {
    this.goal = goal; this.reached = goal === null; this.q = []; this.at = 0; this.trail = []; this.trailFrom = samus(this.g); this.lead = lead; this.fails = 0; this.seed = 1;
  }
  keys(): number {
    const g = this.g;
    this.t++;
    if (g.read16(G.gMainGameMode) === G.GM_MAP_SCREEN || N.banner(g)) return this.t % 30 < 2 && this.t % 90 > 30 ? K.A : 0;
    if (!this.goal || this.reached) return 0;
    if (this.goal.reached(g)) { this.reached = true; return 0; }
    if (!playing(g) || pose(g) === G.SPOSE_DYING) { this.q = []; this.at = 0; return 0; }
    let s = this.q[0];
    if (s && this.at >= s.keys.length) {
      const p = samus(g);
      this.trail.push(s);
      this.q.shift(); this.at = 0;
      if (Math.abs(p.x - s.x) > 6 || Math.abs(p.y - s.y) > 6) this.q = [];
      s = this.q[0];
    }
    if (!s) {
      let first: N.Step[] | undefined;
      if (this.lead && !this.trail.length && this.lead.trail.length) {
        const f = this.lead.trailFrom, p = samus(g);
        if (Math.hypot(f.x - p.x, f.y - p.y) < 8) first = this.lead.trail;
      }
      const p = N.plan(g, this.goal, { chunk: 30, seed: this.seed, first, budget: 30000 + 20000 * Math.min(3, this.fails) });
      this.plans++; this.simFrames += p.cached ? 0 : p.frames;
      if (process.env.NAVLOG) console.log(`   ${this.name} ${roomKey(g)} ${this.goal.name} @${JSON.stringify(samus(g))} found ${p.found} h ${p.h0.toFixed(0)}->${p.h.toFixed(0)} sim ${p.cached ? "cached" : p.frames} nodes ${p.nodes} play ${p.steps.reduce((n, q) => n + q.keys.length, 0)} | ${p.steps.slice(-8).map((q) => q.name).join(" ")}`);
      this.q = p.steps; this.at = 0;
      if (!p.found && !(p.h0 - p.h >= 2)) { this.fails++; this.seed++; } else this.fails = 0;
      s = this.q[0];
      if (!s) return 0;
    }
    return s.keys[this.at++];
  }
}

export interface GoOpts { lead?: Who; gap?: number; max?: number; solo?: boolean }
export class Run {
  leg: Leg; a: Mover; b: Mover;
  constructor(leg: Leg) { this.leg = leg; this.a = new Mover(leg.A, "A"); this.b = new Mover(leg.B, "B"); }
  /** Set-up (memory): both with the kit and events, in a room by a door [area, room, door]. */
  static async start(name: string, kit: Gear, events: number[], at: [number, number, number], o: { seed?: number } = {}): Promise<Run> {
    await N.initNav();
    const leg = await Leg.start(name, o);
    for (const g of [leg.A, leg.B]) {
      gear(g, kit);
      for (const e of events) setEvent(g, e);
      // The unknown items a normal run holds by now (Plasma Beam, Space Jump): owned, not usable.
      const E = G.gEquipment;
      g.write8(E + G.EQ_BEAMS, g.read8(E + G.EQ_BEAMS) | UNKNOWN.beams); g.write8(E + G.EQ_SUIT, g.read8(E + G.EQ_SUIT) | UNKNOWN.misc);
    }
    for (const g of [leg.A, leg.B]) Mailbox.of(g).command(G.COOP_CMD_WARP, ...at);
    leg.until(() => [leg.A, leg.B].every((g) => playing(g) && roomKey(g) === `${at[0]}:${at[1]}`), 1500);
    leg.run(40);
    leg.note(`set-up: A ${roomKey(leg.A)} ${JSON.stringify(samus(leg.A))} B ${roomKey(leg.B)} ${JSON.stringify(samus(leg.B))} ${JSON.stringify(gearOf(leg.A))}; events ${events.join(",")}`);
    return new Run(leg);
  }
  /** Both to a goal; `lead` goes first, the other sets off `gap` frames later. */
  go(goal: GoalOf, o: GoOpts = {}): boolean {
    const L = o.lead === "b" ? this.b : this.a, F = L === this.a ? this.b : this.a, leg = this.leg;
    const t0 = leg.frame, w0 = Date.now(), from = roomKey(L.g), e0 = [energy(L.g), energy(F.g)];
    L.set(goal(L.g)); F.set(null);
    const name = L.goal!.name, max = o.max ?? 60 * 240;
    while (leg.frame - t0 < max) {
      if (!o.solo && !F.goal && leg.frame - t0 >= (o.gap ?? 28)) F.set(goal(F.g), L);
      const kl = L.keys(), kf = F.keys();
      if (L === this.a) leg.step(kl, kf); else leg.step(kf, kl);
      if (L.fails > 5 || F.fails > 5) break;
      if (L.reached && (o.solo || (F.goal && F.reached)) && playing(L.g) && playing(F.g) && !N.banner(L.g) && !N.banner(F.g)) {
        leg.note(`${from} ${name}: ok ${leg.frame - t0} f, plans ${L.plans}+${F.plans}, sim ${L.simFrames}+${F.simFrames}, ${((Date.now() - w0) / 1000).toFixed(1)} s, energy ${e0} -> ${energy(L.g)},${energy(F.g)}`);
        for (const m of [L, F]) { m.plans = 0; m.simFrames = 0; m.set(null); }
        leg.run(6);
        return true;
      }
    }
    leg.note(`${from} ${name}: STUCK L ${L.name} ${L.reached} ${roomKey(L.g)} ${JSON.stringify(samus(L.g))} fails ${L.fails}; F ${F.reached} ${roomKey(F.g)} ${JSON.stringify(samus(F.g))} fails ${F.fails}`);
    return false;
  }
  /** Goals one after another; stops at the first that fails. */
  route(list: (GoalOf | [GoalOf, GoOpts])[]): boolean {
    for (const e of list) { const [goal, o] = Array.isArray(e) ? e : [e, {}]; if (!this.go(goal, o)) return false; }
    return true;
  }
}
export interface Step { goal?: GoalOf; o?: GoOpts; door?: number; got?: Partial<Gear>; events?: number[]; run?: (r: Run) => boolean; name?: string }
/** Both hold a direction (firing at what's ahead) until each is `done`: a Speed Booster run, through doors. */
export function sprint(r: Run, dir: number, done: (g: Game) => boolean, max = 900, gap = 18): boolean {
  const t0 = r.leg.frame;
  let ok = false;
  for (let i = 0; i < max && !ok; i++) {
    const k = [r.leg.A, r.leg.B].map((g, w) => (done(g) || i < w * gap ? 0 : dir | (i % 6 === 0 ? K.B : 0)));
    r.leg.step(k[0], k[1]);
    ok = [r.leg.A, r.leg.B].every((g) => done(g) && playing(g));
  }
  r.leg.note(`sprint: ${ok ? "ok" : "FAILED"} ${r.leg.frame - t0} f, A ${roomKey(r.leg.A)} ${JSON.stringify(samus(r.leg.A))} B ${roomKey(r.leg.B)} ${JSON.stringify(samus(r.leg.B))}`);
  return ok;
}
/** Story events a normal run has just after Kraid, by constants/event.h's order. */
const UNKNOWN = { beams: 0x08, misc: 0x04 };
export const AFTER_KRAID = [3, 8, 9, 10, 16, 20, 22, 24, 25, 26, 27, 28, 29, 30, 32, 46];
export const KIT0: Gear = { energy: 499, missiles: 60, beams: 0x93, misc: 0xc0 };
