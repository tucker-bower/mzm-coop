// The cost field leg 2's navigator steers by: the way from every block (standing or in the ball) to
// the goal, over the room as it is now, for what she can do (jump height, Power Grip's ledges, bomb
// jumps as a last resort, what each weapon breaks). Optimistic: the search plays the real moves.
import { breaker, BEH, CLIP, type Terrain } from "./room.ts";

export interface Can { morph: boolean; bombs: boolean; hiJump: boolean; grip: boolean; speed: boolean; screw: boolean; varia: boolean; missiles: boolean; supers: boolean; pbs: boolean }
export const STAND = 0, BALL = 1;
export interface PathCell { x: number; y: number; m: number }
export interface L2Field {
  value(px: number, py: number, m: number): number;
  path(px: number, py: number, m: number, n: number): PathCell[];
  /** What has to break for her body to be here, if anything. */
  breaks(x: number, y: number, m: number): string | null;
}

export function leg2Field(t: Terrain, ab: Can, goal: { x: number; y: number; m?: number }[], avoid?: (x: number, y: number) => boolean, soft?: Set<number>): L2Field {
  const W = t.w, H = t.h, n = W * H, id = (x: number, y: number, m: number) => (m * H + y) * W + x;
  const goals = new Set(goal.map((c) => c.y * W + c.x));
  const block = new Float64Array(n * 2), why: (string | null)[] = new Array(n).fill(null);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, b = t.behav(x, y), ty = t.type(x, y), br = breaker(b);
    let c = 0;
    if (br) {
      why[i] = br;
      c = br === "shot" ? 3 : br === "crumble" ? 1 : br === "bomb" ? (ab.bombs ? 6 : Infinity) : br === "missile" ? (ab.missiles ? 6 : Infinity) : br === "super" ? (ab.supers ? 6 : Infinity)
        : br === "pb" ? (ab.pbs ? 12 : Infinity) : br === "screw" ? (ab.screw ? 2 : Infinity) : ab.speed ? 8 : Infinity;
    } else if (b >= BEH.HIDDEN_TANK_FIRST && b < BEH.TANK_FIRST) { c = 3; why[i] = "shot"; }
    else if (ty === CLIP.DOOR) c = b === BEH.GRAY_DOOR ? 40 : 2;
    else if (ty === CLIP.TANK) c = 0;
    else if (t.solid(x, y)) c = t.slope(x, y) ? 0.3 : Infinity;
    if (soft?.has(i) && c === Infinity) { c = 3; why[i] = "shot"; }
    if (b === BEH.LAVA) c += ab.varia ? 0.4 : 4;
    if (b === BEH.STRONG_ACID || b === BEH.WEAK_ACID) c += 4;
    if (goals.has(i)) c = Math.min(c, 1);
    if (avoid?.(x, y)) c = Infinity;
    block[i] = c;
  }
  const pc = new Float64Array(n * 2);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, up = y > 0 ? block[i - W] : Infinity;
    pc[i] = goals.has(i) && up === Infinity ? 1 : block[i] + up;
    pc[n + i] = ab.morph ? block[i] + (why[i] === "shot" ? 3 : 0) : Infinity;
  }
  const fits = (x: number, y: number, m: number) => x >= 0 && y >= 0 && x < W && y < H && pc[id(x, y, m)] !== Infinity;
  const floor = (x: number, y: number) => y + 1 >= H || t.floor(x, y + 1) || t.slope(x, y);
  // How far above something to stand on (straight down).
  const hag = new Float64Array(n * 2).fill(Infinity);
  for (const m of [0, 1]) for (let x = 0; x < W; x++) for (let y = H - 1, r = Infinity; y >= 0; y--) {
    if (!fits(x, y, m)) { r = Infinity; continue; }
    r = floor(x, y) ? 0 : r + 1;
    hag[id(x, y, m)] = r;
  }
  const J = ab.hiJump ? 5 : 3, BJ = ab.hiJump ? 3 : 1;
  /** The cost of rising into (x,y) from the block under it. */
  const rise = (x: number, y: number, m: number) => {
    let h = Infinity;
    for (let dx = -3; dx <= 3; dx++) if (fits(x + dx, y, m)) h = Math.min(h, hag[id(x + dx, y, m)] + Math.max(0, Math.abs(dx) - 1) * 0.5);
    const lim = m === STAND ? J : BJ;
    if (h <= lim) return 1.4;
    if (m === STAND) {
      // A ledge to grab, or a wall to jump off.
      const wall = !fits(x - 1, y, m) || !fits(x + 1, y, m);
      if (ab.grip && h <= lim + 2 && wall) return 2;
      return wall ? 9 : Infinity;
    }
    return ab.bombs ? 7 : Infinity;
  };
  const drift = (x: number, y: number, m: number) => {
    if (floor(x, y)) return 0;
    const h = hag[id(x, y, m)], lim = m === STAND ? J + 1 : 2;
    if (h <= lim) return 0.1;
    for (let dx = -5; dx <= 5; dx++) for (let dy = 0; dy <= 3; dy++) if (fits(x + dx, y + dy, m) && floor(x + dx, y + dy)) return 0.4;
    return 2.5;
  };
  const dist = new Float64Array(n * 2).fill(Infinity), nxt = new Int32Array(n * 2).fill(-1);
  const hi: number[] = [], hk: number[] = [];
  const push = (i: number, d: number) => {
    let k = hi.length; hi.push(i); hk.push(d);
    while (k > 0) { const p = (k - 1) >> 1; if (hk[p] <= d) break; hi[k] = hi[p]; hk[k] = hk[p]; k = p; }
    hi[k] = i; hk[k] = d;
  };
  const pop = (): number => {
    const top = hi[0], li = hi.pop()!, ld = hk.pop()!;
    if (hi.length) {
      let k = 0;
      for (;;) { let s = 2 * k + 1; if (s >= hi.length) break; if (s + 1 < hi.length && hk[s + 1] < hk[s]) s++; if (hk[s] >= ld) break; hi[k] = hi[s]; hk[k] = hk[s]; k = s; }
      hi[k] = li; hk[k] = ld;
    }
    return top;
  };
  for (const c of goal) for (const m of c.m === undefined ? [0, 1] : [c.m]) if (c.x >= 0 && c.y >= 0 && c.x < W && c.y < H) { const i = id(c.x, c.y, m); dist[i] = 0; push(i, 0); }
  const done = new Uint8Array(n * 2);
  while (hi.length) {
    const i = pop();
    if (done[i]) continue;
    done[i] = 1;
    const m = i >= n ? 1 : 0, r = i - m * n, x = r % W, y = (r - x) / W, d = dist[i], here = pc[i] === Infinity ? 1 : pc[i];
    const relax = (xx: number, yy: number, mm: number, c: number) => {
      if (!fits(xx, yy, mm)) return;
      const k = id(xx, yy, mm), nd = d + c + here;
      if (nd < dist[k]) { dist[k] = nd; nxt[k] = i; push(k, nd); }
    };
    const side = (m === BALL ? 1.2 : 1) + drift(x, y, m);
    relax(x - 1, y, m, side); relax(x + 1, y, m, side);
    relax(x, y - 1, m, 0.5);
    const up = rise(x, y, m);
    if (up !== Infinity) relax(x, y + 1, m, up);
    if (ab.morph && fits(x, y, 1 - m)) relax(x, y, 1 - m, m === BALL ? 3 : 2);
  }
  const best = (px: number, py: number, m: number) => {
    const bx = Math.floor(px / 16), by = Math.floor((py - 1) / 16);
    let v = Infinity, at = -1;
    if (fits(bx, by, m)) { const k = id(bx, by, m); if (dist[k] !== Infinity) return { v: dist[k] + Math.abs(px - bx * 16 - 8) * 0.0, at: k, bx, by }; }
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const x = bx + dx, y = by + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const k = id(x, y, m), c = dist[k] + Math.abs(dx) + Math.abs(dy);
      if (c < v) { v = c; at = k; }
    }
    return { v, at, bx, by };
  };
  return {
    value(px, py, m) {
      const b = best(px, py, m);
      if (b.at < 0) return Infinity;
      // Within the block: nearer the next one is better.
      const nx = nxt[b.at];
      if (nx < 0) return b.v;
      const r = nx % n, x = r % W, y = Math.floor(r / W);
      return b.v + Math.max(-0.5, Math.min(0.5, (Math.hypot(px - x * 16 - 8, py - y * 16 - 15) - 16) / 32));
    },
    path(px, py, m, k) {
      const out: PathCell[] = [];
      for (let i = best(px, py, m).at; i >= 0 && out.length < k; i = nxt[i]) { const mm = i >= n ? 1 : 0, r = i - mm * n; out.push({ x: r % W, y: Math.floor(r / W), m: mm }); }
      return out;
    },
    breaks(x, y, m) { const i = y * W + x; return why[i] ?? (m === STAND && y > 0 ? why[i - W] : null); },
  };
}
