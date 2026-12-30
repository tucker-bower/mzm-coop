// The navigator: drives one Samus by buttons to a goal (a door, a point, the partner, anything
// a predicate can say), the way a decent player would. It reads the room's clipdata, builds a
// cost-to-go field (field.ts), and searches over Samus's moves (macros.ts) by playing them in a
// scratch copy of the game (best-first, the field as heuristic). The real game then plays the
// found moves' exact buttons; if the real game drifts from the plan (an enemy, the partner, a
// knock-back), it plans again from where she is. Stuck detection says when it can't.
//
//   const pilot = new Pilot(game, { name: "A", seed: 1 });
//   pilot.goal = doorGoal(game, doorId) | pointGoal(x, y) | followGoal(() => otherPos) | ...
//   each frame: keys = pilot.keys();  ... step the game(s) with them
//   pilot.reached, pilot.stuck (frames without progress), pilot.log
import { G, Key, playing, type Game } from "../lib.ts";
import { core, coopRom } from "../lib.ts";
import { snapTerrain, terrain, samus, area, roomNo, energy, doorsOf, areaDoors, doorTarget, CLIP, type Terrain, type Door } from "./room.ts";
import { buildField, STAND, BALL, type Abilities, type Field, type Cell } from "./field.ts";
import * as M from "./macros.ts";

export { M };

export function abilities(g: Game): Abilities {
  const E = G.gEquipment;
  const beams = g.read8(E + G.EQ_BEAMS_ON), misc = g.read8(E + G.EQ_SUIT_ON);
  return {
    morph: (misc & G.SMF_MORPH_BALL) !== 0, bombs: (beams & 0x80) !== 0, hiJump: (misc & G.SMF_HIGH_JUMP) !== 0,
    missiles: g.read16(E + G.EQ_CUR_MISSILES) > 0, supers: g.read8(E + 10) > 0, pbs: g.read8(E + G.EQ_CUR_PBS) > 0,
    speed: (misc & G.SMF_SPEEDBOOSTER) !== 0, screw: (misc & G.SMF_SCREW_ATTACK) !== 0, space: (misc & G.SMF_SPACE_JUMP) !== 0,
    grip: (misc & G.SMF_POWER_GRIP) !== 0, varia: (misc & 0x10) !== 0, gravity: (misc & 0x20) !== 0,
  };
}

/** Where to go. `cells` (blocks, feet row) feed the field; `reached` says it's done. */
export interface Goal {
  name: string;
  cells(g: Game, t: Terrain): Cell[];
  reached(g: Game, start: { area: number; room: number }): boolean;
  /** Within this, close enough: the pilot idles (followers). */
  idle?: (g: Game) => boolean;
  /** A room change that isn't this goal is a failure for the search (default: any room change is). */
  roomOk?: (area: number, room: number) => boolean;
  /** For a door goal: the door's id (a follower takes the same one). */
  door?: number;
}

/** Through door `id` (of the area's table) into the room it leads to. */
export function doorGoal(g: Game, id: number): Goal {
  const a = area(g);
  const d = areaDoors(g, a)[id];
  const to = doorTarget(g, a, d)!;
  const cells: Cell[] = [];
  for (let x = d.x0; x <= d.x1; x++) for (let y = d.y0; y <= d.y1; y++) cells.push({ x, y, m: -1 });
  return {
    name: `door${id}->${to.area}:${to.room}`,
    cells: () => cells,
    reached: (gg) => area(gg) === to.area && roomNo(gg) === to.room,
    roomOk: (ar, r) => ar === to.area && r === to.room,
    door: id,
  };
}

/** The door of this room that leads to `room` (of `toArea`, default this area). */
export function doorTo(g: Game, room: number, toArea = area(g)): Door | undefined {
  return doorsOf(g, area(g), roomNo(g)).find((d) => { const t = doorTarget(g, area(g), d); return t && t.room === room && t.area === toArea; });
}

/** To a point (pixels, feet), within `r` pixels. */
export function pointGoal(x: number, y: number, r = 12, name = `pt${Math.round(x)},${Math.round(y)}`): Goal {
  const bx = Math.floor(x / 16), by = Math.floor((y - 1) / 16);
  return {
    name,
    cells: () => [{ x: bx, y: by, m: -1 }, { x: bx - 1, y: by, m: -1 }, { x: bx + 1, y: by, m: -1 }],
    reached: (g) => { const p = samus(g); return Math.abs(p.x - x) <= r && Math.abs(p.y - y) <= r + 8; },
  };
}

