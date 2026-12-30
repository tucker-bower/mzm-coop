// Leg 4's navigator: drives one Samus by buttons to a goal, in the Zero Suit (crawl, ledge climbs,
// the pistol) and the full suit (ball, bombs, space jump). Like pilot.ts it searches over moves by
// playing them in a scratch copy of the game with leg4_field.ts as the heuristic, but plans a few
// blocks ahead at a time, counts being seen (the alarm) and being hurt as costs, and waits for a
// gate the alarm shut. Buttons only: it writes nothing to the real game.
import { G, Key, playing, sprites, core, coopRom, type Game } from "../lib.ts";
import { snapTerrain, samus, area, roomNo, energy, pose, onGround, hatches, areaDoors, doorTarget, breaker, terrain, CLIP, romSym } from "./room.ts";
import { abilities, type Goal } from "./pilot.ts";
import { spose, psprite, weaponInfo } from "./leg4_ids.ts";
import { buildField4, STAND, LOW, type Field4 } from "./leg4_field.ts";

export const alarm = (g: Game) => g.read16(G.gAlarmTimer);
export const suitless = (g: Game) => g.read8(G.gEquipment + G.EQ_SUIT_TYPE) === G.SUIT_SUITLESS;
export const facing = (g: Game) => (g.read16(G.gSamusData + G.SD_LAST_WALL_MID_AIR + 2) & Key.Right ? 1 : -1);
const dk = (d: number) => (d > 0 ? Key.Right : d < 0 ? Key.Left : 0);
const poses = (...n: string[]) => new Set(n.map(spose));
const CRAWL = poses("CROUCHING_TO_CRAWL", "CRAWLING_STOPPED", "STARTING_TO_CRAWL", "CRAWLING", "UNCROUCHING_FROM_CRAWLING", "TURNING_AROUND_WHILE_CRAWLING", "SHOOTING_WHILE_CRAWLING");
const BALL = poses("MORPHING", "MORPH_BALL", "ROLLING", "MORPH_BALL_MIDAIR", "GETTING_HURT_IN_MORPH_BALL", "GETTING_KNOCKED_BACK_IN_MORPH_BALL");
const HANG = poses("HANGING_ON_LEDGE", "GRABBING_A_LEDGE_SUITLESS");
const PULL = poses("PULLING_YOURSELF_UP_FROM_HANGING", "PULLING_YOURSELF_FORWARD_FROM_HANGING", "PULLING_YOURSELF_INTO_A_MORPH_BALL_TUNNEL");
const HURT = poses("GETTING_HURT", "GETTING_KNOCKED_BACK", "GETTING_HURT_IN_MORPH_BALL", "GETTING_KNOCKED_BACK_IN_MORPH_BALL");
const CROUCH = spose("CROUCHING_SUITLESS");
const GATES = new Set([psprite("SECURITY_GATE_DEFAULT_OPEN"), psprite("SECURITY_GATE_DEFAULT_CLOSED")]);
export const low = (g: Game) => CRAWL.has(pose(g)) || BALL.has(pose(g));
const settled = (g: Game) => onGround(g) && !PULL.has(pose(g));

export interface Move { name: string; max: number; keys(i: number, g: Game): number; done?(i: number, g: Game): boolean; noFire?: boolean; own?: boolean }

const run = (d: number, n: number): Move => ({ name: `run${d > 0 ? "R" : "L"}${n}`, max: n, keys: () => dk(d) });
/** A jump held `hold` frames, steering `d` from frame `from`; hanging from a ledge, she climbs it. */
const jump = (d: number, hold: number, from = 0): Move => ({
  name: `jump${d > 0 ? "R" : d < 0 ? "L" : "U"}${hold}${from ? "@" + from : ""}`, max: 170,
  keys: (i, g) => {
    if (HANG.has(pose(g))) return dk(facing(g)) | (i % 6 < 2 ? Key.A : 0);
    if (PULL.has(pose(g))) return dk(facing(g));
    return (i < hold ? Key.A : 0) | (i >= from ? dk(d) : 0);
  },
  done: (i, g) => i > 5 && settled(g),
});
/** Up a shaft: a spin jump at one wall, and a kick off each wall she touches (away, then A).
 *  With `cross`, she then keeps going that way: to the ledge on the other side. */
