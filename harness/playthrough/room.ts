// Reading the room a game is in (read-only): clipdata per block, the area's doors (from the
// ROM's own door tables), hatches, tanks, and an ASCII map. The navigator (pilot.ts) plans
// over this. Blocks are 16 px; positions here are in pixels unless named `b*` (blocks).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { G, ROOT, type Game } from "../lib.ts";

/** A few ROM symbols that game.ts doesn't export, read from the decompilation's map file
 *  (never hand-copied). */
let mapSyms: Map<string, number> | null = null;
export function romSym(name: string): number {
  if (!mapSyms) {
    mapSyms = new Map();
    const txt = readFileSync(join(ROOT, ".env/src/mzm/mzm_us.map"), "utf8");
    for (const m of txt.matchAll(/^\s+0x([0-9a-f]{8})\s+(\w+)\s*$/gm)) mapSyms.set(m[2], parseInt(m[1], 16));
  }
  const a = mapSyms.get(name);
  if (a === undefined) throw new Error(`no symbol ${name} in mzm_us.map`);
  return a;
}

export const CLIP = { AIR: 0, SOLID: 1, ENEMY_ONLY: 8, STOP_ENEMY: 9, TANK: 10, DOOR: 11, PASS_BOTTOM: 12 } as const;
export const BEH = {
  ELEVATOR_DOWN: 1, ELEVATOR_UP: 2, DOOR_TRANSITION: 3, VERT_UP: 4, VERT_DOWN: 5,
  SHOT_FIRST: 0x10, SHOT_LAST: 0x1a, BOMB_NEVER: 0x1b, BOMB_REFORM: 0x1c, MISSILE_NEVER: 0x1d, MISSILE_NO: 0x1e,
  SUPER_NEVER: 0x1f, SUPER_NO: 0x20, SPEED_NO: 0x21, SPEED_REFORM: 0x22, CRUMBLE: 0x23, PB: 0x24, SCREW: 0x25,
  VCHAIN_FIRST: 0x26, HCHAIN_LAST: 0x2d, SLOW_CRUMBLE: 0x2e,
  HIDDEN_TANK_FIRST: 0x34, TANK_FIRST: 0x38, TANK_LAST: 0x3f,
  WATER: 0x40, LAVA: 0x41, WEAK_ACID: 0x42, STRONG_ACID: 0x43,
  NO_DOOR: 0x7f, GRAY_DOOR: 0x80, REGULAR_DOOR: 0x81, MISSILE_DOOR: 0x82, SUPER_DOOR: 0x83, PB_DOOR: 0x84,
} as const;

/** What breaks a block (its behaviour), or null if it's not breakable. */
export function breaker(beh: number): "shot" | "bomb" | "missile" | "super" | "speed" | "crumble" | "pb" | "screw" | null {
  if (beh >= BEH.SHOT_FIRST && beh <= BEH.SHOT_LAST) return "shot";
  if (beh === BEH.BOMB_NEVER || beh === BEH.BOMB_REFORM) return "bomb";
  if (beh >= BEH.VCHAIN_FIRST && beh <= BEH.HCHAIN_LAST) return "bomb";
  if (beh === BEH.MISSILE_NEVER || beh === BEH.MISSILE_NO) return "missile";
  if (beh === BEH.SUPER_NEVER || beh === BEH.SUPER_NO) return "super";
  if (beh === BEH.SPEED_NO || beh === BEH.SPEED_REFORM) return "speed";
  if (beh === BEH.CRUMBLE || beh === BEH.SLOW_CRUMBLE) return "crumble";
  if (beh === BEH.PB) return "pb";
  if (beh === BEH.SCREW) return "screw";
  return null;
}

export interface Terrain {
  w: number;
  h: number;
  /** Clip value (the room's raw clipdata). */
  val(bx: number, by: number): number;
  /** Collision type (CLIP.*). Outside the room counts as solid. */
  type(bx: number, by: number): number;
  behav(bx: number, by: number): number;
  /** Solid for Samus (walls, slopes, doors, tanks' blocks). */
  solid(bx: number, by: number): boolean;
  /** Something she can stand on (solid or a pass-through-from-below platform). */
  floor(bx: number, by: number): boolean;
  slope(bx: number, by: number): boolean;
}

