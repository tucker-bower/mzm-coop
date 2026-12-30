// Boss sweep: moving between small platforms with buttons, aiming each jump at a platform's middle.
import { K, G, pos, spose, AIR } from "./boss_ai.ts";
import type { Game } from "../lib.ts";
/** A platform: x from..to (px, its solid width), and the y Samus's feet have on it. */
export interface Plat { x0: number; x1: number; y: number }
export const mid = (p: Plat) => (p.x0 + p.x1) / 2;
const HANGING = 21, MORPHS = new Set([16, 17, 18, 20]);
export class Hopper {
  plats: Plat[]; t = 0; hold = 0; to: Plat | null = null; pressed = 0;
  constructor(plats: Plat[]) { this.plats = [...plats].sort((a, b) => a.x0 - b.x0); }
  on(g: Game): number {
    const me = pos(g);
    if (AIR.has(spose(g))) return -1;
    return this.plats.findIndex((p) => Math.abs(me.y - p.y) < 6 && me.x > p.x0 - 9 && me.x < p.x1 + 9);
  }
  /** Hanging on a ledge: A toward it pulls her up (Up only aims). */
  climb(g: Game): number {
    this.t++;
    return (g.read8(G.gSamusData + 14) & (K.Left | K.Right)) | (this.t % 12 < 3 ? K.A : 0);
  }
  /** Keys toward platform `goal`; null once standing on it within `slack` of `x` (default its middle). */
  go(g: Game, goal: number, x = mid(this.plats[goal]), slack = 5): number | null {
    this.t++;
    const me = pos(g), p = spose(g), at = this.on(g);
    if (p >= HANGING && p <= 28) return this.climb(g);
    if (MORPHS.has(p)) return this.t % 10 < 4 ? K.Up : 0;
    if (AIR.has(p)) {
      const T = this.to ?? this.plats[goal], tx = this.plats.indexOf(T) === goal ? Math.max(T.x0 + 2, Math.min(T.x1 - 2, x)) : mid(T);
      let k = 0;
      if (this.hold > 0) { this.hold--; k |= K.A; }
      const vx = ((g.read16(G.gSamusData + G.SD_X_VELOCITY) << 16) >> 16) / 128;
      const eta = tx - (me.x + vx * 4);
      if (Math.abs(eta) > 3) k |= eta < 0 ? K.Left : K.Right;
      return k;
    }
    if (at === goal) { this.to = null; const dx = x - me.x; if (Math.abs(dx) <= slack) return null; return dx < 0 ? K.Left : K.Right; }
    const dir = mid(this.plats[goal]) < me.x ? -1 : 1, key = dir < 0 ? K.Left : K.Right;
    if (at >= 0) {
      const next = this.plats[at + dir], here = this.plats[at];
      this.to = next;
      const edge = dir < 0 ? me.x - here.x0 : here.x1 - me.x;
      const gap = dir < 0 ? here.x0 - next.x1 : next.x0 - here.x1;
      if (edge > 6) return key; // up to the edge
      this.hold = gap <= 34 ? 9 : gap <= 70 ? 11 : 18;
      return key | K.A;
    }
    // Fallen: back up to the nearest platform toward the goal (or any).
    const c = this.plats.filter((q) => q.y < me.y - 8).sort((a, b) => Math.abs(mid(a) - me.x) - Math.abs(mid(b) - me.x))[0];
    if (!c) return key;
    const off = mid(c) - me.x, w = (c.x1 - c.x0) / 2 + 14;
    // Stand beside it, then jump up and over its edge.
    if (Math.abs(off) < w) return off > 0 ? K.Left : K.Right;
    if (Math.abs(off) > w + 14) return (off < 0 ? K.Left : K.Right) | (this.t % 30 < 14 ? K.A : 0);
    this.to = c; this.hold = 30;
    return this.t % 4 < 2 ? K.A : 0;
  }
}