const wallJump = (d: number, kicks: number, from = 0): Move => {
  let s = d, n = 0, lastX = -1, kick = 0;
  return {
    name: `wall${d > 0 ? "R" : "L"}${kicks}${from ? "@" + from : ""}`, max: 60 + kicks * 50, noFire: true,
    keys: (i, g) => {
      if (i === 0) { s = d; n = 0; lastX = -1; kick = 0; }
      if (HANG.has(pose(g))) return dk(facing(g)) | (i % 6 < 2 ? Key.A : 0);
      if (PULL.has(pose(g))) return dk(facing(g));
      const x = samus(g).x, stopped = i > 6 && Math.abs(x - lastX) < 0.1;
      lastX = x;
      if (kick === 1) { kick = 2; return dk(s) | Key.A; }
      if (n < kicks && stopped && kick === 0 && g.readS16(G.gSamusData + G.SD_Y_VELOCITY) < 90) { s = -s; n++; kick = 1; return dk(s); }
      if (kick && ++kick > 9) kick = 0;
      return (i < 3 || i >= from ? dk(s) : 0) | Key.A;
    },
    done: (i, g) => i > 8 && settled(g),
  };
};
const drift = (d: number): Move => ({ name: `drift${d}`, max: 90, keys: (i, g) => (HANG.has(pose(g)) ? dk(facing(g)) | (i % 6 < 2 ? Key.A : 0) : dk(d)), done: (i, g) => i > 2 && settled(g) });
/** Space jumps up (full suit): A again each time she starts to fall. */
const spaceJump = (d: number, n: number, from = 0): Move => ({
  name: `space${d > 0 ? "R" : d < 0 ? "L" : "U"}${n}${from ? "@" + from : ""}`, max: n, noFire: true,
  keys: (i, g) => {
    if (HANG.has(pose(g))) return dk(facing(g)) | (i % 6 < 2 ? Key.A : 0);
    const vy = g.readS16(G.gSamusData + G.SD_Y_VELOCITY);
    const a = i < 14 || (vy < -8 ? i % 4 < 2 : vy > 0);
    return (i < 4 ? dk(d || facing(g)) : i >= from ? dk(d) : 0) | (a ? Key.A : 0);
  },
  done: (i, g) => i > 14 && settled(g),
});
const wait = (n: number): Move => ({ name: `wait${n}`, max: n, keys: () => 0 });
const crouch = (): Move => ({ name: "crouch", max: 10, noFire: true, keys: (i) => (i < 3 ? Key.Down : 0) });
const morph = (): Move => ({ name: "morph", max: 24, noFire: true, keys: (i) => (i < 3 || (i >= 7 && i < 10) ? Key.Down : 0), done: (i, g) => i > 10 && BALL.has(pose(g)) });
const unmorph = (): Move => ({ name: "unmorph", max: 20, noFire: true, keys: (i) => (i < 3 || (i >= 8 && i < 11) ? Key.Up : 0), done: (i, g) => i > 12 && !low(g) });
const roll = (d: number, n: number): Move => ({ name: `roll${d > 0 ? "R" : "L"}${n}`, max: n, noFire: true, keys: () => dk(d) });
const ballJump = (d: number): Move => ({ name: `hop${d}`, max: 70, noFire: true, keys: (i) => (i < 16 ? Key.A : 0) | dk(d), done: (i, g) => i > 5 && settled(g) });
const bomb = (d = 0): Move => ({ name: `bomb${d}`, max: 56, noFire: true, keys: (i) => (i < 2 ? Key.B : 0) | (i > 26 ? dk(d) : 0) });
/** Turn to `d` and shoot: ahead, up (-1), down in a jump (1), diagonally up (-2) or down (2). */
const shoot = (d: number, aim = 0, n = 2, arm = 0): Move => ({
  name: `shoot${d > 0 ? "R" : "L"}${["", "down", "diagdown"][aim] ?? (aim === -1 ? "up" : "diag")}${arm ? "M" : ""}`, max: 6 + n * 9 + (aim === 1 ? 14 : 0), noFire: true, own: true,
  keys: (i) => (i < 2 ? dk(d) : 0) | (i >= 5 && (i - 5) % 9 < 2 ? Key.B : 0) | arm |
    (aim === -1 && i >= 2 ? Key.Up : 0) | (aim === 1 ? (i >= 2 && i < 12 ? Key.A : 0) | (i > 6 ? Key.Down : 0) : 0) |
    (aim === -2 && i >= 2 ? Key.L : 0) | (aim === 2 && i >= 2 ? Key.L | Key.Down : 0),
});