/** The current room's clipdata, read live (hatches and broken blocks show as they are now). */
export function terrain(g: Game): Terrain {
  const B = G.gBgPointersAndDimensions;
  const p = g.read32(B + G.BG_CLIP_DECOMP), w = g.read16(B + G.BG_CLIP_WIDTH), h = g.read16(B + G.BG_CLIP_HEIGHT);
  const T = G.gTilemapAndClipPointers;
  const coll = g.read32(T + 4), beh = g.read32(T + G.TC_CLIP_BEHAVIORS);
  const out = (x: number, y: number) => x < 0 || y < 0 || x >= w || y >= h;
  const val = (x: number, y: number) => (out(x, y) ? 0 : g.read16(p + 2 * (y * w + x)));
  const type = (x: number, y: number) => (out(x, y) ? CLIP.SOLID : g.read8(coll + val(x, y)));
  const behav = (x: number, y: number) => (out(x, y) ? 0 : g.read16(beh + 2 * val(x, y)));
  const solid = (x: number, y: number) => { const t = type(x, y); return t === CLIP.SOLID || t === CLIP.TANK || t === CLIP.DOOR || (t >= 2 && t <= 7); };
  const floor = (x: number, y: number) => solid(x, y) || type(x, y) === CLIP.PASS_BOTTOM;
  const slope = (x: number, y: number) => { const t = type(x, y); return t >= 2 && t <= 7; };
  return { w, h, val, type, behav, solid, floor, slope };
}

/** A snapshot copy of the terrain (cheap to query many times). */
export function snapTerrain(g: Game): Terrain {
  const t = terrain(g);
  const n = t.w * t.h;
  const ty = new Uint8Array(n), be = new Uint16Array(n), va = new Uint16Array(n);
  for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) {
    const i = y * t.w + x;
    ty[i] = t.type(x, y); be[i] = t.behav(x, y); va[i] = t.val(x, y);
  }
  const out = (x: number, y: number) => x < 0 || y < 0 || x >= t.w || y >= t.h;
  const type = (x: number, y: number) => (out(x, y) ? CLIP.SOLID : ty[y * t.w + x]);
  const solid = (x: number, y: number) => { const c = type(x, y); return c === CLIP.SOLID || c === CLIP.TANK || c === CLIP.DOOR || (c >= 2 && c <= 7); };
  return {
    w: t.w, h: t.h,
    val: (x, y) => (out(x, y) ? 0 : va[y * t.w + x]),
    type,
    behav: (x, y) => (out(x, y) ? 0 : be[y * t.w + x]),
    solid,
    floor: (x, y) => solid(x, y) || type(x, y) === CLIP.PASS_BOTTOM,
    slope: (x, y) => { const c = type(x, y); return c >= 2 && c <= 7; },
  };
}

export interface Door {
  /** Its index in the area's door table (what gLastDoorUsed holds). */
  id: number;
  type: number;
  room: number;
  x0: number; x1: number; y0: number; y1: number;
  dest: number;
  xExit: number; yExit: number;
}

const doorCache = new Map<number, Door[]>();
/** The area's doors, from the ROM. */
export function areaDoors(g: Game, area: number): Door[] {
  let d = doorCache.get(area);
  if (d) return d;
  d = [];
  const base = g.read32(G.sAreaDoorsPointers + area * 4);
  for (let i = 0; i < 255; i++) {
    const a = base + i * G.DOOR_STRIDE;
    const type = g.read8(a);
    if (type === 0) break;
    const s8 = (v: number) => (v << 24) >> 24;
    d.push({ id: i, type, room: g.read8(a + 1), x0: g.read8(a + 2), x1: g.read8(a + 3), y0: g.read8(a + 4), y1: g.read8(a + 5),
      dest: g.read8(a + 6), xExit: s8(g.read8(a + 7)), yExit: s8(g.read8(a + 8)) });
  }
  doorCache.set(area, d);
  return d;
}

/** Area connections (elevators and the like): [fromArea, fromDoor, toArea]. */
let areaConns: number[][] | null = null;
export function areaConnections(g: Game): number[][] {
  if (areaConns) return areaConns;
  areaConns = [];
  const base = romSym("sAreaConnections");
  for (let i = 0; i < 64; i++) {
    const a = g.read8(base + i * 3);
    if (a === 0xff) break;
    areaConns.push([a, g.read8(base + i * 3 + 1), g.read8(base + i * 3 + 2)]);
  }
  return areaConns;
}

