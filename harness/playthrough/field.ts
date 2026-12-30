// A cost-to-go field over the room's blocks for a Samus with given abilities: how far each
// (block, mode) is from a target, by walking, falling, jumping (up to her jump height above
// ground), morphing, and breaking what she can break. It's optimistic (no momentum, no exact
// arcs): the pilot (pilot.ts) uses it as the heuristic for a search that plays the real game.
import { breaker, CLIP, BEH, type Terrain } from "./room.ts";

export interface Abilities {
  morph: boolean; bombs: boolean; hiJump: boolean; missiles: boolean; supers: boolean; pbs: boolean;
  speed: boolean; screw: boolean; space: boolean; grip: boolean; varia: boolean; gravity: boolean;
}

/** The terrain with some blocks taken away (a statue that will sit down). */
export function without(t: Terrain, cells: { x: number; y: number }[]): Terrain {
  const gone = new Set(cells.map((c) => c.y * t.w + c.x));
  const is = (x: number, y: number) => x >= 0 && x < t.w && gone.has(y * t.w + x);
  return {
    w: t.w, h: t.h, val: t.val,
    type: (x, y) => (is(x, y) ? CLIP.AIR : t.type(x, y)),
    behav: (x, y) => (is(x, y) ? 0 : t.behav(x, y)),
    solid: (x, y) => !is(x, y) && t.solid(x, y),
    floor: (x, y) => !is(x, y) && t.floor(x, y),
    slope: (x, y) => !is(x, y) && t.slope(x, y),
  };
}

export const STAND = 0, BALL = 1;
export type Cell = { x: number; y: number; m: number };

export interface Field {
  w: number; h: number;
  /** Cost from (block x, feet row y, mode) to the target; Infinity if not reachable. */
  at(x: number, y: number, m: number): number;
  /** The best next cell from a cell (the path), for logging and steering. */
  next(x: number, y: number, m: number): Cell | null;
  /** Fits: the body of mode m fits in this cell (with breakables counted). */
  fits(x: number, y: number, m: number): boolean;
}

/** Per-block extra cost to pass: 0 clear, Infinity blocked, else the cost of breaking/opening. */
export function passCost(t: Terrain, ab: Abilities, x: number, y: number, m: number): number {
  if (x < 0 || y < 0 || x >= t.w || y >= t.h) return Infinity;
  const ty = t.type(x, y), b = t.behav(x, y);
  const br = breaker(b);
  if (br) {
    switch (br) {
      case "shot": return m === STAND ? 4 : 8;
      case "crumble": return 1;
      case "bomb": return ab.bombs ? 6 : ab.pbs ? 10 : Infinity;
      case "missile": return ab.missiles ? 5 : Infinity;
      case "super": return ab.supers ? 5 : Infinity;
      case "pb": return ab.pbs ? 10 : Infinity;
      case "screw": return ab.screw ? 2 : Infinity;
      case "speed": return ab.speed ? 3 : Infinity;
    }
  }
  if (b >= BEH.HIDDEN_TANK_FIRST && b < BEH.TANK_FIRST) return 4; // a hidden tank's block: shoot it
  if (ty === CLIP.DOOR) {
    // A closed hatch: the door behaviour says what opens it.
    if (b === BEH.MISSILE_DOOR) return ab.missiles ? 4 : Infinity;
    if (b === BEH.SUPER_DOOR) return ab.supers ? 4 : Infinity;
    if (b === BEH.PB_DOOR) return ab.pbs ? 6 : Infinity;
    if (b === BEH.GRAY_DOOR) return 30; // locked: opens by an event
    return 2;
  }
  if (ty === CLIP.TANK) return 0; // touching it takes it
  if (t.solid(x, y)) return t.slope(x, y) ? 0.3 : Infinity;
  if (b === BEH.STRONG_ACID) return 5;
  if (b === BEH.WEAK_ACID || b === BEH.LAVA) return ab.gravity || (b === BEH.LAVA && ab.varia) ? 0.5 : 2;
  return 0;
}

export interface Target { cells: Cell[] }

/** The jump's height in blocks (feet), from measurements: 3.67 normal, 5.17 with Hi-Jump. */
export const jumpBlocks = (ab: Abilities) => (ab.space ? 30 : ab.hiJump ? 5 : 3);