/** Fires at what blocks the way ahead: a shut hatch, a block a shot breaks. */
export function clearWay(g: Game, i: number): number {
  if (BALL.has(pose(g)) || HANG.has(pose(g)) || PULL.has(pose(g))) return 0;
  const p = samus(g), f = facing(g), bx = Math.floor(p.x / 16), fy = Math.floor((p.y - 1) / 16);
  const none = suitless(g);
  let fire = false, arm = 0;
  for (const h of hatches(g)) {
    if (h.state !== 0) continue;
    const dx = (h.bx - bx) * f;
    if (dx >= 0 && dx <= 7 && h.by <= fy && h.by + 4 >= fy - 1) { fire = true; if (h.type === G.HATCH_MISSILE && !none) arm = Key.R; }
  }
  const t = terrain(g);
  for (const dy of low(g) ? [0] : [0, 1]) for (let k = 1; k <= 4 && !fire; k++) {
    const b = breaker(t.behav(bx + f * k, fy - dy));
    if (b === "shot" || (b === "bomb" && none)) fire = true;
    if (b === "missile" && !none) { fire = true; arm = Key.R; }
    if (t.solid(bx + f * k, fy - dy) && !b && t.type(bx + f * k, fy - dy) !== CLIP.DOOR) break;
  }
  return fire ? (i % 6 === 0 ? Key.B : 0) | arm : 0;
}

const CHARGE_AT = romSym("gSamusWeaponInfo") + weaponInfo("chargeCounter");
export const charge = (g: Game) => g.read8(CHARGE_AT);
const PIRATES = new Set(["SPACE_PIRATE", "SPACE_PIRATE_WAITING1", "SPACE_PIRATE_WAITING2", "SPACE_PIRATE_WAITING3", "SPACE_PIRATE2", "BLACK_SPACE_PIRATE"].map(psprite));
/** The pirates about, within `r` blocks. */
export const pirates = (g: Game, r = 14) => {
  const p = samus(g);
  return sprites(g).filter((s) => !s.secondary && PIRATES.has(s.id) && s.health > 0 && Math.abs(s.x - p.x / 16) < r && Math.abs(s.y - p.y / 16) < 11);
};
const stunned = (g: Game, slot: number) => g.read8(G.gSpriteData + slot * G.SPRITE_SIZE + G.SP_FREEZE) > 20;
/** B in the Zero Suit with pirates about: hold a charge, let it go at one ahead (a stun). */
export function stun(g: Game): number {
  const near = pirates(g), c = charge(g);
  if (!near.length || !(alarm(g) > 0)) return 0;
  const p = samus(g), f = facing(g), cy = p.y / 16 - (low(g) ? 0.5 : 1.6);
  const ahead = near.some((s) => !stunned(g, s.slot) && (s.x - p.x / 16) * f > 0.3 && (s.x - p.x / 16) * f < 10 && cy < s.y && cy > s.y - 3);
  return c >= 66 && ahead ? 0 : Key.B;
}

