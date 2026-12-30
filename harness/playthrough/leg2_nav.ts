// Leg 2's navigator: plans a whole stretch of a room by searching the real game's moves in a
// scratch copy (a cell archive explored nearest-to-the-goal first, moves drawn by what the
// route ahead asks for), then hands back the exact buttons. The route comes from a cost field
// over the room's blocks as they are at that moment, so a block she breaks opens the way at once.
// Plans are kept in out/leg2/plans by the game's memory at the start: a re-run replays them.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { G, Key as K, Region, core, coopRom, playing, sprites, type Game } from "../lib.ts";
import { HATCH_MISSILE } from "../../web/src/generated/game.ts";
import { snapTerrain, samus, pose, area, roomNo, energy, areaDoors, doorTarget, hatches, breaker, onGround, romSym, CLIP, BEH, type Terrain } from "./room.ts";
import { leg2Field, BALL, STAND, type L2Field, type Can } from "./leg2_field.ts";

const NAV_VERSION = 2;
// The hatch types run normal, missile, super, power bomb (constants/hatch enum order).
const HATCH_SUPER_MISSILE = HATCH_MISSILE + 1;
const PLANS = join(import.meta.dirname, "out", "leg2", "plans");
const BALLS = new Set([16, 17, 18, 20, 43, 49, 50]);
const ZIPS = new Set([40, 41, 42, 43]);
const HANGS = new Set([21, 22, 23, 24, 25]);
export const inBall = (g: Game) => BALLS.has(pose(g));
export const hanging = (g: Game) => HANGS.has(pose(g));
export const vy = (g: Game) => g.readS16(G.gSamusData + G.SD_Y_VELOCITY);
export const vx = (g: Game) => g.readS16(G.gSamusData + G.SD_X_VELOCITY);
/** SamusData.speedboostingShinesparking: the byte before the invincibility timer. */
export const boosting = (g: Game) => g.read8(G.gSamusData + G.SD_INVINCIBLE - 1) !== 0;
const facing = (g: Game) => (g.read16(G.gSamusData + G.SD_LAST_WALL_MID_AIR + 2) & K.Right ? 1 : -1);
const dk = (d: number) => (d > 0 ? K.Right : d < 0 ? K.Left : 0);
export const banner = (g: Game) => g.read16(G.gMainGameMode) === G.GM_INGAME && g.read16(G.gPreventMovementTimer) > 0;

export function can(g: Game): Can {
  const E = G.gEquipment, b = g.read8(E + G.EQ_BEAMS_ON), m = g.read8(E + G.EQ_SUIT_ON);
  return {
    morph: (m & G.SMF_MORPH_BALL) !== 0, bombs: (b & 0x80) !== 0, hiJump: (m & G.SMF_HIGH_JUMP) !== 0, grip: (m & G.SMF_POWER_GRIP) !== 0,
    speed: (m & G.SMF_SPEEDBOOSTER) !== 0, screw: (m & G.SMF_SCREW_ATTACK) !== 0, varia: (m & 0x10) !== 0,
    missiles: g.read16(E + G.EQ_CUR_MISSILES) > 0, supers: g.read8(E + 10) > 0, pbs: g.read8(E + G.EQ_CUR_PBS) > 0,
  };
}

export interface NavGoal {
  name: string;
  /** Blocks to reach (feet row). */
  cells: (g: Game, t: Terrain) => { x: number; y: number; m?: number }[];
  reached: (g: Game) => boolean;
  /** A lift to ride: hold this on it. */
  lift?: number;
  /** Rooms it's fine to end in ("a:r"). */
  rooms?: string[];
  /** Blocks (x,y) the route may not use. */
  avoid?: (x: number, y: number) => boolean;
  /** Speed Booster blocks count as a way through (a room with a runway for it). */
  speed?: boolean;
  /** Extra score for a state (lower is better), e.g. wanting speed. */
  bias?: (g: Game) => number;
}
const key = (g: Game) => `${area(g)}:${roomNo(g)}`;

