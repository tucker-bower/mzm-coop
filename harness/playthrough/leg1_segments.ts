// Leg 1's segments, in order (leg1.ts plays them).
import { G, playing, sprites, type Game } from "../lib.ts";
import { Leg, gearOf, hasEvent, roomKey, samus } from "./leg.ts";
import { deoremBot } from "./boss_deorem.ts";
import { pointGoal, type Goal } from "./pilot.ts";
import { mustGo, rooms, settle, take } from "./leg1_kit.ts";

export interface Segment { name: string; what: string; play: (l: Leg) => void | Promise<void> }

/** DEOREM_POSE_WAITING_FOR_FIGHT (deorem.c). */
const DEOREM_WAITS = 8;

/** Deorem at its first place (0:12): it comes for a Samus with missiles under its middle, and
 *  walls them in. Three missiles in the eye; then its Charge Beam, taken by B. */
function deorem(l: Leg): void {
  const midX = 20 * 16;
  const eye = () => sprites(l.A).find((s) => s.secondary && s.id === G.SSPRITE_DEOREM_EYE);
  const body = () => sprites(l.A).find((s) => !s.secondary && s.id === G.PSPRITE_DEOREM_FIRST_LOCATION);
  const fa = deoremBot(l.A, 7 * l.seed, midX, 0), fb = deoremBot(l.B, 13 * l.seed, midX, 12);
  // Both to its place; it comes out for the first one under it.
  const out = (g: Game) => { const d = sprites(g).find((s) => !s.secondary && s.id === G.PSPRITE_DEOREM_FIRST_LOCATION); return !d || d.pose !== DEOREM_WAITS; };
  const under: Goal = { ...pointGoal(midX, 160, 8, "under Deorem"), reached: out };
  mustGo(l, l.go({ goal: () => under }), "to Deorem");
  l.until(() => !!eye(), 60 * 10, () => [fa(), fb()]);
  mustGo(l, !!eye(), "Deorem came out");
  l.clip("deorem", "a", 400);
  const dead = l.until(() => !eye() && hasEvent(l.A, G.EVENT_DEOREM_FIRST) && hasEvent(l.A, G.EVENT_DEOREM_SECOND), 60 * 60, () => [fa(), fb()]);
  mustGo(l, dead, `Deorem beaten (body ${body()?.pose})`);
  l.bosses.push(`Deorem in 0:12 at frame ${l.frame}, together`);
  l.clip("deorem_down", "b", 200);
}

export const SEGMENTS: Segment[] = [
  { name: "morph", what: "a new game, the Morph Ball (A), to the first missiles", play: (l) => {
    take(l, "Morph Ball", "a", [12, 28]);
    rooms(l, [1, 2, 3, 6, 7, 12]);
    take(l, "Missile Tank 0:12", "b", [54, 6]);
  } },
  { name: "deorem", what: "Deorem, and the Charge Beam (B)", play: (l) => {
    deorem(l);
    settle(l);
  } },
];

export function endState(l: Leg): string {
  const ev = Array.from({ length: 80 }, (_, i) => i).filter((e) => hasEvent(l.A, e));
  return `A ${roomKey(l.A)} B ${roomKey(l.B)} ${JSON.stringify(gearOf(l.A))} events ${ev.join(",")}; in play ${playing(l.A)}/${playing(l.B)}`;
}