/** Touch a block (an item, a tank): reached when `taken` says so. */
export function touchGoal(bx: number, by: number, taken: (g: Game) => boolean, name = `touch${bx},${by}`): Goal {
  const cells: Cell[] = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = 0; dy <= 2; dy++) cells.push({ x: bx + dx, y: by + dy, m: -1 });
  return { name, cells: () => cells, reached: (g) => taken(g) };
}

/** Near the partner (pixels from `where()`), in the same room. */
export function followGoal(where: () => { x: number; y: number; room: string } | null, near = 40): Goal {
  return {
    name: "follow",
    cells: (g) => {
      const w = where();
      if (!w) return [];
      const bx = Math.floor(w.x / 16), by = Math.floor((w.y - 1) / 16);
      const c: Cell[] = [];
      for (let dx = -2; dx <= 2; dx++) for (let dy = -1; dy <= 1; dy++) c.push({ x: bx + dx, y: by + dy, m: -1 });
      return c;
    },
    reached: () => false,
    idle: (g) => {
      const w = where();
      if (!w || w.room !== `${area(g)}:${roomNo(g)}`) return false;
      const p = samus(g);
      return Math.abs(p.x - w.x) < near && Math.abs(p.y - w.y) < 24;
    },
  };
}

interface Node {
  state: Uint8Array;
  h: number;
  g: number;
  path: { m: M.Macro; keys: number[]; x: number; y: number }[];
}

let scratch: Game | null = null;
/** One scratch game per process: the search plays moves in it. */
async function scratchGame(): Promise<Game> {
  if (!scratch) scratch = (await core()).newGame(coopRom());
  return scratch;
}
export async function initPilots(): Promise<void> { await scratchGame(); }

export interface PilotOpts {
  name: string;
  seed?: number;
  /** Search budget: nodes expanded per plan. */
  budget?: number;
  /** Fire at enemies ahead while moving. */
  shootEnemies?: boolean;
  log?: (s: string) => void;
}

export class Pilot {
  readonly g: Game;
  readonly o: PilotOpts;
  goal: Goal | null = null;
  /** Frames since the goal's field value last improved. */
  stuck = 0;
  reached = false;
  plans = 0;
  failedPlans = 0;
  private queue: { keys: number[]; at: number; x: number; y: number; name: string }[] = [];
  private best = Infinity;
  private start = { area: -1, room: -1 };
  private field: Field | null = null;
  private fieldKey = "";
  private rnd: () => number;
  private idleFor = 0;
  private lastPlanFrame = -9999;
  frame = 0;
  /** Recent moves (names), for logs. */
  moves: string[] = [];

  constructor(g: Game, o: PilotOpts) {
    this.g = g;
    this.o = o;
    let s = (o.seed ?? 1) >>> 0 || 1;
    this.rnd = () => ((s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 2 ** 32);
    if (!scratch) throw new Error("call await initPilots() first");
  }

  setGoal(goal: Goal | null): void {
    this.goal = goal;
    this.queue = [];
    this.reached = false;
    this.stuck = 0;
    this.best = Infinity;
    this.field = null;
    this.start = { area: area(this.g), room: roomNo(this.g) };
  }

  /** The field value where she is now (lower is nearer). */
  value(g: Game = this.g): number {
    const f = this.field;
    if (!f) return Infinity;
    const p = samus(g), m = M.inBall(g) ? BALL : STAND;
    const bx = Math.floor(p.x / 16), by = Math.floor((p.y - 1) / 16);
    let v = Infinity;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const c = f.at(bx + dx, by + dy, m);
      if (c === Infinity) continue;
      const cx = (bx + dx) * 16 + 8, cy = (by + dy) * 16 + 15;
      v = Math.min(v, c + Math.hypot(p.x - cx, p.y - cy) / 16);
    }
    return v;
  }

  private ensureField(): void {
    const g = this.g;
    const ab = abilities(g);
    const key = `${area(g)}:${roomNo(g)}:${this.goal?.name}:${Object.values(ab).map((b) => (b ? 1 : 0)).join("")}`;
    if (this.field && this.fieldKey === key && !this.goal?.idle) return;
    const t = snapTerrain(g);
    this.field = buildField(t, ab, { cells: this.goal!.cells(g, t) });
    this.fieldKey = key;
  }

