// Leg 1's segments, in order (leg1.ts plays them).
import { G, Key, playing, sprites, type Game } from "../lib.ts";
import { Leg, gearOf, hasEvent, roomKey, samus } from "./leg.ts";
import { deoremBot } from "./boss_deorem.ts";
import { pointGoal } from "./pilot.ts";
import { mustGo, refill, rooms, saveBoth, settle, shootTunnel, take, to } from "./leg1_kit.ts";

export interface Segment { name: string; what: string; play: (l: Leg) => void | Promise<void> }

/** Deorem at its first place (0:12): it comes for a Samus with missiles under its middle, and
 *  walls them in. Three missiles in the eye; then its Charge Beam, taken by B. */
function deorem(l: Leg, second = false): void {
  const midX = 20 * 16, id = second ? G.PSPRITE_DEOREM_SECOND_LOCATION : G.PSPRITE_DEOREM_FIRST_LOCATION;
  const side = second ? -1 : 1; // which way they come from
  const eye = () => sprites(l.A).find((s) => s.secondary && s.id === G.SSPRITE_DEOREM_EYE);
  const body = () => sprites(l.A).find((s) => !s.secondary && s.id === id);
  const fa = deoremBot(l.A, 7 * l.seed, midX, 0), fb = deoremBot(l.B, 13 * l.seed, midX, 12);
  // Both beside its place first: it comes out for the first one under it, and its body walls them
  // in, so whoever is late fights its back.
  mustGo(l, l.go({ goal: () => pointGoal(midX + side * 64, 160, 12, "beside Deorem"), lead: "b" }), "to Deorem");
  const by = (g: Game) => Math.abs(samus(g).x - midX - side * 64) < 40 && samus(g).y > 130;
  l.pa.setGoal(pointGoal(midX + side * 80, 160, 12, "beside Deorem too"));
  mustGo(l, l.until(() => by(l.A) && l.pa.reached, 60 * 60, () => [l.pa.keys(), l.pb.hold()]), "both beside Deorem");
  const step = (g: Game, x: number) => ((x - samus(g).x) * side < -2 ? (side > 0 ? Key.Left : Key.Right) : 0);
  l.until(() => !!eye(), 60 * 15, () => [step(l.A, midX + side * 24), Math.abs(samus(l.A).x - midX) < 60 ? step(l.B, midX) : 0]);
  mustGo(l, !!eye(), "Deorem came out");
  l.clip("deorem", "a", 400);
  // Beaten, or gone: 15 s after the first hit it leaves, and waits at 0:19 (the retail game's rule).
  const over = () => !eye() && !body();
  mustGo(l, l.until(over, 60 * 60, () => [fa(), fb()]), `Deorem beaten or gone (body ${body()?.pose})`);
  const beaten = hasEvent(l.A, second ? G.EVENT_DEOREM_KILLED_SECOND : G.EVENT_DEOREM_SECOND);
  if (beaten) l.bosses.push(`Deorem in ${roomKey(l.A)} at frame ${l.frame}, together`);
  l.note(beaten ? "Deorem beaten" : second ? "Deorem left" : "Deorem left: it will be at 0:19");
  l.clip("deorem_down", "b", 200);
}

export const SEGMENTS: Segment[] = [
  { name: "morph", what: "a new game, the Morph Ball (A), to the first missiles", play: (l) => {
    take(l, "Morph Ball", "a", [12, 28]);
    rooms(l, [1, 2, 3, 6, 7, 12]);
    take(l, "Missile Tank 0:12", "b", [54, 6], { alone: true }); // an acid pool: A waits by the door
  } },
  { name: "deorem", what: "Deorem, and the Charge Beam (B)", play: (l) => {
    deorem(l);
    settle(l);
    // Beaten, it drops the Charge Beam (B takes it); gone, they meet it again at 0:19.
    if (hasEvent(l.A, G.EVENT_DEOREM_SECOND)) take(l, "Charge Beam", "b", [21, 9]);
  } },
  { name: "long", what: "back up 0:7 and 0:3 to the Long Beam (B)", play: async (l) => {
    rooms(l, [7, 34]);
    await saveBoth(l, 160, "b");
    rooms(l, [7, 6, 3, 4]);
    // The left half is behind a low tunnel closed by shot blocks.
    for (const who of ["a", "b"] as const) { to(l, who, 534, 144, 6); shootTunnel(l, who, -1, 150); }
    rooms(l, [5]);
    take(l, "Long Beam", "b");
    refill(l, "a");
    refill(l, "b");
  } },
  { name: "bombs", what: "the red door in 0:7, Deorem again at 0:19, the Bombs (A)", play: (l) => {
    rooms(l, [4, 3, 6, 7, 13, 14, 15, 16, 19]);
    if (!hasEvent(l.A, G.EVENT_DEOREM_SECOND)) { deorem(l, true); settle(l); }
    rooms(l, [20, 31, 24, 25], "b");
    take(l, "Bombs", "a");
    refill(l, "b");
    refill(l, "a");
  } },
];

export function endState(l: Leg): string {
  const ev = Array.from({ length: 80 }, (_, i) => i).filter((e) => hasEvent(l.A, e));
  return `A ${roomKey(l.A)} B ${roomKey(l.B)} ${JSON.stringify(gearOf(l.A))} events ${ev.join(",")}; in play ${playing(l.A)}/${playing(l.B)}`;
}
