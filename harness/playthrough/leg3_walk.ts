// A light walker for Tourian: waypoints per room (blocks), by buttons, with no search. Runs,
// jumps what blocks it, drops down gaps, shoots or bombs a floor, opens and takes doors. The
// shared navigator (pilot.ts) plans by playing moves in a scratch game; here that took minutes
// for a flat hallway, and these rooms need little.
import { K, G, playing, samus, roomKey, pose, vy } from "./leg3_kit.ts";
import { onGround, hatches, terrain, areaDoors, area } from "./room.ts";
import { HATCH_MISSILE } from "../../web/src/generated/game.ts";
import type { Game } from "../lib.ts";

const BALL = new Set([16, 17, 18, 20, 43, 49, 50]);
/** x, y: the block column, and the row her feet stand on. `do`: how to get through the floor there. */
export interface Way { x: number; y: number; do?: "shootDown" | "bomb"; r?: number }
const w = (x: number, y: number, d?: Way["do"], r?: number): Way => ({ x, y, do: d, r });

/** Ways through Tourian's rooms, "from>to" (rooms). The door itself comes after the last point. */
export const WAYS: Record<string, Way[]> = {
  "13>14": [w(13, 9), w(9, 18)],
  "14>15": [w(8, 10)],
  "15>1": [w(11, 41), w(13, 37)],
  "1>19": [w(12, 9), w(21, 9), w(28, 6), w(35, 7), w(42, 6), w(48, 9), w(53, 6), w(58, 8), w(63, 6), w(71, 7)],
  "19>18": [w(10, 18), w(21, 18), w(22, 13), w(26, 9)],
  "18>2": [w(10, 8, "shootDown"), w(10, 17)],
  "2>16": [w(14, 12), w(5, 17), w(14, 22), w(5, 27), w(14, 32), w(5, 36), w(8, 48)],
  "16>6": [w(15, 10, "bomb"), w(15, 19, "bomb"), w(15, 30), w(9, 24), w(13, 19), w(10, 15), w(13, 10)],
};

/** Which way a room's points run, to find her place again after a fight. */
const RUNS: Record<string, "down" | "right"> = { "13>14": "down", "2>16": "down", "1>19": "right" };

