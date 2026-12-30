// The co-op systems sweep's kit (#63): a linked pair driven by buttons, with every frame watched
// for co-op invariants, clips as contact sheets, the shared world read from both games, and the
// way the page loads a save. Set-up (warp, gear, placing Samus) may write memory; checks never do.
import { mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { linkedPair, warp, playing, brightness, writePng, core, coopRom, ROOT, G, Key, sprites, type Game } from "../lib.ts";
import { partnerOff } from "./watch.ts";
import { defaults, type Values } from "../../web/src/settings.ts";
import { CoopHost } from "../../web/src/link/host.ts";
import { localPair, pump } from "../../web/src/link/protocol.ts";
import { bootToGameplay } from "../../web/src/play/boot.ts";

export { G, Key, warp, playing, sprites };
export const OUTDIR = join(ROOT, "harness", "playthrough", "out");
mkdirSync(OUTDIR, { recursive: true });

export const AREA = ["Brinstar", "Kraid", "Norfair", "Ridley", "Tourian", "Crateria", "Chozodia"];
/** Rooms per area (the decompilation's RoomEntryRom tables, less their terminator). */
export const ROOMS = [41, 41, 56, 32, 19, 21, 98];
export const BEAM = { LONG: 1, ICE: 2, WAVE: 4, PLASMA: 8, CHARGE: 16, BOMBS: 128 };
export const MISC = { HIJUMP: 1, SPEED: 2, SPACE: 4, SCREW: 8, VARIA: 16, GRAVITY: 32, MORPH: 64, GRIP: 128 };
/** The decompilation's ClipdataBehavior values the sweep looks for (constants/clipdata.h). */
export const CLIP = { ELEVATOR_DOWN: 1, ELEVATOR_UP: 2 };

export const room = (g: Game) => `${g.read8(G.gCurrentArea)}:${g.read8(G.gCurrentRoom)}`;
export const areaOf = (g: Game) => g.read8(G.gCurrentArea);
/** Samus's position in pixels (feet centre). */
export const pos = (g: Game) => ({ x: g.read16(G.gSamusData + G.SD_X) / 4, y: g.read16(G.gSamusData + G.SD_Y) / 4 });
export const cam = (g: Game) => ({ x: g.read16(G.gBg1XPosition) / 4, y: g.read16(G.gBg1YPosition) / 4 });
export const poseOf = (g: Game) => g.read8(G.gSamusData + G.SD_POSE);
export const mode = (g: Game) => `${g.read16(G.gMainGameMode)}/${g.read16(G.gSubGameMode1)}`;
export const energy = (g: Game) => g.read16(G.gEquipment + G.EQ_CUR_ENERGY);

export interface Gear { energy?: number; missiles?: number; supers?: number; pbs?: number; beams?: number; misc?: number }
export const LATE: Gear = { energy: 999, missiles: 120, supers: 20, pbs: 10, beams: 0x1f | BEAM.BOMBS, misc: 0xff };
/** Set-up only. */
export function gear(g: Game, q: Gear): void {
  const E = G.gEquipment;
  if (q.energy !== undefined) { g.write16(E + G.EQ_MAX_ENERGY, q.energy); g.write16(E + G.EQ_CUR_ENERGY, q.energy); }
  if (q.missiles !== undefined) { g.write16(E + G.EQ_MAX_MISSILES, q.missiles); g.write16(E + G.EQ_CUR_MISSILES, q.missiles); }
  if (q.supers !== undefined) { g.write8(E + G.EQ_MAX_SUPERS, q.supers); g.write8(E + G.EQ_MAX_SUPERS + 6, q.supers); }
  if (q.pbs !== undefined) { g.write8(E + G.EQ_MAX_PBS, q.pbs); g.write8(E + G.EQ_CUR_PBS, q.pbs); }
  if (q.beams !== undefined) { g.write8(E + G.EQ_BEAMS, q.beams); g.write8(E + G.EQ_BEAMS_ON, q.beams); }
  if (q.misc !== undefined) { g.write8(E + G.EQ_SUIT, q.misc); g.write8(E + G.EQ_SUIT_ON, q.misc); }
}
/** Set-up only: Samus at a pixel position. */
export function placeAt(g: Game, x: number, y: number): void {
  g.write16(G.gSamusData + G.SD_X, Math.round(x * 4));
  g.write16(G.gSamusData + G.SD_Y, Math.round(y * 4));
}
export const setEvent = (g: Game, e: number) =>
  g.write32(G.gEventsTriggered + (e >> 5) * 4, g.read32(G.gEventsTriggered + (e >> 5) * 4) | (1 << (e & 31)));

// ---------------------------------------------------------------------------------------------
// The shared world, read from a game (what D43, D26 and D39 say both games agree on).

const PRIVATE_EVENTS0 = (1 << 0) | (1 << G.EVENT_EASY) | (1 << G.EVENT_HARD) | (1 << G.EVENT_DEOREM_FIRST) | (1 << G.EVENT_DEOREM_SECOND);
export interface World {
  events: number[];
  scenes: number;
  map: number[];
  hatches: number[];
  stations: number;
  items: string[][];
  maxEnergy: number; maxMissiles: number; maxSupers: number; maxPbs: number; beams: number; suit: number;
}
export function world(g: Game): World {
  const events = Array.from({ length: 8 }, (_, i) => (g.read32(G.gEventsTriggered + 4 * i) & (i === 0 ? ~PRIVATE_EVENTS0 : ~0)) >>> 0);
  const map = Array.from({ length: G.WORLD_AREAS * G.MINIMAP_SIZE }, (_, i) => g.read32(G.VISITED_MINIMAP_TILES + 4 * i) >>> 0);
  const hatches = Array.from({ length: G.WORLD_AREAS * G.HATCH_WORDS }, (_, i) => g.read32(G.HATCHES_OPENED + 4 * i) >>> 0);
  const items: string[][] = [];
  for (let a = 0; a < G.WORLD_AREAS; a++) {
    const n = g.read8(G.gNumberOfItemsCollected + a);
    const l: string[] = [];
    for (let i = 0; i < n && i < G.ITEMS_PER_AREA; i++) l.push(g.readBytes(G.gItemsCollected + (a * G.ITEMS_PER_AREA + i) * 4, 4).join(","));
    items.push(l.sort());
  }
  const E = G.gEquipment;
  return {
    events, scenes: g.read32(G.gInGameCutscenesTriggered) >>> 0, map, hatches, stations: g.read8(E + G.EQ_MAP_STATUS), items,
    maxEnergy: g.read16(E + G.EQ_MAX_ENERGY), maxMissiles: g.read16(E + G.EQ_MAX_MISSILES), maxSupers: g.read8(E + G.EQ_MAX_SUPERS),
    maxPbs: g.read8(E + G.EQ_MAX_PBS), beams: g.read8(E + G.EQ_BEAMS), suit: g.read8(E + G.EQ_SUIT),
  };
}
/** What differs between two games' worlds (empty: they agree). `equipment` off when sharing is. */
export function worldDiff(a: World, b: World, equipment = true): string[] {
  const out: string[] = [];
  const words = (name: string, x: number[], y: number[], per = 0) => {
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) {
      out.push(per ? `${name}[${AREA[Math.floor(i / per)]}:${i % per}] ${x[i].toString(16)}!=${y[i].toString(16)}` : `${name}[${i}] ${x[i].toString(16)}!=${y[i].toString(16)}`);
      if (out.length > 12) return;
    }
  };
  words("events", a.events, b.events);
  if (a.scenes !== b.scenes) out.push(`scenes ${a.scenes.toString(16)}!=${b.scenes.toString(16)}`);
  words("map", a.map, b.map, G.MINIMAP_SIZE);
  words("hatches", a.hatches, b.hatches, G.HATCH_WORDS);
  if (a.stations !== b.stations) out.push(`map stations ${a.stations}!=${b.stations}`);
  if (equipment) {
    for (let i = 0; i < a.items.length; i++) {
      const x = a.items[i].join(" "), y = b.items[i].join(" ");
      if (x !== y) out.push(`items ${AREA[i]}: [${x}] vs [${y}]`);
    }
    for (const k of ["maxEnergy", "maxMissiles", "maxSupers", "maxPbs", "beams", "suit"] as const)
      if (a[k] !== b[k]) out.push(`${k} ${a[k]}!=${b[k]}`);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// A watched linked pair.

export type Pair = Awaited<ReturnType<typeof linkedPair>>;
export interface Failure { frame: number; key: string; what: string }

/** Per-frame co-op invariants on a pair (harness/playthrough README: "Finding bugs"). */
export class Watch {
  p: Pair;
  frame = 0;
  failures: Failure[] = [];
  label = "";
  /** Frames the worlds have disagreed for, by kind. */
  private worldOff = 0;
  private lastWorldDiff: string[] = [];
  private drawOff = { a: 0, b: 0 };
  private drawStray = { a: 0, b: 0 };
  private drawFar = { a: 0, b: 0 };
  private stillFor = { a: 0, b: 0 };
  private lastPlace = { a: "", b: "" };
  private sameVideo = { a: 0, b: 0 };
  private lastVideo = { a: 0, b: 0 };
  private seen = new Set<string>();
  /** Equipment compared too (sharing on). */
  equipment = true;
  /** Partner-drawing checks on (off while a test means the partner hidden). */
  drawing = true;
  clipA: Clip | null = null;
  clipB: Clip | null = null;
  log: (s: string) => void;
  constructor(p: Pair, log: (s: string) => void = console.log) {
    this.p = p;
    this.log = log;
  }
  fail(key: string, what: string): void {
    const k = `${this.label}|${key}`;
    if (this.seen.has(k)) return;
    this.seen.add(k);
    this.failures.push({ frame: this.frame, key: k, what });
    this.log(`  !! [${this.label} f${this.frame}] ${key}: ${what}`);
  }
  /** One frame of both, with keys, then the checks. */
  step(ka = 0, kb = 0): void {
    this.p.step(ka, kb);
    this.frame++;
    this.clipA?.grab(this.p.a.game);
    this.clipB?.grab(this.p.b.game);
    this.check(ka, kb);
  }
  run(n: number, ka = 0, kb = 0): void {
    for (let i = 0; i < n; i++) this.step(ka, kb);
  }
  /** Steps until `done` (at most n frames); returns frames taken or -1. */
  until(done: () => boolean, n: number, ka: number | ((i: number) => number) = 0, kb: number | ((i: number) => number) = 0): number {
    for (let i = 0; i < n; i++) {
      if (done()) return i;
      this.step(typeof ka === "function" ? ka(i) : ka, typeof kb === "function" ? kb(i) : kb);
    }
    return done() ? n : -1;
  }
  private check(ka: number, kb: number): void {
    const A = this.p.a.game, B = this.p.b.game;
    // Sane game modes.
    for (const [who, g] of [["A", A], ["B", B]] as const) {
      const m = g.read16(G.gMainGameMode);
      if (![G.GM_INGAME, G.GM_MAP_SCREEN, G.GM_CUTSCENE, G.GM_GAMEOVER, G.GM_TOURIAN_ESCAPE, G.GM_CHOZODIA_ESCAPE].includes(m))
        this.fail(`${who} mode`, `main game mode ${m} while playing a session`);
      if (playing(g)) {
        const E = G.gEquipment;
        const e = g.read16(E + G.EQ_CUR_ENERGY), me = g.read16(E + G.EQ_MAX_ENERGY);
        const mi = g.read16(E + G.EQ_CUR_MISSILES), mm = g.read16(E + G.EQ_MAX_MISSILES);
        const pb = g.read8(E + G.EQ_CUR_PBS), mp = g.read8(E + G.EQ_MAX_PBS);
        if (e > me || me > 1299) this.fail(`${who} energy`, `energy ${e}/${me}`);
        if (mi > mm || mm > 999) this.fail(`${who} missiles`, `missiles ${mi}/${mm}`);
        if (pb > mp) this.fail(`${who} pbs`, `power bombs ${pb}/${mp}`);
      }
    }
    // The shared world agrees within ~5 s of both playing (it's traded twice a second).
    if (this.frame % 15 === 0) {
      const d = worldDiff(world(A), world(B), this.equipment);
      if (d.length && playing(A) && playing(B)) {
        this.worldOff += 15;
        this.lastWorldDiff = d;
        if (this.worldOff > 300) this.fail("world", d.slice(0, 6).join("; "));
      } else if (!d.length) this.worldOff = 0;
    }
    // Drawing the partner: when both play in one room with the partner in view, drawn near them;
    // in different rooms, not drawn.
    if (this.drawing) for (const side of ["a", "b"] as const) {
      const me = this.p[side].game, them = this.p[side === "a" ? "b" : "a"].game;
      const n = this.p[side].mailbox.partnerOamCount;
      const same = room(me) === room(them) && playing(me) && playing(them);
      const c = cam(me), t = pos(them);
      const sx = t.x - c.x, sy = t.y - c.y;
      const inView = sx > 16 && sx < 224 && sy > 24 && sy < 150;
      const W = side.toUpperCase();
      if (same && inView && !this.p[side].partnerPresence) { /* not heard yet */ }
      if (same && inView) {
        this.drawOff[side] = n === 0 ? this.drawOff[side] + 1 : 0;
        if (this.drawOff[side] > 45) this.fail(`${W} draws partner`, `same room ${room(me)}, partner at screen ${sx | 0},${sy | 0}, not drawn for 45 frames`);
        if (n > 0) {
          const off = partnerOff(me, n, Math.round(sx), Math.round(sy) - 16), near = off <= 16;
          this.drawFar[side] = near ? 0 : this.drawFar[side] + 1;
          if (this.drawFar[side] > 30) this.fail(`${W} partner place`, `partner drawn away from where they are (${room(me)}, want ~${sx | 0},${sy | 0}, ${off} px off)`);
        }
      } else this.drawOff[side] = 0;
      const apart = room(me) !== room(them) && playing(me);
      this.drawStray[side] = apart && n > 0 ? this.drawStray[side] + 1 : 0;
      if (this.drawStray[side] > 30) this.fail(`${W} stray partner`, `partner drawn in ${room(me)} while they're in ${room(them)}`);
    }
    // Stuck: in play, held a direction, and nothing moved for 10 s.
    for (const [side, k] of [["a", ka], ["b", kb]] as const) {
      const g = this.p[side].game;
      const place = `${room(g)} ${pos(g).x | 0},${pos(g).y | 0} ${mode(g)}`;
      if (place === this.lastPlace[side] && k & (Key.Left | Key.Right) && playing(g)) this.stillFor[side]++;
      else this.stillFor[side] = 0;
      this.lastPlace[side] = place;
      if (this.stillFor[side] > 600) this.fail(`${side.toUpperCase()} stuck`, `no movement for 10 s at ${place}`);
      // A frozen picture while in play (a hung game): the same frame for 5 s.
      if (this.frame % 4 === 0) {
        const v = g.video();
        let h = 0;
        for (let i = 0; i < v.length; i += 97) h = (h * 31 + v[i]) | 0;
        this.sameVideo[side] = h === this.lastVideo[side] && playing(g) ? this.sameVideo[side] + 4 : 0;
        this.lastVideo[side] = h;
        if (this.sameVideo[side] > 300 && k && !g.read16(G.gPreventMovementTimer)) /* (a banner is a still picture) */ this.fail(`${side.toUpperCase()} frozen`, `picture unchanged 5 s in play at ${place}`);
      }
      // A bright frame while a room loads (the screen should be dark: #51, #54).
      if (g.read16(G.gMainGameMode) === G.GM_INGAME && g.read16(G.gSubGameMode1) === 0) {
        const br = brightness(g);
        if (br > 40) this.fail(`${side.toUpperCase()} bright load`, `brightness ${br | 0} during a room load into ${room(g)}`);
      }
    }
  }
  /** The current world disagreement (for reports). */
  get worldNow(): string[] {
    return worldDiff(world(this.p.a.game), world(this.p.b.game), this.equipment);
  }
}

/** A linked pair under a Watch. */
export async function watchedPair(rules: Values = {}, state?: Uint8Array, log?: (s: string) => void) {
  const p = await linkedPair({ ...defaults(), ...rules }, state);
  const w = new Watch(p, log);
  w.run(10);
  return w;
}

/** A pair loaded the way the page loads saved games: each host gets its file, both linked,
 * then each boots past the title and file select into play (lobby.ts, boot.ts). */
export async function pairFromSaves(saveA: Uint8Array, saveB: Uint8Array, rules: Values = {}, log?: (s: string) => void) {
  const c = await core();
  const rom = coopRom();
  const [la, lb] = localPair();
  const a = new CoopHost(c.newGame(rom), { ...defaults(), ...rules }, true);
  const b = new CoopHost(c.newGame(rom), { ...defaults(), ...rules }, false);
  a.partner = { name: "B", suit: 1 };
  b.partner = { name: "A", suit: 0 };
  a.suit = 0;
  b.suit = 1;
  a.attach(la);
  b.attach(lb);
  a.game.restoreSaveData(saveA);
  b.game.restoreSaveData(saveB);
  const okA = bootToGameplay(a.game, { fileSlot: 0 }), okB = bootToGameplay(b.game, { fileSlot: 0 });
  const step = (ka = 0, kb = 0) => { a.step(ka); b.step(kb); pump(la); pump(lb); };
  const run = (n: number, ka = 0, kb = 0) => { for (let i = 0; i < n; i++) step(ka, kb); };
  const done = () => { a.game.destroy(); b.game.destroy(); };
  const w = new Watch({ a, b, la, lb, step, run, done } as Pair, log);
  return { w, okA, okB };
}

// ---------------------------------------------------------------------------------------------
// Clips: frames kept in memory, written as a contact sheet PNG (every nth frame, 6 across).

export class Clip {
  frames: Uint8Array[] = [];
  marks: number[] = [];
  max: number;
  constructor(max = 2400) {
    this.max = max;
  }
  grab(g: Game): void {
    if (this.frames.length < this.max) this.frames.push(g.video().slice());
  }
  /** Writes out/<name>.png: frames [from, to) every `every`, 6 across, half size if many. */
  sheet(name: string, every = 8, from = 0, to = this.frames.length, cols = 6): string {
    const pick: Uint8Array[] = [];
    for (let i = from; i < Math.min(to, this.frames.length); i += every) pick.push(this.frames[i]);
    if (!pick.length) return "";
    const rows = Math.ceil(pick.length / cols);
    const W = 240 * cols + (cols - 1) * 2, H = 160 * rows + (rows - 1) * 2;
    const out = new Uint8Array(W * H * 4).fill(60);
    pick.forEach((f, k) => {
      const ox = (k % cols) * 242, oy = Math.floor(k / cols) * 162;
      for (let y = 0; y < 160; y++) out.set(f.subarray(y * 960, y * 960 + 960), ((oy + y) * W + ox) * 4);
    });
    const path = join(OUTDIR, `${name}.png`);
    writePng(path, out, W, H);
    return path;
  }
  reset(): void {
    this.frames = [];
  }
}

// ---------------------------------------------------------------------------------------------
// Rooms: doors from the ROM's tables; hatches, tanks, elevators from a loaded room.

export interface DoorRow { index: number; type: number; room: number; xs: number; xe: number; ys: number; ye: number; dest: number }
export function doors(g: Game, area: number): DoorRow[] {
  const base = g.read32(G.sAreaDoorsPointers + area * 4);
  const out: DoorRow[] = [];
  for (let i = 0; i < 256; i++) {
    const d = base + i * G.DOOR_STRIDE;
    const type = g.read8(d);
    if (i > 0 && type === 0) break;
    out.push({ index: i, type, room: g.read8(d + 1), xs: g.read8(d + 2), xe: g.read8(d + 3), ys: g.read8(d + 4), ye: g.read8(d + 5), dest: g.read8(d + 6) });
  }
  return out;
}
export interface Hatch { slot: number; type: number; x: number; y: number; door: number; state: number; locked: number }
export function hatches(g: Game): Hatch[] {
  const out: Hatch[] = [];
  for (let i = 0; i < G.HATCH_SLOTS; i++) {
    const h = G.gHatchData + i * G.HATCH_SIZE;
    const b0 = g.read8(h), b1 = g.read8(h + 1);
    if (!(b0 & 1)) continue;
    out.push({ slot: i, type: g.read8(h + G.HATCH_TYPE), x: g.read8(h + G.HATCH_X), y: g.read8(h + G.HATCH_Y), door: g.read8(h + G.HATCH_SOURCE_DOOR), state: b1 & 3, locked: (b1 >> 2) & 3 });
  }
  return out;
}
/** A block's clip behavior in the loaded room. */
export function clipAt(g: Game, x: number, y: number): number {
  const clipPtr = g.read32(G.gBgPointersAndDimensions + G.BG_CLIP_DECOMP);
  const w = g.read16(G.gBgPointersAndDimensions + G.BG_CLIP_WIDTH);
  const beh = g.read32(G.gTilemapAndClipPointers + G.TC_CLIP_BEHAVIORS);
  return g.read16(beh + g.read16(clipPtr + (y * w + x) * 2) * 2);
}
export const roomSize = (g: Game) => ({ w: g.read16(G.gBgPointersAndDimensions + G.BG_CLIP_WIDTH), h: g.read16(G.gBgPointersAndDimensions + G.BG_CLIP_HEIGHT) });

// ---------------------------------------------------------------------------------------------
// Buttons.

/** Walks one player toward pixel x (holding Left/Right), jumping when blocked. Returns keys. */
export function toward(g: Game, x: number, i: number): number {
  const p = pos(g);
  if (Math.abs(p.x - x) < 3) return 0;
  const dir = p.x < x ? Key.Right : Key.Left;
  const vx = g.read16(G.gSamusData + G.SD_X_VELOCITY);
  const jump = vx === 0 && i % 40 < 20 ? Key.A : 0;
  return dir | jump;
}

/** A log that prints and keeps lines, written to out/<name>.log at the end. */
export function logger(name: string) {
  const path = join(OUTDIR, `${name}.log`);
  writeFileSync(path, "");
  const lines: string[] = [];
  const log = (s: string) => {
    console.log(s);
    lines.push(s);
    appendFileSync(path, s + "\n");
  };
  return { log, lines, path };
}

/** Pickup sprites game.ts doesn't export (the decompilation's PrimarySprite enum). */
export const PSPRITE = { MORPH_BALL: G.PSPRITE_MORPH_BALL, CHARGE_BEAM: 68, POWER_GRIP: 76 } as const;
/** Samus poses game.ts doesn't export (the decompilation's SamusPose enum). */
export const POSE = { CROUCHING: 4, MORPHING: 16, MORPH_BALL: 17, ROLLING: 18, UNMORPHING: 19, USING_AN_ELEVATOR: 29, FACING_THE_FOREGROUND: 30 } as const;
/** Frames the game holds Samus still (an item's banner); 16 bits. */
export const heldStill = (g: Game) => g.read16(G.gPreventMovementTimer);
/** Whether a block is solid to Samus by collision type (air and pass-through ones aren't); outside the room is. */
export function isSolid(g: Game, x: number, y: number): boolean {
  const T = G.gTilemapAndClipPointers, B = G.gBgPointersAndDimensions, w = g.read16(B + G.BG_CLIP_WIDTH);
  if (x < 0 || y < 0 || x >= w || y >= g.read16(B + G.BG_CLIP_HEIGHT)) return true;
  const clip = g.read16(g.read32(B + G.BG_CLIP_DECOMP) + (y * w + x) * 2);
  return g.read8(g.read32(T + 4) + clip) !== 0;
}
/** Whether Samus, standing where she is, overlaps a solid block (blocks at her middle column). */
export function inWall(g: Game): boolean {
  const p = pos(g), bx = Math.floor(p.x / 16), low = [POSE.MORPH_BALL, POSE.ROLLING, 20].includes(poseOf(g) as 17);
  return (low ? [4] : [4, 14, 26]).some((up) => isSolid(g, bx, Math.floor((p.y - up) / 16)));
}
/** The room's effect (the decompilation's RoomEffect: 1 water, 2 and 4 lava, 3 and 5 acid) and its surface, in pixels. */
export const effectOf = (g: Game) => ({ kind: g.read8(G.gCurrentRoomEntry + 16), y: g.read16(G.gEffectYPosition) / 4 });
