// Leg 4's cost-to-go field: field.ts's idea with what the Zero Suit part needs. Two modes: STAND
// (two blocks high) and LOW (one block: crawling in the Zero Suit, the ball in the full suit).
// Suitless Samus grabs ledges and climbs onto them where there's room to stand, only crawls where
// there's a floor, and her pistol breaks bomb blocks. A closed security gate counts as slow, not
// solid: it opens again when the alarm ends.
import { breaker, CLIP, BEH, type Terrain } from "./room.ts";
import type { Abilities } from "./field.ts";

export const STAND = 0, LOW = 1;
export interface Cell { x: number; y: number }
export interface Field4 {
  /** Cost (about blocks) from a block, feet row, mode; Infinity when there's no way. */
  at(x: number, y: number, m: number): number;
  next(x: number, y: number, m: number): { x: number; y: number; m: number } | null;
}
export interface FieldOpts {
  ab: Abilities;
  suitless: boolean;
  /** Columns (x, y0, y1) a security gate stands in. */
  gates?: { x: number; y0: number; y1: number }[];
}

export function buildField4(t: Terrain, targets: Cell[], o: FieldOpts): Field4 {
  const W = t.w, H = t.h, S = W * H, ab = o.ab;
  const gate = new Set<number>();
  for (const g of o.gates ?? []) for (let y = g.y0; y <= g.y1; y++) gate.add(y * W + g.x);
  const breakCost = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x >= W || y >= H) return Infinity;
    const b = t.behav(x, y), ty = t.type(x, y);
    if (gate.has(y * W + x) && t.solid(x, y)) return 8;
    switch (breaker(b)) {
      case "shot": return 2;
      case "crumble": return 1;
      case "bomb": return o.suitless ? 3 : ab.bombs ? 5 : Infinity;
      case "missile": return ab.missiles && !o.suitless ? 4 : Infinity;
      case "super": return ab.supers && !o.suitless ? 4 : Infinity;
      case "pb": return ab.pbs && !o.suitless ? 10 : Infinity;
      case "screw": return ab.screw && !o.suitless ? 2 : Infinity;
      case "speed": return Infinity;
    }
    if (b >= BEH.HIDDEN_TANK_FIRST && b < BEH.TANK_FIRST) return 3;
    if (ty === CLIP.DOOR) {
      if (b === BEH.MISSILE_DOOR) return ab.missiles && !o.suitless ? 3 : Infinity;
      if (b === BEH.SUPER_DOOR) return ab.supers && !o.suitless ? 3 : Infinity;
      if (b === BEH.PB_DOOR) return ab.pbs && !o.suitless ? 5 : Infinity;
      return b === BEH.GRAY_DOOR ? 30 : 1;
    }
    if (ty === CLIP.TANK) return 0;
    if (t.slope(x, y)) return 0.2;
    return t.solid(x, y) ? Infinity : 0;
  };
  const pc = new Float64Array(S * 2);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = breakCost(x, y);
    pc[y * W + x] = c + breakCost(x, y - 1);
    pc[S + y * W + x] = o.suitless || ab.morph ? c : Infinity;
  }
  const fits = (x: number, y: number, m: number) => x >= 0 && y >= 0 && x < W && y < H && pc[m * S + y * W + x] !== Infinity;
  const floor = (x: number, y: number) => t.floor(x, y + 1) || t.slope(x, y) || y + 1 >= H;
  // Height above the floor in a clear column.
  const hag = new Float64Array(S * 2).fill(Infinity);
  for (const m of [STAND, LOW]) for (let x = 0; x < W; x++) {
    let run = Infinity;
    for (let y = H - 1; y >= 0; y--) {
      if (!fits(x, y, m)) { run = Infinity; continue; }
      run = floor(x, y) ? 0 : run + 1;
      hag[m * S + y * W + x] = run;
    }
  }
  const J = ab.space && !o.suitless ? 60 : ab.hiJump && !o.suitless ? 5 : 3;
  const JL = o.suitless ? 0 : ab.space ? 5 : ab.hiJump ? 3 : 0; // the ball jumps with Hi-Jump
  const H1 = (x: number, y: number, m: number) => (fits(x, y, m) ? hag[m * S + y * W + x] : Infinity);
  const up = (x: number, y: number, m: number) => Math.min(H1(x, y, m), H1(x - 1, y, m), H1(x + 1, y, m)) <= (m === STAND ? J : JL);
  /** Beside a wall (within three blocks) she can kick up higher than she jumps. */
  const kick = (x: number, y: number, m: number) => {
    if (m !== STAND || H1(x, y, m) > 16) return false;
    for (let dx = -3; dx <= 3; dx++) if (dx && x + dx >= 0 && x + dx < W && pc[S + y * W + x + dx] === Infinity) return true;
    return false;
  };
  const air = (x: number, y: number, m: number) => {
    if (kick(x, y, m)) return true;
    if (H1(x, y, m) <= (m === STAND ? J + 1 : JL + 1)) return true;
    if (m === LOW && o.suitless) return false;
    for (let dx = -5; dx <= 5; dx++) for (let dy = 0; dy <= 3; dy++) if (H1(x + dx, y + dy, m) === 0) return true;
    return false;
  };
  const dist = new Float64Array(S * 2).fill(Infinity), nxt = new Int32Array(S * 2).fill(-1);
  const heap: [number, number][] = [];
  const push = (i: number, d: number) => {
    heap.push([d, i]);
    for (let k = heap.length - 1; k > 0;) {
      const p = (k - 1) >> 1;
      if (heap[p][0] <= heap[k][0]) break;
      [heap[p], heap[k]] = [heap[k], heap[p]];
      k = p;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let k = 0; ;) {
        let s = k;
        for (const c of [2 * k + 1, 2 * k + 2]) if (c < heap.length && heap[c][0] < heap[s][0]) s = c;
        if (s === k) break;
        [heap[s], heap[k]] = [heap[k], heap[s]];
        k = s;
      }
    }
    return top;
  };
  for (const c of targets) for (const m of [STAND, LOW]) {
    if (c.x < 0 || c.y < 0 || c.x >= W || c.y >= H) continue;
    if (!fits(c.x, c.y, m)) continue;
    dist[m * S + c.y * W + c.x] = 0;
    push(m * S + c.y * W + c.x, 0);
  }
  const relax = (x: number, y: number, m: number, to: number, cost: number) => {
    if (!fits(x, y, m)) return;
    const i = m * S + y * W + x, d = dist[to] + cost + pc[to];
    if (d < dist[i]) { dist[i] = d; nxt[i] = to; push(i, d); }
  };
  while (heap.length) {
    const [d, i] = pop();
    if (d > dist[i]) continue;
    const m = i >= S ? LOW : STAND, r = i - m * S, y = Math.floor(r / W), x = r % W;
    const here = floor(x, y) || air(x, y, m);
    for (const dx of [-1, 1]) {
      if (here && fits(x + dx, y, m) && (floor(x + dx, y) || air(x + dx, y, m))) relax(x + dx, y, m, i, m === LOW ? 1.6 : 1);
      // A slope or a one-block step, walked up or down.
      if (floor(x, y) && fits(x + dx, y + 1, m) && floor(x + dx, y + 1) && (t.slope(x + dx, y + 1) || t.slope(x, y) || t.slope(x, y + 1))) relax(x + dx, y + 1, m, i, 1.2);
      // Off a ledge she hung from: up to two blocks above what the jump alone reaches.
      if (m === STAND && floor(x, y) && ab.grip) {
        for (const k of [1, 2]) if (fits(x + dx, y + k, STAND) && fits(x + dx, y, LOW) && (up(x + dx, y + k, STAND) || kick(x + dx, y + k, STAND))) relax(x + dx, y + k, STAND, i, 3 + k);
      }
    }
    relax(x, y - 1, m, i, 0.5); // falls in from above
    if (up(x, y, m)) relax(x, y + 1, m, i, 1.5); // rises in from below
    else if (kick(x, y, m)) relax(x, y + 1, m, i, 3);
    if (fits(x, y, 1 - m) && (floor(x, y) || !o.suitless)) relax(x, y, 1 - m, i, 1.5);
  }
  return {
    at: (x, y, m) => (x < 0 || y < 0 || x >= W || y >= H ? Infinity : dist[m * S + y * W + x]),
    next: (x, y, m) => {
      const n = nxt[m * S + y * W + x];
      if (n === undefined || n < 0) return null;
      const mm = n >= S ? LOW : STAND, r = n - mm * S;
      return { x: r % W, y: Math.floor(r / W), m: mm };
    },
  };
}