  /** This frame's keys for the real game. */
  keys(): number {
    const g = this.g;
    this.frame++;
    const menu = this.dismiss();
    if (menu >= 0) return menu;
    if (!this.goal || this.reached) return 0;
    if (!playing(g)) { this.queue = []; return 0; }
    if (this.goal.reached(g, this.start)) { this.reached = true; this.queue = []; return 0; }
    if (this.goal.idle?.(g)) { this.queue = []; this.idleFor++; this.stuck = 0; return this.fidget(); }
    this.idleFor = 0;
    if (`${area(g)}:${roomNo(g)}` !== `${this.start.area}:${this.start.room}`) {
      // A room change that isn't the goal: start over from here.
      this.start = { area: area(g), room: roomNo(g) };
      this.queue = [];
      this.field = null;
      this.best = Infinity;
    }
    this.ensureField();
    const v = this.value();
    if (v < this.best - 0.25) { this.best = v; this.stuck = 0; } else this.stuck++;
    let q = this.queue[0];
    if (q && q.at >= q.keys.length) {
      // That move is over: did the real game end where the plan said?
      const p = samus(g);
      this.queue.shift();
      if (Math.abs(p.x - q.x) > 6 || Math.abs(p.y - q.y) > 6) this.queue = [];
      q = this.queue[0];
    }
    if (!q) {
      this.plan();
      q = this.queue[0];
      if (!q) return 0;
    }
    return q.keys[q.at++];
  }

  /** Item banners and the status screen after an upgrade wait for A, as a player presses it.
   *  -1 when there's nothing to dismiss. */
  private dismissFor = 0;
  /** The leg opened the pause screen itself (the map): leave it alone. */
  menuOwned = false;
  private dismiss(): number {
    const g = this.g;
    const mode = g.read16(G.gMainGameMode);
    const banner = mode === G.GM_INGAME && g.read8(G.gPreventMovementTimer) > 0;
    if ((mode === G.GM_MAP_SCREEN && !this.menuOwned) || banner) {
      this.dismissFor++;
      this.queue = [];
      return this.dismissFor > 40 && this.dismissFor % 30 < 2 ? Key.A : 0;
    }
    this.dismissFor = 0;
    return -1;
  }

  private fidget(): number {
    // Standing about near the partner: the odd turn or hop, like a player waiting.
    const r = this.rnd();
    if (this.idleFor % 40 === 0 && r < 0.15) this.queue = [];
    return 0;
  }