/** Nowhere to go while the alarm holds a gate shut: face the nearest pirate, stun it, again. */
export function standOff(g: Game): number {
  const p = samus(g), list = pirates(g, 16).filter((s) => !stunned(g, s.slot)).sort((a, b) => Math.abs(a.x - p.x / 16) - Math.abs(b.x - p.x / 16));
  if (!list.length) return pirates(g, 16).length && !low(g) ? Key.B : 0;
  const d = Math.sign(list[0].x - p.x / 16) || 1;
  return (facing(g) !== d ? dk(d) : 0) | stun(g);
}

/** Whether an enemy stands ahead on her level, to shoot. */
export function enemyAhead(g: Game, reach = 9): boolean {
  const p = samus(g), f = facing(g), cy = p.y / 16 - (low(g) ? 0.5 : 1.6);
  return sprites(g).some((s) => {
    if (s.secondary || s.health === 0 || g.read8(G.gSpriteData + s.slot * G.SPRITE_SIZE + G.SP_SAMUS_COLLISION) < 3) return false;
    const dx = (s.x - p.x / 16) * f;
    return dx > 0.3 && dx < reach && cy < s.y && cy > s.y - 3;
  });
}

let scratch: Game | null = null;
export async function initNav(): Promise<void> { scratch ??= (await core()).newGame(coopRom()); }

interface Node { state: Uint8Array; h: number; g: number; path: { m: Move; keys: number[]; x: number; y: number }[] }

export interface NavOpts { name: string; seed?: number; frames?: number; ahead?: number; shoot?: boolean; stealth?: number }

export class Nav {
  readonly g: Game;
  readonly o: NavOpts;
  goal: Goal | null = null;
  reached = false;
  stuck = 0;
  plans = 0;
  failedPlans = 0;
  frame = 0;
  moves: string[] = [];
  menuOwned = false;
  /** Frames the searches have played in the scratch game. */
  searched = 0;
  private queue: { keys: number[]; at: number; x: number; y: number; name: string }[] = [];
  private best = Infinity;
  private start = { area: -1, room: -1 };
  private field: Field4 | null = null;
  private fieldKey = "";
  /** Blocks and hatches in the way on the path ahead: breaking one is progress. */
  private inTheWay: { x: number; y: number }[] = [];
  private rnd: () => number;
  private dismissFor = 0;