export function buildField(t: Terrain, ab: Abilities, target: Target): Field {
  const W = t.w, H = t.h, N = W * H * 2;
  const idx = (x: number, y: number, m: number) => (m * H + y) * W + x;
  const pc = new Float64Array(W * H * 2);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (const m of [STAND, BALL]) {
    let c = passCost(t, ab, x, y, m);
    if (m === STAND) {
      const a = passCost(t, ab, x, y, STAND), b2 = passCost(t, ab, x, y - 1, STAND);
      c = a === Infinity || b2 === Infinity ? Infinity : a + b2;
    }
    if (m === BALL && !ab.morph) c = Infinity;
    pc[idx(x, y, m)] = c;
  }
  const fits = (x: number, y: number, m: number) => x >= 0 && y >= 0 && x < W && y < H && pc[idx(x, y, m)] !== Infinity;
  const supported = (x: number, y: number) => t.floor(x, y + 1) || t.slope(x, y) || t.type(x, y + 1) === CLIP.TANK;
  // Height above ground in a clear column (blocks), per mode.
  const hag = new Float32Array(W * H * 2).fill(Infinity);
  for (const m of [STAND, BALL]) for (let x = 0; x < W; x++) {
    let run = Infinity;
    for (let y = H - 1; y >= 0; y--) {
      if (!fits(x, y, m)) { run = Infinity; continue; }
      run = supported(x, y) ? 0 : run + 1;
      hag[idx(x, y, m)] = run;
    }
  }
  const J = jumpBlocks(ab);
  const JB = ab.bombs ? 40 : 0; // bomb jumps in the ball, one after another
  // A ledge beside this column at this height: with Power Grip she hangs from it and climbs up.
  const ledge = (x: number, y: number) => ab.grip && [-1, 1].some((d) => fits(x + d, y, BALL_OK) && supported(x + d, y) && !t.slope(x + d, y));
  const BALL_OK = ab.morph ? BALL : STAND;
  const reachUp = (x: number, y: number, m: number) => {
    const lim = m === STAND ? J : JB;
    for (const dx of [0, -1, 1]) if (fits(x + dx, y, m) && hag[idx(x + dx, y, m)] <= lim) return true;
    if (m === STAND) for (let k = 0; k <= 2; k++) if (ledge(x, y - k) && hag[idx(x, y - k, STAND)] <= J + 2) return true;
    return false;
  };
  // Air we can move sideways in: near the ground below, or a gap with ground near at this height.
  const airOk = (x: number, y: number, m: number) => {
    if (hag[idx(x, y, m)] <= (m === STAND ? J + 1 : ab.bombs ? 40 : 2)) return true;
    const R = m === STAND ? 6 : 4;
    for (let dx = -R; dx <= R; dx++) for (let dy = 0; dy <= 2; dy++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && xx < W && yy < H && fits(xx, yy, m) && supported(xx, yy)) return true;
    }
    return false;
  };
  // 64-bit, as the queue is: rounding to 32 made fresh entries look stale and cut off ball tunnels.
  const dist = new Float64Array(N).fill(Infinity);
  const nxt = new Int32Array(N).fill(-1);
  // Dijkstra on the reversed graph, with a binary heap.
  const heap: number[] = [], hk: number[] = [];
  const push = (i: number, d: number) => {
    heap.push(i); hk.push(d);
    let k = heap.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (hk[p] <= hk[k]) break;
      [heap[p], heap[k]] = [heap[k], heap[p]]; [hk[p], hk[k]] = [hk[k], hk[p]];
      k = p;
    }
  };
  const pop = () => {
    const top = heap[0], d = hk[0];
    const li = heap.pop()!, ld = hk.pop()!;
    if (heap.length) {
      heap[0] = li; hk[0] = ld;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1, r = l + 1;
        let s = k;
        if (l < heap.length && hk[l] < hk[s]) s = l;
        if (r < heap.length && hk[r] < hk[s]) s = r;
        if (s === k) break;
        [heap[s], heap[k]] = [heap[k], heap[s]]; [hk[s], hk[k]] = [hk[k], hk[s]];
        k = s;
      }
    }
    return [top, d];
  };
  for (const c of target.cells) for (const m of [STAND, BALL]) {
    if (c.x < 0 || c.y < 0 || c.x >= W || c.y >= H) continue;
    if (c.m !== undefined && c.m !== m && c.m >= 0) continue;
    const i = idx(c.x, c.y, m);
    if (pc[i] === Infinity && t.type(c.x, c.y) !== CLIP.DOOR) continue;
    dist[i] = 0;
    push(i, 0);
  }
  const relax = (x: number, y: number, m: number, to: number, cost: number) => {
    if (!fits(x, y, m)) return;
    const i = idx(x, y, m);
    const d = dist[to] + cost + pc[to];
    if (d < dist[i]) { dist[i] = d; nxt[i] = to; push(i, d); }
  };
  while (heap.length) {
    const [i, d] = pop();
    if (d > dist[i]) continue;
    const m = i >= W * H ? 1 : 0, r = i - m * W * H, y = Math.floor(r / W), x = r % W;
    const sideCost = m === BALL ? 1.3 : 1;
    // walk/drift into (x,y) from a side: the side cell must be on ground or in reachable air
    for (const dx of [-1, 1]) {
      const sx = x + dx;
      if (fits(sx, y, m) && (supported(sx, y) || airOk(sx, y, m)) && (supported(x, y) || airOk(x, y, m))) relax(sx, y, m, i, sideCost + (m === BALL && hag[idx(sx, y, m)] > 2 && hag[idx(sx, y, m)] !== Infinity ? 3 : 0));
    }
    // fall into (x,y) from above
    relax(x, y - 1, m, i, 0.5);
    // rise into (x,y) from below
    if (reachUp(x, y, m)) relax(x, y + 1, m, i, m === BALL ? 5 : 1.5);
    // change mode here
    if (ab.morph && fits(x, y, 1 - m)) relax(x, y, 1 - m, i, 2);
  }
  return {
    w: W, h: H,
    at: (x, y, m) => (x < 0 || y < 0 || x >= W || y >= H ? Infinity : dist[idx(x, y, m)]),
    next: (x, y, m) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return null;
      const n = nxt[idx(x, y, m)];
      if (n < 0) return null;
      const mm = n >= W * H ? 1 : 0, r = n - mm * W * H;
      return { x: r % W, y: Math.floor(r / W), m: mm };
    },
    fits,
  };
}