export class Walker {
  g: Game; t = 0; i = 0; still = 0; lx = 0; jumpT = 0; since = 0; ways: Way[]; door: number; start: string; dir = 0; name: string;
  stuckAt: string[] = [];
  constructor(g: Game, ways: Way[], door: number, name = "") { this.name = name; this.g = g; this.ways = ways; this.door = door; this.start = roomKey(g); }
  get left(): boolean { return roomKey(this.g) !== this.start; }
  /** All the points are done: only the door is left. */
  get atDoor(): boolean { return this.i >= this.ways.length; }
  /** `openDoor` false: stop after the last point (a room still locked). */
  keys(openDoor = true): number {
    const g = this.g;
    this.t++;
    if (!playing(g) || this.left || pose(g) === G.SPOSE_DYING) return 0;
    const me = samus(g), ground = onGround(g), ball = BALL.has(pose(g));
    const moved = Math.abs(me.x - this.lx) > 0.2;
    this.lx = me.x;
    this.still = moved || !ground ? 0 : this.still + 1;
    this.since++;
    const way = this.ways[this.i];
    if (!way) return openDoor ? this.throughDoor(me, ground, ball) : ball ? (this.t % 12 < 3 ? K.Up : 0) : 0;
    const tx = way.x * 16 + 8, ty = (way.y + 1) * 16, dx = tx - me.x, dy = ty - me.y;
    if (this.since > 420) { this.stuckAt.push(`${roomKey(g)} way ${this.i} at ${me.x | 0},${me.y | 0}`); this.locate(); return 0; }
    if (way.do) {
      if (dy < -8) { this.next(); return 0; } // through it
      if (Math.abs(dx) > 5 && Math.abs(dy) < 24) return ball ? this.press(K.Up) : dx < 0 ? K.Left : K.Right;
      if (way.do === "bomb") return !ball ? this.press(K.Down) : this.t % 60 === 0 ? K.B : 0;
      return this.t % 50 < 10 ? K.A : this.t % 50 < 40 ? K.Down | (this.t % 6 < 2 ? K.B : 0) : 0;
    }
    const after = this.ways[this.i + 1];
    if (Math.abs(dx) < (way.r ?? 8) && ((Math.abs(dy) < 10 && ground) || (dy <= 4 && dy > -200 && !!after && after.y > way.y))) { this.next(); return 0; }
    if (ball) return this.press(K.Up);
    return this.move(dx, dy, ground);
  }
  /** After a fight (or stuck): the first point still ahead of where she is now. */
  locate(): void {
    const p = samus(this.g), row = Math.floor((p.y + 2) / 16) - 1, col = Math.floor(p.x / 16), run = RUNS[this.name];
    this.since = 0; this.jumpT = 0;
    if (!run) { if (this.i > 0 && this.i < this.ways.length) this.i--; return; }
    const i = this.ways.findIndex((q) => (run === "down" ? q.y > row : q.x > col));
    this.i = i < 0 ? this.ways.length : i;
  }
  private next(): void { this.i++; this.since = 0; this.jumpT = 0; }
  private press(k: number): number { return this.t % 12 < 3 ? k : 0; }
  private move(dx: number, dy: number, ground: boolean): number {
    const g = this.g;
    let dir = Math.abs(dx) < 4 ? 0 : dx < 0 ? K.Left : K.Right;
    if (this.jumpT > 0) {
      this.jumpT--;
      // Rising beside a ledge: up first, then over it.
      return (vy(g) >= 0 || this.jumpT > 0 ? K.A : 0) | dir;
    }
    const up = dy < -12 && Math.abs(dx) < 90;
    // A gap ahead that isn't the way down: jump it.
    const t = terrain(g), ax = Math.floor((this.g ? samus(g).x + Math.sign(dx) * 14 : 0) / 16), fy = Math.floor((samus(g).y + 4) / 16);
    const gap = ground && dy < 12 && Math.abs(dx) > 20 && !t.floor(ax, fy) && !t.floor(ax, fy + 1);
    if (ground && (this.still > 5 || up || gap)) { this.jumpT = 34; return K.A | dir; }
    if (!ground && Math.abs(dx) < 4) dir = 0;
    return dir;
  }
  private throughDoor(me: { x: number; y: number }, ground: boolean, ball: boolean): number {
    const g = this.g, d = areaDoors(g, area(g))[this.door];
    if (ball) return this.press(K.Up);
    const left = d.x0 < terrain(g).w / 2, dir = left ? K.Left : K.Right;
    const edge = (left ? d.x1 + 1 : d.x0) * 16, dist = Math.abs(me.x - edge);
    const floor = (d.y1 + 1) * 16, high = me.y > floor + 6;
    const h = hatches(g).find((q) => q.door === this.door);
    const shut = !!h && h.state === 0;
    const arm = h?.type === HATCH_MISSILE || h?.type === HATCH_MISSILE + 1 ? K.R : 0;
    if (shut) {
      if (dist > 100) return this.move(edge - me.x, 0, ground) | (this.t % 8 < 2 ? K.B : 0) | arm;
      if (dist < 40) return left ? K.Right : K.Left;
      const right = (g.read16(G.gSamusData + G.SD_LAST_WALL_MID_AIR + 2) & K.Right) !== 0;
      if (right === left) return dir;
      return (high && this.t % 60 < 30 ? K.A : 0) | (this.t % 6 < 2 ? K.B : 0) | arm;
    }
    if (high && ground && dist < 80) { this.jumpT = 34; return K.A; }
    if (this.jumpT > 0) { this.jumpT--; return K.A | (me.y < floor + 2 || this.jumpT < 16 ? dir : 0); }
    return dir | (ground && this.still > 5 ? K.A : 0);
  }
}
