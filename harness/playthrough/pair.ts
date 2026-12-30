// Two Samuses moving together (pilot.ts drives each): a leader goes for the goal, the other
// follows a few steps behind with a drifting gap, takes the same door by the leader's own moves, and the
// leader waits for a partner who falls behind or is still in the last room. Either can lead
// (`lead: "b"` for B to take a pickup).
import type { Game } from "../lib.ts";
import { Pilot, followGoal, doorGoal, type Goal } from "./pilot.ts";
import { samus, roomKey } from "./room.ts";

export interface DuoGoal {
  goal: (g: Game) => Goal;
  /** Who leads: "a" (default) or "b". */
  lead?: "a" | "b";
  /** The follower comes along (default), or stays where they are. */
  follow?: boolean;
  /** Frames before giving up. */
  max?: number;
}

export class Duo {
  readonly pa: Pilot;
  readonly pb: Pilot;
  private rnd: () => number;
  private gap = 40;
  private gapT = 0;
  constructor(pa: Pilot, pb: Pilot, seed = 7) {
    this.pa = pa;
    this.pb = pb;
    let s = seed >>> 0 || 1;
    this.rnd = () => ((s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 2 ** 32);
  }

  /** Runs one goal for the pair, a frame at a time through `frame(ka, kb)`. Returns true when the
   *  leader reached it (and the follower, if following through a door, is in the same room). */
  run(dg: DuoGoal, frame: (ka: number, kb: number) => void, onFrame?: () => boolean): { ok: boolean; frames: number; stuck: "a" | "b" | null } {
    const leadA = (dg.lead ?? "a") === "a";
    const L = leadA ? this.pa : this.pb, F = leadA ? this.pb : this.pa;
    const goal = dg.goal(L.g);
    L.setGoal(goal);
    const startRoom = roomKey(L.g);
    const follow = dg.follow !== false;
    let followDoor: number | null = null;
    const where = () => ({ ...samus(L.g), room: roomKey(L.g) });
    // Through a door: the follower goes for the same door from the start, a moment behind, by the
    // leader's own moves where they work for them too.
    const begin = samus(L.g), same = follow && goal.door !== undefined && roomKey(F.g) === startRoom;
    const delay = 15 + Math.floor(this.rnd() * 45);
    if (same) {
      followDoor = goal.door!;
      F.setGoal(doorGoal(F.g, goal.door!));
      F.guide = () => ({ ...begin, steps: L.track });
    } else if (follow) F.setGoal(followGoal(where, this.gap));
    else F.setGoal(null);
    const max = dg.max ?? 60 * 300;
    let waitFrames = 0;
    for (let f = 0; f < max; f++) {
      if (--this.gapT <= 0 && follow && followDoor === null) {
        this.gapT = 120 + Math.floor(this.rnd() * 240);
        this.gap = 24 + Math.floor(this.rnd() * 56);
        F.setGoal(followGoal(where, this.gap));
      }
      // The leader went through a door: the follower takes the same one.
      if (follow && followDoor === null && goal.door !== undefined && roomKey(L.g) !== startRoom && roomKey(F.g) === startRoom) {
        followDoor = goal.door;
        F.setGoal(doorGoal(F.g, goal.door));
      }
      if (followDoor !== null && roomKey(F.g) === roomKey(L.g) && roomKey(F.g) !== startRoom) {
        followDoor = null;
        F.setGoal(followGoal(where, this.gap));
      }
      // Waiting for the partner (between moves): in another room, or far behind in this one.
      const sameRoom = roomKey(L.g) === roomKey(F.g);
      const far = sameRoom && Math.hypot(samus(L.g).x - samus(F.g).x, samus(L.g).y - samus(F.g).y) > 150;
      const wait = follow && !L.reached && L.between && (far || (!sameRoom && roomKey(L.g) !== startRoom)) && waitFrames < 60 * 30;
      if (wait) waitFrames++; else if (!far && sameRoom) waitFrames = 0;
      const kl = wait ? L.hold() : L.keys(), kf = same && f < delay ? F.hold() : F.keys();
      frame(leadA ? kl : kf, leadA ? kf : kl);
      if (onFrame && onFrame()) return { ok: false, frames: f, stuck: null };
      if (L.reached && (!follow || roomKey(F.g) === roomKey(L.g) || !goal.roomOk)) return { ok: true, frames: f, stuck: null };
      if (L.stuck > 60 * 45) return { ok: false, frames: f, stuck: leadA ? "a" : "b" };
      if (F.stuck > 60 * 45 && F.goal && !F.goal.idle) return { ok: false, frames: f, stuck: leadA ? "b" : "a" };
    }
    return { ok: false, frames: max, stuck: leadA ? "a" : "b" };
  }
}