/** Where a door leads: area, room, and the destination door. */
export function doorTarget(g: Game, area: number, d: Door): { area: number; room: number; door: Door } | null {
  const isConn = (d.type & 0xf) === 1;
  const toArea = isConn ? areaConnections(g).find((c) => c[0] === area && c[1] === d.id)?.[2] : area;
  if (toArea === undefined) return null;
  const dd = areaDoors(g, toArea)[d.dest];
  if (!dd) return null;
  return { area: toArea, room: dd.room, door: dd };
}

export const doorsOf = (g: Game, area: number, room: number) => areaDoors(g, area).filter((d) => d.room === room && (d.type & 0xf) !== 0);

export interface Hatch { slot: number; exists: boolean; state: number; type: number; bx: number; by: number; door: number; facingRight: boolean; locked: number }
export function hatches(g: Game): Hatch[] {
  const out: Hatch[] = [];
  for (let i = 0; i < G.HATCH_SLOTS; i++) {
    const a = G.gHatchData + i * G.HATCH_SIZE;
    const b0 = g.read8(a), b1 = g.read8(a + 1);
    if (!(b0 & 1)) continue;
    out.push({ slot: i, exists: true, facingRight: (b0 & 0x10) !== 0, state: b1 & 3, locked: (b1 >> 2) & 3, type: g.read8(a + G.HATCH_TYPE),
      bx: g.read8(a + G.HATCH_X), by: g.read8(a + G.HATCH_Y), door: g.read8(a + G.HATCH_SOURCE_DOOR) });
  }
  return out;
}

export const area = (g: Game) => g.read8(G.gCurrentArea);
export const roomNo = (g: Game) => g.read8(G.gCurrentRoom);
export const roomKey = (g: Game) => `${area(g)}:${roomNo(g)}`;
/** Samus's feet, in pixels. */
export const samus = (g: Game) => ({ x: g.read16(G.gSamusData + G.SD_X) / 4, y: g.read16(G.gSamusData + G.SD_Y) / 4 });
export const pose = (g: Game) => g.read8(G.gSamusData + G.SD_POSE);
export const onGround = (g: Game) => g.read8(G.gSamusData + G.SD_STANDING) === G.STANDING_GROUND;
export const energy = (g: Game) => g.read16(G.gEquipment + G.EQ_CUR_ENERGY);

/** The tanks in the room's clipdata (visible or hidden): block, kind. */
export function tanks(t: Terrain): { bx: number; by: number; beh: number; hidden: boolean }[] {
  const out = [];
  for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) {
    const b = t.behav(x, y);
    if (b >= BEH.HIDDEN_TANK_FIRST && b <= BEH.TANK_LAST) out.push({ bx: x, by: y, beh: b, hidden: b < BEH.TANK_FIRST });
  }
  return out;
}

/** The room as ASCII: # solid, / slope, D door, = platform, T tank, b/s/m/S/p/c breakables,
 *  ~ liquid, e elevator, > transition, . air. */
export function ascii(t: Terrain, mark?: { bx: number; by: number; ch: string }[]): string {
  const ch = (x: number, y: number) => {
    const m = mark?.find((q) => q.bx === x && q.by === y);
    if (m) return m.ch;
    const ty = t.type(x, y), b = t.behav(x, y), br = breaker(b);
    if (b >= BEH.HIDDEN_TANK_FIRST && b <= BEH.TANK_LAST) return "T";
    if (br) return { shot: "s", bomb: "b", missile: "m", super: "S", speed: "B", crumble: "c", pb: "p", screw: "w" }[br];
    if (ty === CLIP.SOLID) return "#";
    if (ty >= 2 && ty <= 7) return "/";
    if (ty === CLIP.DOOR) return "D";
    if (ty === CLIP.PASS_BOTTOM) return "=";
    if (b === BEH.ELEVATOR_DOWN || b === BEH.ELEVATOR_UP) return "e";
    if (b === BEH.DOOR_TRANSITION || b === BEH.VERT_UP || b === BEH.VERT_DOWN) return ">";
    if (b >= BEH.WATER && b <= BEH.STRONG_ACID) return "~";
    return ".";
  };
  const rows: string[] = [];
  const head = "    " + Array.from({ length: t.w }, (_, x) => (x % 10 === 0 ? String((x / 10) % 10) : " ")).join("");
  rows.push(head);
  for (let y = 0; y < t.h; y++) {
    let r = "";
    for (let x = 0; x < t.w; x++) r += ch(x, y);
    rows.push(y.toString().padStart(3) + " " + r);
  }
  return rows.join("\n");
}