  /** Plans moves from the real game's state into the queue. */
  plan(): void {
    const g = this.g;
    this.plans++;
    const sim = scratch!;
    const root: Node = { state: g.saveState(), h: this.value(), g: 0, path: [] };
    const e0 = energy(g);
    const startRoom = { area: area(g), room: roomNo(g) };
    // Nowhere to go from here (the field can't reach the goal): don't search, just wait a bit.
    const budget = root.h === Infinity ? 0 : this.o.budget ?? 40;
    const open: Node[] = [root];
    const seen = new Map<string, number>();
    let best: Node = root;
    let found: Node | null = null;
    const W = 0.004; // cost per frame, in blocks
    for (let n = 0; n < budget && open.length && !found; n++) {
      open.sort((a, b) => (a.h + W * a.g) - (b.h + W * b.g));
      const node = open.shift()!;
      for (const mac of this.candidates(sim, node.state)) {
        sim.loadState(node.state);
        const keys: number[] = [];
        let left = false, dead = false;
        for (let i = 0; i < mac.max; i++) {
          let k = mac.keys(i, sim);
          if (!mac.noFire) k |= M.reflexFire(sim, i, { enemies: this.o.shootEnemies !== false });
          keys.push(k);
          sim.runFrame(k);
          if (sim.read16(G.gSubGameMode1) !== G.SUB_GAME_MODE_PLAYING || area(sim) !== startRoom.area || roomNo(sim) !== startRoom.room) { left = true; break; }
          if (energy(sim) === 0 || sim.read16(G.gSubGameMode1) === G.SUB_GAME_MODE_DYING) { dead = true; break; }
          if (this.goal!.reached(sim, startRoom)) break;
          if (mac.done?.(i, sim)) break;
        }
        if (dead) continue;
        const p = samus(sim);
        const child: Node = { state: sim.saveState(), h: 0, g: node.g + keys.length, path: [...node.path, { m: mac, keys, x: p.x, y: p.y }] };
        if (left) {
          // Through a door: run the transition to see where to.
          for (let i = 0; i < 400 && !(playing(sim) && (area(sim) !== startRoom.area || roomNo(sim) !== startRoom.room)); i++) sim.runFrame(0);
          const ok = this.goal!.roomOk ? this.goal!.roomOk(area(sim), roomNo(sim)) : false;
          if (ok || this.goal!.reached(sim, startRoom)) { found = child; break; }
          continue;
        }
        if (this.goal!.reached(sim, startRoom)) { found = child; break; }
        child.h = this.value(sim) + (e0 - energy(sim)) * 0.15;
        const key = `${Math.round(p.x / 6)},${Math.round(p.y / 6)},${M.inBall(sim) ? 1 : 0},${sim.read8(G.gSamusData + G.SD_STANDING)}`;
        const prev = seen.get(key);
        if (prev !== undefined && prev <= child.h + W * child.g) continue;
        seen.set(key, child.h + W * child.g);
        open.push(child);
        if (child.h < best.h - 0.01) best = child;
      }
    }
    const pick = found ?? (best !== root && best.h < root.h - 0.3 ? best : null);
    if (!pick) {
      this.failedPlans++;
      // Nothing better: a random move to shake things up.
      const ms = this.candidates(sim, root.state);
      const m = ms[Math.floor(this.rnd() * ms.length)];
      const keys: number[] = [];
      for (let i = 0; i < m.max; i++) keys.push(m.keys(i, g));
      this.queue = [{ keys, at: 0, x: -999, y: -999, name: m.name + "?" }];
      return;
    }
    this.queue = pick.path.map((s) => ({ keys: s.keys, at: 0, x: s.x, y: s.y, name: s.m.name }));
    // The last move ends at the goal: don't check its end point.
    if (found) this.queue[this.queue.length - 1].x = NaN;
    for (const s of pick.path) this.moves.push(s.m.name);
    if (this.moves.length > 40) this.moves.splice(0, this.moves.length - 40);
  }

  /** The moves worth trying from a state (with a little variety in timings). */
  private candidates(sim: Game, state: Uint8Array): M.Macro[] {
    sim.loadState(state);
    const ab = abilities(sim);
    const j = () => Math.floor(this.rnd() * 3);
    const out: M.Macro[] = [];
    if (M.inBall(sim)) {
      out.push(M.roll(1, 10 + j()), M.roll(-1, 10 + j()), M.roll(1, 24), M.roll(-1, 24));
      if (ab.bombs) out.push(M.bomb(0), M.bomb(1), M.bomb(-1), M.ibj(0), M.ibj(1), M.ibj(-1));
      out.push(M.unmorph());
      return out;
    }
    const ground = sim.read8(G.gSamusData + G.SD_STANDING) === G.STANDING_GROUND;
    if (!ground) return [M.drift(1), M.drift(-1), M.drift(0)];
    out.push(M.run(1, 10 + j()), M.run(-1, 10 + j()), M.run(1, 24 + j()), M.run(-1, 24 + j()));
    for (const d of [1, -1]) out.push(M.jump(d, 24, 0), M.jump(d, 10 + j(), 0), M.jump(d, 4, 0), M.jump(d, 24, 10 + j()));
    out.push(M.jump(0, 24));
    if (ab.morph) out.push(M.morph());
    out.push(M.shoot(1, -1), M.shoot(-1, -1), M.jumpShootDown());
    if (ab.missiles) out.push(M.shoot(1, 0, true), M.shoot(-1, 0, true));
    out.push(M.wait(20));
    return out;
  }

  /** Between moves (no move half-played): a good moment to stop and wait. */
  get between(): boolean { const q = this.queue[0]; return !q || q.at === 0 || q.at >= q.keys.length; }
  /** Keys while the leg holds her (waiting for the partner): still dismisses banners. Drops the plan. */
  hold(): number {
    this.frame++;
    const menu = this.dismiss();
    if (menu >= 0) return menu;
    this.queue = [];
    this.stuck = 0;
    return 0;
  }

  /** Name of the move being played now. */
  get doing(): string { return this.queue[0]?.name ?? ""; }
}
