// A climber for the escape: plans hops over the room's standable blocks, read live (crumble blocks
// go as they're stood on), plays one hop at a time with buttons, and plans again at each landing.
// No Space Jump: it's still an unknown item here. High Jump rises 82 px (5 blocks) and the Power
// Grip takes an edge.
import { G, K, playing, samus, pose } from "./leg3_kit.ts";
import { onGround, snapTerrain, breaker, type Terrain } from "./room.ts";
import type { Game } from "../lib.ts";

const BALL = new Set([16, 17, 18, 20, 43, 49, 50]);
/** SPOSE_HANGING_ON_LEDGE to ..PULLING_YOURSELF_FORWARD (constants/samus.h). */
const HANG = new Set([21, 22, 23, 24, 25, 26, 27]);
interface Edge { x: number; y: number; hop: boolean }

/** The way over standable tiles from (x, y) to a goal, cheapest first; feet are in row y. */
export function route(t: Terrain, x0: number, y0: number, goal: (x: number, y: number) => boolean, bad: Map<string, number> = new Map()): Edge[] | null {
  const shot = (x: number, y: number) => breaker(t.behav(x, y)) === "shot";
  const free = (x: number, y: number) => !t.solid(x, y) || t.slope(x, y) || shot(x, y);
  const stand = (x: number, y: number) => free(x, y) && free(x, y - 1) && (t.floor(x, y + 1) || t.slope(x, y)) && !shot(x, y + 1);
  const id = (x: number, y: number) => y * t.w + x;
  const dist = new Map<number, number>([[id(x0, y0), 0]]), from = new Map<number, { p: number; hop: boolean }>();
  const open: number[] = [id(x0, y0)], done = new Set<number>();
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (dist.get(open[i])! < dist.get(open[bi])!) bi = i;
    const c = open.splice(bi, 1)[0];
    if (done.has(c)) continue;
    done.add(c);
    const x = c % t.w, y = (c - x) / t.w, d = dist.get(c)!;
    if (goal(x, y)) {
      const out: Edge[] = [];
      for (let q = c; from.has(q); q = from.get(q)!.p) out.push({ x: q % t.w, y: Math.floor(q / t.w), hop: from.get(q)!.hop });
      return out.reverse();
    }
    const add = (nx: number, ny: number, cost: number, hop: boolean) => {
      const n = id(nx, ny), nd = d + cost + (bad.get(`${x},${y}>${nx},${ny}`) ?? 0);
      if (nd < (dist.get(n) ?? Infinity)) { dist.set(n, nd); from.set(n, { p: c, hop }); open.push(n); }
    };
    for (const s of [-1, 1]) {
      for (const dy of [0, -1, 1]) if (stand(x + s, y + dy)) add(x + s, y + dy, 1, false);
      if (free(x + s, y) && free(x + s, y - 1) && !stand(x + s, y)) { // off an edge
        let yy = y;
        while (yy < t.h - 1 && !t.floor(x + s, yy + 1)) yy++;
        if (yy > y && stand(x + s, yy)) add(x + s, yy, 4 + (yy - y) / 2, false);
      }
    }
    for (let up = -3; up <= 5; up++) for (let dx = -6; dx <= 6; dx++) {
      if (Math.abs(dx) < 1 || !stand(x + dx, y - up)) continue;
      const y2 = y - up, top = Math.min(y2, y) - 1, s = Math.sign(dx);
      let ok = true;
      for (let yy = top; yy <= y && ok; yy++) ok = free(x, yy);
      for (let xx = x; ok && xx !== x + dx + s; xx += s) ok = free(xx, top) && free(xx, top + 1);
      if (ok) add(x + dx, y2, 4 + Math.max(0, up) ** 2 * 0.4 + Math.abs(dx) * 0.7, true);
    }
  }
  return null;
}

export class Climber {
  g: Game; goal: (x: number, y: number) => boolean; t = 0; hop = 0; at: Edge | null = null; from = ""; rest = 0; falls = 0; best = Infinity; still = 0; lx = 0; stuck = 0;
  bad = new Map<string, number>();
  constructor(g: Game, goal: (x: number, y: number) => boolean) { this.g = g; this.goal = goal; }
  tile(): { x: number; y: number } { const p = samus(this.g); return { x: Math.floor(p.x / 16), y: Math.floor((p.y + 1) / 16) - (Math.floor(p.y + 1) % 16 < 6 ? 1 : 0) }; }
  get there(): boolean { const q = this.tile(); return onGround(this.g) && this.goal(q.x, q.y); }
  keys(): number {
    const g = this.g, me = samus(g), ground = onGround(g);
    this.t++;
    if (!playing(g) || pose(g) === G.SPOSE_DYING) { this.hop = 0; return 0; }
    if (HANG.has(pose(g))) {
      this.hop = 0; this.rest = 0;
      return (g.read16(G.gSamusData + G.SD_LAST_WALL_MID_AIR + 2) & (K.Left | K.Right)) | (this.t % 12 < 3 ? K.A : 0);
    }
    if (BALL.has(pose(g))) return this.t % 12 < 3 ? K.Up : 0;
    if (this.hop > 0 && this.at) {
      this.hop++;
      const top = (this.at.y + 1) * 16, dx = this.at.x * 16 + 8 - me.x, dir = dx < 0 ? K.Left : K.Right;
      if ((this.hop > 8 && ground) || this.hop > 130) {
        const q = this.tile();
        if (Math.abs(q.x - this.at.x) > 1 || Math.abs(q.y - this.at.y) > 1) { this.falls++; const k = `${this.from}>${this.at.x},${this.at.y}`; this.bad.set(k, (this.bad.get(k) ?? 0) + 4); }
        this.hop = 0; this.at = null; return 0;
      }
      const over = me.y - top;
      // Beside the block till her feet clear it (or she's at the height to grab it), then across.
      const across = over < -2 || Math.abs(dx) > 26 || (over > 16 && over < 38);
      const a = this.hop < 45 && over > -8 ? K.A : 0;
      return a | (across && Math.abs(dx) > 3 ? dir : 0);
    }
    if (!ground) return 0;
    if (this.rest > 0) { this.rest--; return 0; }
    this.still = Math.abs(me.x - this.lx) < 0.2 ? this.still + 1 : 0;
    this.lx = me.x;
    const q = this.tile();
    if (this.goal(q.x, q.y)) return 0;
    const r = route(snapTerrain(g), q.x, q.y, this.goal, this.bad);
    if (!r || !r.length) { this.stuck++; return this.t % 40 < 20 ? K.Left : K.Right; }
    const e = r[0];
    if (e.hop) { this.at = e; this.from = `${q.x},${q.y}`; this.hop = 1; return K.A; }
    const dir = e.x < q.x ? K.Left : K.Right;
    if (this.still > 20) { this.still = 0; this.at = e; this.from = `${q.x},${q.y}`; this.hop = 1; return K.A | dir; }
    return dir | (this.t % 8 < 2 ? K.B : 0);
  }
}