/** The room a door leads to instead, once its event has happened (sEventBasedConnections). */
function eventDoor(g: Game, a: number, id: number): number | null {
  const b = romSym("sEventBasedConnections");
  for (let i = 40; i >= 0; i--) {
    const [ra, rd, ev, to] = [0, 1, 2, 3].map((k) => g.read8(b + i * 4 + k));
    if (ra === a && rd === id && ((g.read32(G.gEventsTriggered + (ev >> 5) * 4) >>> (ev & 31)) & 1)) return areaDoors(g, a)[to].room;
  }
  return null;
}
/** Through door `id` of this area's table. */
export function door(g: Game, id: number, extra: Partial<NavGoal> = {}): NavGoal {
  const d = areaDoors(g, area(g))[id], to = doorTarget(g, area(g), d)!;
  const ev = eventDoor(g, area(g), id), from = key(g);
  const dest = ev !== null ? `${area(g)}:${ev}` : `${to.area}:${to.room}`;
  const lift = (d.type & 0xf) === 1 && d.x1 - d.x0 === 2 && (d.y0 < 5 || d.y0 > 15) && d.type !== 0x61;
  const cells = (gg: Game) => {
    if (lift) {
      const s = sprites(gg).find((q) => q.id === 0x50);
      if (s) return [-1, 0, 1].map((dx) => ({ x: Math.floor(s.x) + dx - 1, y: Math.round(s.y) - 1 }));
    }
    const c = [];
    for (let x = d.x0; x <= d.x1; x++) for (let y = d.y0; y <= d.y1; y++) c.push({ x, y });
    return c;
  };
  return {
    name: `door${id}->${dest}`, cells, lift: lift ? (d.y0 < 8 ? K.Up : K.Down) : undefined, rooms: [dest],
    reached: (gg) => (key(gg) !== from || (lift && pose(gg) === G.SPOSE_USING_AN_ELEVATOR)), ...extra,
  };
}
/** To stand on a block (feet row), or one to the side. */
export function spot(bx: number, by: number, extra: Partial<NavGoal> = {}): NavGoal {
  return { name: `spot${bx},${by}`, cells: () => [{ x: bx, y: by, m: STAND }],
    reached: (g) => { const p = samus(g); return Math.abs(p.x / 16 - bx - 0.5) < 1.5 && Math.floor((p.y - 1) / 16) === by && onGround(g) && !inBall(g); }, ...extra };
}
const gearKey = (g: Game) => { const E = G.gEquipment; return [G.EQ_MAX_ENERGY, G.EQ_MAX_MISSILES].map((o) => g.read16(E + o)).join() + "," + [G.EQ_MAX_SUPERS, G.EQ_MAX_PBS, G.EQ_BEAMS, G.EQ_SUIT].map((o) => g.read8(E + o)).join(); };
/** Touch the item at a block: done when the equipment changes. */
export function item(g: Game, bx: number, by: number, extra: Partial<NavGoal> = {}): NavGoal {
  const was = gearKey(g);
  return { name: `item${bx},${by}@${was}`, cells: () => [0, 1].map((k) => ({ x: bx, y: by + k })), reached: (gg) => gearKey(gg) !== was, ...extra };
}

interface Move { name: string; max: number; w: number; noFire?: boolean; keys: (i: number, g: Game) => number; done?: (i: number, g: Game) => boolean }
export interface Step { keys: number[]; x: number; y: number; name: string }
interface Node { pages: Uint8Array[]; h: number; g: number; tried: Set<string>; n: number; parent: Node | null; step: Step | null; cell: string }

const PAGE = 4096;
function pack(s: Uint8Array, base: Node | null): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let o = 0, i = 0; o < s.length; o += PAGE, i++) {
    const p = s.subarray(o, Math.min(o + PAGE, s.length)), b = base?.pages[i];
    out.push(b && Buffer.compare(p, b) === 0 ? b : p.slice());
  }
  return out;
}
function unpack(p: Uint8Array[], into: Uint8Array): Uint8Array {
  let o = 0;
  for (const q of p) { into.set(q, o); o += q.length; }
  return into;
}

