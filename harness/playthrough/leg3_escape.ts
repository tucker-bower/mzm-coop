// Leg 3's escape (4:5 to the gunship) for both players, on one timer. Buttons only.
import { G, K, playing, samus, roomKey, energy, pose, sprites, hasEvent, EV } from "./leg3_kit.ts";
import { Climber } from "./leg3_climb.ts";
import { Walker } from "./leg3_walk.ts";
import { onGround } from "./room.ts";
import type { Leg } from "./leg.ts";
import type { Game } from "../lib.ts";
import { readEscape } from "../../web/src/link/escape.ts";

/** Set-up only: the escape's timer, as Mother Brain's message starts it (its particle). */
export function startEscape(g: Game): void {
  for (let i = 0; i < G.PARTICLE_SLOTS; i++) {
    const at = G.gParticleEffects + i * G.PARTICLE_SIZE;
    if (g.read8(at + G.PARTICLE_STATUS) & 1) continue;
    g.write8(at + G.PARTICLE_EFFECT, G.PE_ESCAPE); g.write8(at + G.PARTICLE_STAGE, 0); g.write8(at + G.PARTICLE_STATUS, 1);
    return;
  }
  throw new Error("no free particle");
}
export const left = (g: Game) => readEscape(g).left;
const where = (g: Game) => `${roomKey(g)} ${samus(g).x | 0},${samus(g).y | 0} p${pose(g)} e${energy(g)} t${(left(g) / 100).toFixed(1)}`;

/** One room: each climbs to `goal`, then `leave` says the keys that take her out of it. */
export function climbRoom(leg: Leg, next: string, goal: (x: number, y: number) => boolean, leave: (g: Game) => () => number, max = 60 * 100): boolean {
  const from = roomKey(leg.A), gs = [leg.A, leg.B], c = gs.map((g) => new Climber(g, goal)), out = gs.map(leave), start = leg.frame;
  const arrived = [false, false];
  const key = (i: number) => {
    const g = gs[i];
    if (roomKey(g) !== from || !playing(g)) return 0;
    if (c[i].there) arrived[i] = true;
    if (arrived[i] && samus(g).y > 0 && !c[i].there && !onGround(g) && pose(g) !== 0) arrived[i] = c[i].there;
    return arrived[i] ? out[i]() : c[i].keys();
  };
  while (leg.frame - start < max && !gs.every((g) => roomKey(g) === next && playing(g))) {
    leg.step(key(0), key(1));
    if (process.env.V && (leg.frame - start) % 300 === 0) leg.note(`  A ${where(leg.A)} falls ${c[0].falls} | B ${where(leg.B)} falls ${c[1].falls}`);
    if (!(readEscape(leg.A).bits & G.COOP_ESCAPE_RUNNING) && !(readEscape(leg.B).bits & G.COOP_ESCAPE_RUNNING)) break;
  }
  const ok = gs.every((g) => roomKey(g) === next);
  leg.note(`${from}>${next} ${ok ? "ok" : "FAILED"} in ${leg.frame - start} f; falls ${c.map((q) => q.falls)}; A ${where(leg.A)} | B ${where(leg.B)}`);
  if (ok) leg.run(20);
  return ok;
}
/** Up on the elevator's plate. */
export const lift = (_g: Game) => () => K.Up;
/** By a door of this room. */
export const door = (id: number) => (g: Game) => { const w = new Walker(g, [], id); return () => w.keys(); };
void sprites; void hasEvent; void EV;