  constructor(g: Game, o: NavOpts) {
    if (!scratch) throw new Error("call await initNav() first");
    this.g = g;
    this.o = o;
    let s = (o.seed ?? 1) >>> 0 || 1;
    this.rnd = () => ((s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 2 ** 32);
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
  get between(): boolean { const q = this.queue[0]; return !q || q.at === 0 || q.at >= q.keys.length; }
  get doing(): string { return this.queue[0]?.name ?? ""; }

  value(g: Game = this.g): number {
    const f = this.field;
    if (!f) return Infinity;
    // (Up from a revive in a duct she stands a moment where only a crawl fits.)
    const v = this.valueIn(g, low(g) ? LOW : STAND);
    return v === Infinity && !low(g) && suitless(g) ? this.valueIn(g, LOW) + 1 : v;
  }
  private valueIn(g: Game, m: number): number {
    const f = this.field!, p = samus(g), bx = Math.floor(p.x / 16), by = Math.floor((p.y - 1) / 16);
    let v = Infinity;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const c = f.at(bx + dx, by + dy, m);
      if (c !== Infinity) v = Math.min(v, c + Math.hypot(p.x - (bx + dx) * 16 - 8, p.y - (by + dy) * 16 - 15) / 16 + (dx || dy ? 0.6 : 0));
    }
    return v;
  }

  private ensureField(): void {
    const g = this.g, ab = abilities(g), none = suitless(g);
    const key = `${area(g)}:${roomNo(g)}:${this.goal?.name}:${none}:${alarm(g) > 0}`;
    if (this.field && this.fieldKey === key && this.frame % 240) return;
    const t = snapTerrain(g);
    const gates = sprites(g).filter((s) => !s.secondary && GATES.has(s.id))
      .map((s) => ({ x: Math.floor(s.x), y0: Math.floor(s.y) - 4, y1: Math.floor(s.y) - 1 }));
    this.gateCells = gates;
    this.field = buildField4(t, this.goal!.cells(g, t), { ab, suitless: none, gates });
    this.fieldKey = key;
  }

  /** A gate shut by the alarm on the next stretch of the path, close by. */
  private gateShut(): boolean {
    if (!(alarm(this.g) > 0) || !this.gateCells.length) return false;
    this.lookAhead(8);
    return this.inTheWay.some((q) => this.gateCells.some((c) => c.x === q.x && q.y >= c.y0 && q.y <= c.y1));
  }
  private gateCells: { x: number; y0: number; y1: number }[] = [];
  private lookAhead(steps = 14): void {
    const g = this.g, f = this.field!, p = samus(g), t = terrain(g);
    this.inTheWay = [];
    let c: { x: number; y: number; m: number } | null = { x: Math.floor(p.x / 16), y: Math.floor((p.y - 1) / 16), m: low(g) ? LOW : STAND };
    if (f.at(c.x, c.y, c.m) === Infinity) c = [0, -1, 1].map((d) => ({ ...c!, x: c!.x + d })).find((q) => f.at(q.x, q.y, q.m) < Infinity) ?? null;
    for (let i = 0; c && i < steps; i++, c = f.next(c.x, c.y, c.m)) for (const dy of c.m === STAND ? [0, 1] : [0]) {
      const y: number = c.y - dy, x: number = c.x;
      if (t.solid(x, y) && !t.slope(x, y) && !this.inTheWay.some((q) => q.x === x && q.y === y)) this.inTheWay.push({ x, y });
    }
  }
  private broken(sim: Game): number {
    if (!this.inTheWay.length) return 0;
    const t = terrain(sim);
    return this.inTheWay.filter((q) => !t.solid(q.x, q.y)).length;
  }

  /** This frame's keys for the real game. */
  keys(): number {
    const g = this.g;
    this.frame++;
    const menu = this.dismiss();
    if (menu >= 0) return menu;
    if (!this.goal || this.reached) return 0;
    if (this.goal.reached(g, this.start)) { this.reached = true; this.queue = []; return 0; }
    if (!playing(g) || g.read8(G.gSamusData + G.SD_POSE) === G.SPOSE_DYING) { this.queue = []; return 0; }
    if (area(g) !== this.start.area || roomNo(g) !== this.start.room) {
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
      const p = samus(g);
      this.queue.shift();
      if (Math.abs(p.x - q.x) > 5 || Math.abs(p.y - q.y) > 5) this.queue = [];
      q = this.queue[0];
    }
    if (!q && HURT.has(pose(g))) return 0;
    if (!q && suitless(g) && this.gateShut()) { this.stuck = 0; return onGround(g) ? standOff(g) : 0; }
    if (!q) {
      this.plan();
      q = this.queue[0];
      if (!q) return 0;
    }
    return q.keys[q.at++];
  }

  /** Banners and the status screen wait for A, as a player presses it. -1: nothing to dismiss. */
  private dismiss(): number {
    const g = this.g, mode = g.read16(G.gMainGameMode);
    if ((mode === G.GM_MAP_SCREEN && !this.menuOwned) || (mode === G.GM_INGAME && g.read8(G.gPreventMovementTimer) > 0)) {
      this.dismissFor++;
      this.queue = [];
      return this.dismissFor > 40 && this.dismissFor % 30 < 2 ? Key.A : 0;
    }
    this.dismissFor = 0;
    return -1;
  }
  /** Keys while the leg holds her: drops the plan, still dismisses banners. */
  hold(): number {
    this.frame++;
    const menu = this.dismiss();
    if (menu >= 0) return menu;
    this.queue = [];
    this.stuck = 0;
    return 0;
  }

  private candidates(sim: Game): Move[] {
    const j = () => Math.floor(this.rnd() * 4);
    const none = suitless(sim), ab = abilities(sim);
    if (HANG.has(pose(sim))) return [jump(facing(sim), 0), jump(-facing(sim), 12)];
    if (BALL.has(pose(sim))) {
      const out = [roll(1, 10 + j()), roll(-1, 10 + j()), roll(1, 30), roll(-1, 30), unmorph()];
      if (ab.hiJump) out.push(ballJump(1), ballJump(-1), ballJump(0));
      if (ab.bombs) out.push(bomb(0), bomb(1), bomb(-1));
      return out;
    }
    if (CRAWL.has(pose(sim))) return [run(1, 14 + j()), run(-1, 14 + j()), run(1, 40), run(-1, 40), shoot(1), shoot(-1), shoot(facing(sim), -1)];
    if (!onGround(sim)) return ab.space && !none ? [drift(0), drift(1), drift(-1), spaceJump(1, 40), spaceJump(-1, 40), spaceJump(0, 40)] : [drift(0), drift(1), drift(-1)];
    const out: Move[] = [];
    for (const d of [1, -1]) {
      out.push(run(d, 8 + j()), run(d, 26 + j()), jump(d, 28), jump(d, 12 + j()), jump(d, 4), jump(d, 28, 10 + j()), jump(d, 28, 20), wallJump(d, 1), wallJump(d, 3), wallJump(d, 7));
      out.push(shoot(d), shoot(d, -1), shoot(d, -2));
      if (ab.missiles && !none) out.push(shoot(d, 0, 2, Key.R), shoot(d, -1, 2, Key.R));
      if (ab.space && !none) out.push(spaceJump(d, 50 + j()), spaceJump(d, 110), spaceJump(d, 90, 40));
    }
    if (ab.space && !none) out.push(spaceJump(0, 60), spaceJump(0, 130));
    out.push(jump(0, 28), shoot(facing(sim), 1), wait(24));
    if (none) out.push(crouch());
    else if (ab.morph) out.push(morph());
    return out;
  }

  /** Plans a few blocks ahead from the real game's state. */
  plan(): void {
    const g = this.g, sim = scratch!;
    this.plans++;
    const goal = this.goal!;
    if (this.field) this.lookAhead();
    const root: Node = { state: g.saveState(), h: this.value(), g: 0, path: [] };
    const e0 = energy(g), al0 = alarm(g), from = { area: area(g), room: roomNo(g) };
    const none = suitless(g);
    const wall = this.o.stealth ?? 4;
    const open: Node[] = [root];
    const seen = new Map<string, number>();
    const W = 0.02;
    let best = root, found: Node | null = null, spent = 0;
    const cap = root.h === Infinity ? 0 : (onGround(g) ? this.o.frames ?? 9000 : 2500) * (1 + Math.min(1, this.failedPlans));
    const ahead = this.o.ahead ?? 7;
    while (spent < cap && open.length && !found) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (open[i].h + W * open[i].g < open[bi].h + W * open[bi].g) bi = i;
      const node = open.splice(bi, 1)[0];
      sim.loadState(node.state);
      for (const mv of this.candidates(sim)) {
        sim.loadState(node.state);
        const keys: number[] = [];
        let left = false, dead = false;
        for (let i = 0; i < mv.max; i++) {
          let k = mv.keys(i, sim);
          if (none && !mv.own && alarm(sim) > 0 && pirates(sim).length) k |= stun(sim);
          else if (!mv.noFire) k |= clearWay(sim, i) || (this.o.shoot && enemyAhead(sim) && i % 8 === 0 ? Key.B : 0);
          keys.push(k);
          sim.runFrame(k);
          spent++;
          if (sim.read16(G.gSubGameMode1) !== G.SUB_GAME_MODE_PLAYING || roomNo(sim) !== from.room || sim.read16(G.gMainGameMode) !== G.GM_INGAME) { left = true; break; }
          if (energy(sim) === 0 || pose(sim) === G.SPOSE_DYING) { dead = true; break; }
          if (goal.reached(sim, from) || mv.done?.(i, sim)) break;
        }
        if (dead) continue;
        const p = samus(sim);
        const child: Node = { state: node.state, h: 0, g: node.g + keys.length, path: [...node.path, { m: mv, keys, x: p.x, y: p.y }] };
        if (left) {
          for (let i = 0; i < 500 && !(playing(sim) && roomNo(sim) !== from.room) && sim.read16(G.gMainGameMode) === G.GM_INGAME; i++) { sim.runFrame(0); spent++; }
          // A scene on the way (Mecha Ridley, the ruins): it's the door's, or it wouldn't play.
          const scene = sim.read16(G.gMainGameMode) !== G.GM_INGAME;
          if (scene ? goal.door !== undefined && this.atDoor(sim, goal.door) : goal.reached(sim, from) || goal.roomOk?.(area(sim), roomNo(sim))) { found = child; break; }
          continue;
        }
        if (goal.reached(sim, from)) { found = child; break; }
        child.state = sim.saveState();
        child.h = this.value(sim) - 2.5 * this.broken(sim) + Math.max(0, e0 - energy(sim)) * 0.06 + (alarm(sim) > al0 ? wall : 0);
        const key = `${Math.round(p.x / 6)},${Math.round(p.y / 6)},${low(sim) ? 1 : 0},${pose(sim) === CROUCH ? 1 : 0},${onGround(sim) ? 1 : 0},${this.broken(sim)}`;
        const c = child.h + W * child.g, prev = seen.get(key);
        if (prev !== undefined && prev <= c + 0.05) continue;
        seen.set(key, c);
        open.push(child);
        if (child.h < best.h - 0.01) best = child;
      }
      if (best !== root && best.h < root.h - ahead) break;
    }
    this.searched += spent;
    if (process.env.PLANS) console.log(`  ${this.o.name} f${this.frame} ${roomNo(g)} ${JSON.stringify(samus(g))} p${pose(g)} h ${root.h.toFixed(1)} -> ${(found ? 0 : best.h).toFixed(1)}${found ? " FOUND" : ""} spent ${spent} alarm ${al0} way ${JSON.stringify(this.inTheWay.slice(0, 3))}`);
    const pick = found ?? (best !== root && best.h < root.h - 0.4 ? best : null);
    if (!pick) {
      this.failedPlans++;
      // Nothing better from here: a gate the alarm shut opens in a while; else shake things up.
      if (alarm(g) > 0 && this.rnd() < 0.6) { this.queue = [{ keys: new Array(45).fill(0), at: 0, x: NaN, y: NaN, name: "wait" }]; return; }
      sim.loadState(root.state);
      const ms = this.candidates(sim), m = ms[Math.floor(this.rnd() * ms.length)], keys: number[] = [];
      for (let i = 0; i < m.max; i++) { const k = m.keys(i, sim); keys.push(k); sim.runFrame(k); if (m.done?.(i, sim)) break; }
      this.queue = [{ keys, at: 0, x: NaN, y: NaN, name: m.name + "?" }];
      this.moves.push(m.name + "?");
      return;
    }
    this.failedPlans = 0;
    this.queue = pick.path.map((s) => ({ keys: s.keys, at: 0, x: s.x, y: s.y, name: s.m.name }));
    if (found) { const q = this.queue[this.queue.length - 1]; q.x = NaN; }
    for (const s of pick.path) this.moves.push(s.m.name);
    if (this.moves.length > 40) this.moves.splice(0, this.moves.length - 40);
  }
  private atDoor(sim: Game, id: number): boolean {
    const d = areaDoors(sim, this.start.area)[id];
    return sim.read8(G.gLastDoorUsed) === (doorTarget(sim, this.start.area, d)?.door.id ?? -1) || Math.abs(samus(sim).x / 16 - (d.x0 + d.x1 + 1) / 2) < 4;
  }
}