let sim: Game | null = null, simBuf: Uint8Array | null = null;
export async function initNav(): Promise<void> {
  if (sim) return;
  sim = (await core()).newGame(coopRom());
  for (let i = 0; i < 5; i++) sim.enableLayer(i, false);
  simBuf = new Uint8Array(sim.saveState().length);
  mkdirSync(PLANS, { recursive: true });
}
export const scratch = () => sim!;

/** The room's blocks now, as a short hash. */
function clipHash(g: Game): string {
  const B = G.gBgPointersAndDimensions;
  const p = g.read32(B + G.BG_CLIP_DECOMP), n = g.read16(B + G.BG_CLIP_WIDTH) * g.read16(B + G.BG_CLIP_HEIGHT) * 2;
  const r = g.region(Region.EWRAM), o = p & 0x3ffff;
  return createHash("md5").update(r.subarray(o, o + n)).digest("latin1");
}

/** The unknown items' blocks (Plasma, Gravity, Space Jump): solid by their sprite, and a shot opens them once she has the item. */
const ITEM_BLOCKS = new Set([0xaa, 0xab, 0xac]);
function softBlocks(g: Game, w: number): Set<number> {
  const out = new Set<number>();
  for (const s of sprites(g)) if (!s.secondary && ITEM_BLOCKS.has(s.id)) for (const dx of [-0.5, 0.5]) for (const dy of [-0.5, 0.5]) out.add(Math.floor(s.y + dy) * w + Math.floor(s.x + dx));
  return out;
}

/** Keys to fire at what's straight ahead: a closed hatch, a block in the way, an enemy. */
function reflex(g: Game, i: number): number {
  if (inBall(g) || hanging(g)) return 0;
  const p = samus(g), f = facing(g), bx = Math.floor(p.x / 16), fy = Math.floor((p.y - 1) / 16);
  const every = i % 6 === 0 ? K.B : 0;
  for (const h of hatches(g)) {
    const dx = (h.bx - bx) * f;
    if (h.state === 0 && !h.locked && dx >= 0 && dx <= 7 && h.by <= fy && h.by + 4 >= fy - 1) return every | (h.type === HATCH_MISSILE || h.type === HATCH_SUPER_MISSILE ? K.R : 0);
  }
  for (let s = 0; s < G.SPRITE_SLOTS; s++) {
    const a = G.gSpriteData + s * G.SPRITE_SIZE;
    if (!(g.read16(a + G.SP_STATUS) & 1) || g.read16(a + G.SP_HEALTH) === 0 || g.read8(a + G.SP_SAMUS_COLLISION) < 3) continue;
    const dx = (g.read16(a + G.SP_X) / 64 - p.x / 16) * f, dy = Math.abs(g.read16(a + G.SP_Y) / 64 - p.y / 16 + 1.2);
    if (dx > 0.3 && dx < 8 && dy < 1.4) return every;
  }
  return 0;
}

/** Select picks the missile type: the byte the HUD highlights isn't exported, so supers are armed by the leg. */
export interface PlanOpts { budget?: number; chunk?: number; seed?: number; first?: Step[]; quiet?: boolean; noCache?: boolean }
export interface Plan { steps: Step[]; found: boolean; h0: number; h: number; frames: number; nodes: number; cached?: boolean }

export function hashGame(g: Game): string {
  return createHash("sha1").update(g.region(Region.EWRAM)).update(g.region(Region.IWRAM)).digest("hex").slice(0, 20);
}

export function plan(g: Game, goal: NavGoal, o: PlanOpts = {}): Plan {
  const file = join(PLANS, `${hashGame(g)}_${goal.name.replace(/[^\w.-]+/g, "_")}_${NAV_VERSION}_${o.chunk ?? 0}_${o.seed ?? 1}.json`);
  if (!o.noCache && existsSync(file)) return { ...JSON.parse(readFileSync(file, "utf8")), cached: true };
  const r = search(g, goal, o);
  if (r.steps.length) writeFileSync(file, JSON.stringify(r));
  return r;
}

function search(real: Game, goal: NavGoal, o: PlanOpts): Plan {
  const g = sim!;
  const budget = o.budget ?? 60000;
  let seed = (o.seed ?? 1) * 7919 >>> 0 || 1;
  const rnd = () => ((seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 2 ** 32);
  const ab: Can = { ...can(real), speed: can(real).speed && goal.speed === true }, fields = new Map<string, L2Field>();
  const fieldNow = (gg: Game): L2Field => {
    const k = clipHash(gg);
    let f = fields.get(k);
    if (!f) { const t = snapTerrain(gg); f = leg2Field(t, ab, goal.cells(gg, t), goal.avoid, softBlocks(gg, t.w)); if (fields.size > 400) fields.clear(); fields.set(k, f); }
    return f;
  };
  const e0 = energy(real), from = key(real);
  const value = (gg: Game) => {
    const f = fieldNow(gg), p = samus(gg);
    return f.value(p.x, p.y, inBall(gg) ? BALL : STAND) + Math.max(0, e0 - energy(gg)) * 0.12 + (goal.bias?.(gg) ?? 0);
  };
  const cell = (gg: Game) => {
    const p = samus(gg), air = !onGround(gg);
    return `${Math.round(p.x / 8)},${Math.round(p.y / 8)},${inBall(gg) ? 1 : hanging(gg) ? 2 : 0},${air ? Math.sign(Math.round(vy(gg) / 40)) + 2 : 0},${Math.round(vx(gg) / 60)},${boosting(gg) ? 1 : 0},${clipHash(gg)}`;
  };
  const root: Node = { pages: pack(real.saveState(), null), h: value(real), g: 0, tried: new Set(), n: 0, parent: null, step: null, cell: cell(real) };
  const nodes: Node[] = [root], seen = new Map<string, Node>([[root.cell, root]]), visits = new Map<string, number>();
  let best = root, frames = 0, found: Node | null = null;
  const child = (node: Node, keys: number[], name: string): Node => {
    const p = samus(g);
    return { pages: [], h: 0, g: node.g + keys.length, tried: new Set(), n: 0, parent: node, step: { keys, x: p.x, y: p.y, name }, cell: "" };
  };
  /** Plays one move from a node; a new node, or null if it led nowhere new. */
  const play = (node: Node, m: Move): Node | null => {
    g.loadState(unpack(node.pages, simBuf!));
    const keys: number[] = [];
    let left = false;
    for (let i = 0; i < m.max; i++) {
      let k = banner(g) ? (i % 24 < 2 ? K.A : 0) : m.keys(i, g);
      if (!m.noFire && !banner(g)) k |= reflex(g, i + node.g);
      keys.push(k); g.runFrame(k); frames++;
      if (goal.reached(g)) { left = true; break; }
      if (g.read16(G.gSubGameMode1) !== G.SUB_GAME_MODE_PLAYING || key(g) !== from) { left = true; break; }
      if (energy(g) === 0 || pose(g) === G.SPOSE_DYING) return null;
      if (!banner(g) && m.done?.(i, g)) break;
    }
    const c = child(node, keys, m.name);
    if (left) {
      if (goal.reached(g) && (!goal.rooms || goal.lift || goal.rooms.includes(key(g)))) return (found = c);
      for (let i = 0; i < 500 && !(playing(g) && key(g) !== from); i++) { g.runFrame(0); frames++; }
      if (goal.reached(g) && (!goal.rooms || goal.rooms.includes(key(g)))) return (found = c);
      return null;
    }
    c.h = value(g); c.cell = cell(g);
    const old = seen.get(c.cell);
    if (old && old.g <= c.g + 4) return null;
    c.pages = pack(g.saveState(), node);
    seen.set(c.cell, c); nodes.push(c);
    if (c.h < best.h - 0.01 && (onGround(g) || hanging(g))) best = c;
    return c;
  };
  // The partner's own moves through the same door, tried first.
  if (o.first) {
    let n: Node | null = root;
    for (const s of o.first) {
      n = play(n, { name: s.name, max: s.keys.length, w: 1, noFire: true, keys: (i) => s.keys[i] });
      if (!n || found) break;
    }
  }
  const chunk = o.chunk ?? 1e9;
  while (!found && frames < budget && !(root.h - best.h >= chunk)) {
    let pick: Node | null = null, pf = Infinity;
    for (const n of nodes) {
      const f = n.h + n.g * 0.006 + n.n * 0.45 + (visits.get(vk(n)) ?? 0) * 0.05;
      if (f < pf) { pf = f; pick = n; }
    }
    if (!pick || pf === Infinity) break;
    g.loadState(unpack(pick.pages, simBuf!));
    const ms = moves(g, fieldNow(g), ab, goal, rnd).filter((m) => !pick!.tried.has(m.name));
    pick.n++;
    visits.set(vk(pick), (visits.get(vk(pick)) ?? 0) + 1);
    if (!ms.length) { pick.n += 50; continue; }
    let w = rnd() * ms.reduce((s, m) => s + m.w, 0), m = ms[0];
    for (const q of ms) { m = q; if ((w -= q.w) <= 0) break; }
    pick.tried.add(m.name);
    play(pick, m);
  }
  const end: Node = found ?? best;
  const steps: Step[] = [];
  for (let n: Node | null = end; n?.step; n = n.parent) steps.unshift(n.step);
  return { steps, found: !!found, h0: root.h, h: found ? 0 : best.h, frames, nodes: nodes.length };
}
const vk = (n: Node) => n.cell.split(",", 2).map((v) => Math.round(Number(v) / 3)).join();

/** The moves worth trying from here, weighted by what the route ahead asks for. */
function moves(g: Game, f: L2Field, ab: Can, goal: NavGoal, rnd: () => number): Move[] {
  const out: Move[] = [];
  const p = samus(g), ball = inBall(g), ground = onGround(g);
  const ahead = f.path(p.x, p.y, ball ? BALL : STAND, 6);
  const bx = Math.floor(p.x / 16), by = Math.floor((p.y - 1) / 16);
  const last = ahead[Math.min(3, ahead.length - 1)], far = ahead[ahead.length - 1];
  const dir = last ? Math.sign(last.x - bx) || Math.sign((far?.x ?? bx) - bx) : 0;
  const up = ahead.some((c) => c.y < by), down = ahead.some((c) => c.y > by);
  const toBall = ahead.slice(0, 4).some((c) => c.m === BALL), toStand = ahead.slice(0, 3).some((c) => c.m === STAND);
  const brk = ahead.slice(0, 5).map((c) => f.breaks(c.x, c.y, c.m)).find((b) => b) ?? null;
  const W = (d: number) => (d === dir ? 3 : dir === 0 ? 1 : 0.6);
  const j = (n: number) => Math.floor(rnd() * n);
  const add = (name: string, w: number, max: number, keys: Move["keys"], done?: Move["done"], noFire = false) => out.push({ name, w, max, keys, done, noFire });
  const landed = (i: number, gg: Game) => i > 3 && (onGround(gg) || hanging(gg));
  if (goal.lift) add("lift", 1.5, 40, () => goal.lift!, (i, gg) => i > 6 && pose(gg) !== G.SPOSE_USING_AN_ELEVATOR && i > 12, true);
  if (hanging(g)) {
    add("pullup", 4, 40, (i) => (i < 20 ? K.Up : 0), (i, gg) => i > 6 && !hanging(gg) && pose(gg) !== 26 && pose(gg) !== 27 && pose(gg) !== 28, true);
    add("climbA", 1.5, 50, (i) => (i > 1 && i < 24 ? K.A : 0), landed, true);
    add("climbF", 2, 40, () => dk(facing(g)), (i, gg) => i > 6 && !hanging(gg) && onGround(gg), true);
    add("letgo", 0.5, 30, (i) => (i < 3 ? K.Down : 0), landed, true);
    for (const d of [1, -1]) add(`hop${d}`, 0.8, 70, (i) => (i > 1 && i < 24 ? K.A : 0) | dk(d), landed, true);
    return out;
  }
  if (ZIPS.has(pose(g))) {
    add("ride", 4, 60, () => 0, (i, gg) => !ZIPS.has(pose(gg)), true);
    add("ridelong", 3, 240, () => 0, (i, gg) => !ZIPS.has(pose(gg)), true);
    for (const d of [0, 1, -1]) add(`zipoff${d}`, 0.5, 60, (i) => (i < 3 ? K.A : 0) | (i > 3 ? dk(d) : 0), landed, true);
    return out;
  }
  if (ball) {
    for (const d of [1, -1]) { const n = 6 + j(6); add(`roll${d},${n}`, W(d) * 1.2, n, () => dk(d), undefined, true); add(`roll${d},26`, W(d), 26, () => dk(d), undefined, true); }
    if (ab.bombs) {
      const bw = brk === "bomb" || brk === "shot" ? 4 : up ? 2 : 0.4;
      for (const d of [0, 1, -1]) add(`bomb${d}`, bw * (d === dir || d === 0 ? 1 : 0.4), 60, (i) => (i < 2 ? K.B : 0) | (i > 24 ? dk(d) : 0), (i, gg) => i > 40 && onGround(gg), true);
      for (const d of [1, -1]) add(`bombaway${d}`, brk ? 1.5 : 0.1, 64, (i) => (i < 2 ? K.B : 0) | (i > 3 && i < 18 ? dk(-d) : i > 40 ? dk(d) : 0), undefined, true);
      if (up) for (const d of [0, dir || 1]) add(`ibj${d}`, 1.2, 330, ibjKeys(d), (i, gg) => i > 60 && onGround(gg), true);
    }
    if (ab.hiJump && ground) for (const d of [0, 1, -1]) for (const h of [8, 22]) add(`balljump${d},${h}`, (up ? 1.4 : 0.4) * (d === dir ? 1.5 : 0.7), 70, (i) => (i < h ? K.A : 0) | dk(d), landed, true);
    add("unmorph", toStand ? 3 : 0.4, 20, (i) => (i < 3 || (i >= 8 && i < 11) ? K.Up : 0), (i, gg) => i > 11 && !inBall(gg), true);
    add("wait", 0.2, 20, () => 0, undefined, true);
    return out;
  }
  if (!ground) {
    for (const d of [0, 1, -1]) { add(`air${d},8`, W(d), 8, () => dk(d), landed); add(`air${d}`, W(d) * 0.8, 60, () => dk(d), landed); }
    for (const d of [1, -1]) add(`walljump${d}`, up ? 0.9 : 0.15, 34, (i) => (i < 2 ? dk(-d) : dk(d)) | (i >= 4 && i < 26 ? K.A : 0), landed, true);
    if (ab.morph) add("airmorph", toBall ? 3 : 0.1, 14, (i) => (i % 5 < 2 ? K.Down : 0) | (i > 8 ? dk(dir) : 0), (i, gg) => inBall(gg), true);
    add("airshootdown", brk && down ? 3 : 0.15, 24, (i) => K.Down | (i % 6 === 2 ? K.B : 0), landed, true);
    if (brk && up) add("airshootup", 1.5, 16, (i) => K.Up | (i % 6 === 2 ? K.B : 0) | (brk === "missile" ? K.R : 0), landed, true);
    if (brk) add("airshoot", 1, 14, (i) => dk(i < 2 ? dir : 0) | (i % 6 === 3 ? K.B : 0) | (brk === "missile" ? K.R : 0), landed, true);
    return out;
  }
  for (const d of [1, -1]) {
    const n = 5 + j(6);
    add(`run${d},${n}`, W(d), n, () => dk(d)); add(`run${d},20`, W(d) * 1.2, 20, () => dk(d)); add(`run${d},44`, W(d) * (up ? 0.4 : 1), 44, () => dk(d));
    const jw = W(d) * (up ? 1.1 : 0.35);
    for (const h of [5, 12, 26]) add(`jump${d},${h}`, jw, 90, (i) => dk(d) | (i > 1 && i < h + 2 ? K.A : 0), landed);
    add(`rise${d}`, jw * 1.2, 20 + j(3) * 4, (i) => dk(d) | (i > 1 ? K.A : 0), landed);
    const s = 8 + j(3) * 6;
    add(`upthen${d},${s}`, jw * 1.2, 90, (i) => (i < 26 ? K.A : 0) | (i > s ? dk(d) : 0), landed);
    add(`shoot${d}`, brk && dir === d ? 2.5 : 0.15, 18, (i) => (i < 2 ? dk(d) : 0) | (i % 7 === 4 ? K.B : 0) | (brk === "missile" ? K.R : 0), undefined, true);
    add(`crouchshoot${d}`, brk && dir === d ? 1 : 0.05, 26, (i) => (i < 2 ? dk(d) : i < 5 ? K.Down : 0) | (i > 9 && i % 7 === 4 ? K.B : 0) | (brk === "missile" ? K.R : 0), undefined, true);
    add(`shootdiag${d}`, brk && up ? 1 : 0.1, 20, (i) => (i < 2 ? dk(d) : K.L) | (i % 7 === 5 ? K.B : 0) | (brk === "missile" ? K.R : 0), undefined, true);
  }
  if (goal.speed && ab.speed) {
    for (const d of [1, -1]) add(`sprint${d}`, 2, 200, () => dk(d), (i, gg) => i > 90 && vx(gg) === 0);
    if (boosting(g)) add("charge", 6, 14, (i) => (i < 8 ? K.Down : 0), undefined, true);
    add("spark", g.read8(G.gSamusData + G.SD_INVINCIBLE + 2) ? 8 : 0.01, 260, (i) => (i > 1 && i < 6 ? K.A : 0), (i, gg) => i > 40 && onGround(gg), true);
  }
  add("jumpup", up ? 1.2 : 0.2, 30, (i) => (i < 26 ? K.A : 0), landed);
  if (ab.morph) add("morph", toBall ? 5 : 0.25, 22, (i) => (i < 3 || (i >= 7 && i < 10) ? K.Down : 0), (i, gg) => i > 10 && pose(gg) === 17, true);
  add("shootup", brk && up ? 2.5 : 0.15, 20, (i) => K.Up | (i % 7 === 5 ? K.B : 0) | (brk === "missile" ? K.R : 0), undefined, true);
  add("shootdown", brk && down ? 3 : 0.1, 46, (i) => (i < 8 ? K.A : 0) | (i > 5 ? K.Down : 0) | (i > 8 && i % 6 === 0 ? K.B : 0) | (brk === "missile" ? K.R : 0), landed, true);
  add("wait", 0.2, 16, () => 0);
  return out;
}

/** Bomb jumps, one after another: a bomb at the top of each hop. */
export const ibjKeys = (d: number) => (i: number, g: Game): number => {
  const v = vy(g), n = i % 2 === 0;
  return (i < 2 || (n && i > 20 && v <= 8 && v > -30 && !onGround(g)) ? K.B : 0) | (i > 70 && v < 0 ? dk(d) : 0);
};
export { snapTerrain, breaker, CLIP, BEH };
