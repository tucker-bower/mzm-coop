// Boss sweep helpers (issue #63): set-up, a per-frame invariant watcher, contact sheets of both
// views, room reading (doors, clipdata), and a small button-only fight bot. Set-up writes memory;
// everything after `setup()` returns is buttons only (no boss health, no positions).
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { linkedPair, warp, sprites, playing, writePng, ROOT, G, Key, type Game } from "../lib.ts";
import { setEvent, event } from "../fight.ts";
import { defaults, type Values } from "../../web/src/settings.ts";

export { G, Key, sprites, setEvent, event, warp, playing };
export const K = Key;
export const OUTDIR = join(ROOT, "harness", "playthrough", "out");

// ---- Equipment -------------------------------------------------------------------------
export const BEAM = { LONG: 1, ICE: 2, WAVE: 4, PLASMA: 8, CHARGE: 16, BOMBS: 128 };
export const MISC = { HIJUMP: 1, SPEED: 2, SPACE: 4, SCREW: 8, VARIA: 16, GRAVITY: 32, MORPH: 64, GRIP: 128 };
export interface Gear { energy: number; missiles: number; supers: number; pbs: number; beams: number; misc: number }
export function gear(g: Game, q: Gear): void {
  const E = G.gEquipment;
  g.write16(E + G.EQ_MAX_ENERGY, q.energy); g.write16(E + G.EQ_CUR_ENERGY, q.energy);
  g.write16(E + G.EQ_MAX_MISSILES, q.missiles); g.write16(E + G.EQ_CUR_MISSILES, q.missiles);
  g.write8(E + G.EQ_MAX_SUPERS, q.supers); g.write8(E + 10, q.supers);
  g.write8(E + G.EQ_MAX_PBS, q.pbs); g.write8(E + G.EQ_CUR_PBS, q.pbs);
  g.write8(E + G.EQ_BEAMS, q.beams); g.write8(E + G.EQ_BEAMS_ON, q.beams);
  g.write8(E + G.EQ_SUIT, q.misc); g.write8(E + G.EQ_SUIT_ON, q.misc);
}

// ---- Reading the game ------------------------------------------------------------------
export const room = (g: Game) => `${g.read8(G.gCurrentArea)}:${g.read8(G.gCurrentRoom)}`;
export const pos = (g: Game) => ({ x: g.read16(G.gSamusData + G.SD_X) / 4, y: g.read16(G.gSamusData + G.SD_Y) / 4 });
export const cam = (g: Game) => ({ x: g.read16(G.gBg1XPosition) / 4, y: g.read16(G.gBg1YPosition) / 4 });
export const energy = (g: Game) => g.read16(G.gEquipment + G.EQ_CUR_ENERGY);
export const missiles = (g: Game) => g.read16(G.gEquipment + G.EQ_CUR_MISSILES);
export const supers = (g: Game) => g.read8(G.gEquipment + 10);
export const spose = (g: Game) => g.read8(G.gSamusData + G.SD_POSE);
export const vy = (g: Game) => (g.read16(G.gSamusData + G.SD_Y_VELOCITY) << 16) >> 16;
export const dying = (g: Game) => spose(g) === G.SPOSE_DYING;
export const statusOf = (g: Game, slot: number) => g.read16(G.gSpriteData + slot * G.SPRITE_SIZE + G.SP_STATUS);
export const vulnerable = (g: Game, slot: number) => !(statusOf(g, slot) & G.SPRITE_STATUS_IGNORE_PROJECTILES);
export const bossOf = (g: Game, id: number, secondary = false) => sprites(g).find((s) => s.id === id && s.secondary === secondary);

export interface DoorRow { i: number; type: number; src: number; x0: number; x1: number; y0: number; y1: number; dest: number; xExit: number; yExit: number }
/** The area's doors, from the ROM (sAreaDoorsPointers, the game's stride). */
export function doors(g: Game, area: number): DoorRow[] {
  const base = g.read32(G.sAreaDoorsPointers + area * 4);
  const out: DoorRow[] = [];
  for (let i = 0; i < 256; i++) {
    const p = base + i * G.DOOR_STRIDE;
    const src = g.read8(p + 1);
    if (src === 0xff) break;
    out.push({ i, type: g.read8(p), src, x0: g.read8(p + 2), x1: g.read8(p + 3), y0: g.read8(p + 4), y1: g.read8(p + 5),
      dest: g.read8(p + 6), xExit: (g.read8(p + 7) << 24) >> 24, yExit: (g.read8(p + 8) << 24) >> 24 });
  }
  return out;
}
/** The door of room `from` that leads into room `to` (same area). */
export function doorInto(g: Game, area: number, from: number, to: number): DoorRow {
  const ds = doors(g, area);
  const d = ds.find((d) => d.src === from && ds[d.dest]?.src === to);
  if (!d) throw new Error(`no door ${area}:${from} -> ${to}`);
  return d;
}

export function terrain(g: Game) {
  const B = G.gBgPointersAndDimensions;
  const p = g.read32(B + 24), w = g.read16(B + 28), h = g.read16(B + 30);
  const T = G.gTilemapAndClipPointers;
  const coll = g.read32(T + 4), beh = g.read32(T + 8);
  const out = (x: number, y: number) => x < 0 || y < 0 || x >= w || y >= h;
  const val = (x: number, y: number) => (out(x, y) ? 1 : g.read16(p + 2 * (y * w + x)));
  const type = (x: number, y: number) => (out(x, y) ? 1 : g.read8(coll + val(x, y)));
  const behav = (x: number, y: number) => g.read16(beh + 2 * val(x, y));
  const solid = (x: number, y: number) => { const t = type(x, y); return t === 1 || t === 10 || t === 11 || (t >= 2 && t <= 7); };
  return { w, h, val, type, behav, solid };
}
export function ascii(g: Game): string {
  const t = terrain(g);
  const rows: string[] = [];
  for (let y = 0; y < t.h; y++) {
    let r = "";
    for (let x = 0; x < t.w; x++) {
      const ty = t.type(x, y);
      r += ty === 1 ? "#" : ty >= 2 && ty <= 7 ? "/" : ty === 11 ? "D" : ty === 12 ? "=" : ty === 10 ? "T" : t.behav(x, y) ? "~" : ".";
    }
    rows.push(y.toString().padStart(3) + " " + r);
  }
  return rows.join("\n");
}

// ---- The pair, and set-up ----------------------------------------------------------------
export type Pair = Awaited<ReturnType<typeof linkedPair>>;
export async function pair(rules: Partial<Values> = {}) {
  const p = await linkedPair({ ...defaults(), ...rules });
  p.run(10);
  return p;
}
// ---- Watching: invariants every frame -----------------------------------------------------
export interface WatchOpts { name: string; events?: number[] }
export class Watch {
  fails: string[] = [];
  notes: string[] = [];
  private seen = new Set<string>();
  private mism = new Map<string, number>();
  private still = [0, 0];
  private last: { x: number; y: number; r: string }[] = [];
  private frame = 0;
  private vhash = [0, 0];
  private vsame = [0, 0];
  p: Pair; o: WatchOpts;
  constructor(p: Pair, o: WatchOpts) { this.p = p; this.o = o; }
  fail(key: string, msg: string): void {
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.fails.push(`[f${this.frame}] ${msg}`);
    console.log(`  !! ${this.o.name} f${this.frame}: ${msg}`);
  }
  /** Some shared thing differs for over `n` frames. */
  agree(key: string, va: unknown, vb: unknown, n = 180): void {
    if (va === vb) { this.mism.delete(key); return; }
    const c = (this.mism.get(key) ?? 0) + 1;
    this.mism.set(key, c);
    if (c === n) this.fail(`agree:${key}`, `${key} differs for ${n} frames: A ${va} B ${vb}`);
  }
  /** Call each frame after p.step(), with whether each player had input. */
  check(input: [number, number] = [0, 0]): void {
    this.frame++;
    const games = [this.p.a.game, this.p.b.game];
    const hosts = [this.p.a, this.p.b];
    const ingame = games.map((g) => playing(g));
    const both = ingame[0] && ingame[1];
    games.forEach((g, i) => {
      const who = "AB"[i];
      const mode = g.read16(G.gMainGameMode);
      if (![G.GM_INGAME, G.GM_CUTSCENE, G.GM_MAP_SCREEN, G.GM_GAMEOVER].includes(mode))
        this.fail(`mode${i}${mode}`, `${who}: odd game mode ${mode}`);
      const E = G.gEquipment;
      const e = g.read16(E + G.EQ_CUR_ENERGY), me = g.read16(E + G.EQ_MAX_ENERGY);
      if (e > me) this.fail(`en${i}`, `${who}: energy ${e} over max ${me}`);
      const m = g.read16(E + G.EQ_CUR_MISSILES), mm = g.read16(E + G.EQ_MAX_MISSILES);
      if (m > mm) this.fail(`mi${i}`, `${who}: missiles ${m} over max ${mm}`);
      if (g.read8(E + 10) > g.read8(E + G.EQ_MAX_SUPERS)) this.fail(`su${i}`, `${who}: supers over max`);
      // Softlock: in play with input, but not moving or changing room for 20 s.
      const ps = pos(g), r = room(g), l = this.last[i];
      if (playing(g) && input[i] && l && l.x === ps.x && l.y === ps.y && l.r === r && !hosts[i].together.held) this.still[i]++;
      else this.still[i] = 0;
      if (this.still[i] === 1200) this.fail(`still${i}`, `${who}: no movement for 20 s with input at ${r} ${ps.x},${ps.y} pose ${spose(g)}`);
      this.last[i] = { x: ps.x, y: ps.y, r };
      // Frozen picture while playing (sample a few rows).
      if (playing(g) && this.frame % 4 === 0) {
        const v = g.video();
        let h = 0;
        for (let k = 0; k < v.length; k += 397) h = (h * 31 + v[k]) | 0;
        if (h === this.vhash[i]) this.vsame[i]++; else this.vsame[i] = 0;
        this.vhash[i] = h;
        if (this.vsame[i] === 150 && input[i]) this.fail(`frozen${i}`, `${who}: picture unchanged for 10 s in play`);
      }
    });
    const [A, B] = games;
    // Shared state (sharing is on by default): equipment, events.
    if (both) {
      const E = G.gEquipment;
      this.agree("max energy", A.read16(E + G.EQ_MAX_ENERGY), B.read16(E + G.EQ_MAX_ENERGY));
      this.agree("max missiles", A.read16(E + G.EQ_MAX_MISSILES), B.read16(E + G.EQ_MAX_MISSILES));
      this.agree("max supers", A.read8(E + G.EQ_MAX_SUPERS), B.read8(E + G.EQ_MAX_SUPERS));
      this.agree("beams", A.read8(E + G.EQ_BEAMS), B.read8(E + G.EQ_BEAMS));
      this.agree("suit misc", A.read8(E + G.EQ_SUIT), B.read8(E + G.EQ_SUIT));
      for (const ev of this.o.events ?? []) this.agree(`event ${ev}`, event(A, ev), event(B, ev), 600);
      // The partner drawn when in the same room and on screen; not when not.
      const sameRoom = room(A) === room(B);
      for (const [i, me, them] of [[0, A, B], [1, B, A]] as const) {
        const oam = hosts[i].mailbox.partnerOamCount;
        const c = cam(me), t = pos(them);
        const onScreen = sameRoom && t.x > c.x + 16 && t.x < c.x + 224 && t.y > c.y + 40 && t.y < c.y + 150;
        const hidden = dying(them) || hosts[1 - i].together.held || !playing(them);
        if (!sameRoom) this.agree(`${"AB"[i]} draws partner from another room`, oam > 0, false, 30);
        else if (onScreen && !hidden) this.agree(`${"AB"[i]} draws partner on screen`, oam > 0, true, 60);
      }
    }
  }
  report(): string {
    return this.fails.length ? this.fails.join("\n") : "no invariant failures";
  }
}

// ---- Looking: both views, side by side -----------------------------------------------------
export class Sheet {
  frames: Uint8Array[] = [];
  labels: string[] = [];
  /** Every `every`th frame, both views side by side (480x160). */
  grab(p: Pair, label = ""): void {
    const a = p.a.game.video(), b = p.b.game.video();
    const f = new Uint8Array(480 * 160 * 4);
    for (let y = 0; y < 160; y++) {
      f.set(a.subarray(y * 960, y * 960 + 960), y * 1920);
      f.set(b.subarray(y * 960, y * 960 + 960), y * 1920 + 960);
      // a divider
      f.set([255, 0, 255, 255], y * 1920 + 956);
    }
    this.frames.push(f);
    this.labels.push(label);
  }
  /** A contact sheet PNG: `cols` across, the frames in [from, to). */
  save(name: string, from = 0, to = this.frames.length, cols = 3): string {
    mkdirSync(OUTDIR, { recursive: true });
    const fr = this.frames.slice(from, to);
    const rows = Math.ceil(fr.length / cols);
    const W = 480 * cols, H = 160 * rows;
    const img = new Uint8Array(W * H * 4);
    fr.forEach((f, k) => {
      const ox = (k % cols) * 480, oy = Math.floor(k / cols) * 160;
      for (let y = 0; y < 160; y++) img.set(f.subarray(y * 1920, y * 1920 + 1920), ((oy + y) * W + ox) * 4);
    });
    const path = join(OUTDIR, `${name}.png`);
    writePng(path, img, W, H);
    writeFileSync(join(OUTDIR, `${name}.txt`), this.labels.slice(from, to).map((l, i) => `${i}: ${l}`).join("\n"));
    return path;
  }
}
/** A video of both views (every frame) through ffmpeg, if it's there. */
export class Clip {
  frames: Buffer[] = [];
  grab(p: Pair): void {
    const a = p.a.game.video(), b = p.b.game.video();
    const f = Buffer.alloc(480 * 160 * 3);
    let o = 0;
    for (let y = 0; y < 160; y++) {
      for (const v of [a, b]) for (let x = 0; x < 240; x++) { const s = (y * 240 + x) * 4; f[o++] = v[s]; f[o++] = v[s + 1]; f[o++] = v[s + 2]; }
    }
    this.frames.push(f);
    if (this.frames.length > 60 * 60 * 4) this.frames.shift();
  }
  save(name: string): string | null {
    const FF = join(process.env.HOME!, "trailer-tools", "ffmpeg");
    const out = join(OUTDIR, `${name}.mp4`);
    const r = spawnSync(FF, ["-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "480x160",
      "-framerate", "60", "-i", "pipe:0", "-c:v", "libx264", "-crf", "20", "-pix_fmt", "yuv420p", out],
      { input: Buffer.concat(this.frames), maxBuffer: 2 ** 32 });
    return r.status === 0 ? out : null;
  }
}

// ---- A fight bot (buttons only) -----------------------------------------------------------
export const AIR = new Set([8, 9, 11, 12, 13, 14, 15]);
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 2 ** 32);
}
export interface Target { x: number; y: number }
export interface BotOpts {
  /** Where to shoot (pixels), or null when there's nothing to shoot. */
  target: (g: Game) => Target | null;
  /** Fire with: "beam" (tap B), "charge", "missile" (R+B), "super" (Select then R+B). */
  weapon?: (g: Game) => "beam" | "charge" | "missile" | "super";
  /** Keep x in [minX, maxX] (pixels). */
  minX?: number; maxX?: number;
  /** Close in to this far (px) from the target horizontally (default 140). */
  range?: number;
  /** Stay this far (px) from the target horizontally, if set. */
  keepAway?: number;
  /** Jump now and then (chance per decision). */
  jumpP?: number;
  /** Extra keys this frame (e.g. a dodge), decided by the caller. */
  extra?: (g: Game, t: number) => number;
  /** Aim only straight (no diagonals). */
  straight?: boolean;
}
/** A player: faces and aims at the target, fires the chosen weapon at a human cadence, moves
 *  within a band, jumps now and then. Reads the game, never writes. */
export class Bot {
  g: Game; o: BotOpts; r: () => number;
  t = 0; gap = 0; charge = 0; jumpHold = 0; walk = 0; walkDir = 0; superOn = false; sel = 0; stuck = 0; lastX = 0; mash = 0; blocked = 0;
  shots = 0;
  constructor(g: Game, seed: number, o: BotOpts) { this.g = g; this.o = o; this.r = rng(seed); }
  ri(a: number, b: number) { return a + Math.floor(this.r() * (b - a + 1)); }
  keys(): number {
    const g = this.g, me = pos(g), T = this.o.target(g), p = spose(g), air = AIR.has(p);
    this.t++;
    let k = 0;
    if (dying(g) || !playing(g)) return 0;
    // Missile type: Select toggles normal/super (with R held it's armed).
    const w = T ? (this.o.weapon?.(g) ?? "beam") : "beam";
    const wantSuper = w === "super";
    if (this.sel > 0) { this.sel--; return this.sel === 2 ? K.Select : 0; }
    if ((w === "missile" || w === "super") && wantSuper !== this.superOn && (wantSuper ? supers(g) > 0 : true)) { this.superOn = wantSuper; this.sel = 4; return 0; }
    // Stuck in place in the air (grabbed): mash.
    if (Math.abs(me.x - this.lastX) < 0.1 && air && vy(g) === 0) this.stuck++; else this.stuck = 0;
    // Walking into a step: hop it.
    if (Math.abs(me.x - this.lastX) < 0.1 && !air && this.walk > 0) this.blocked++; else if (!air) this.blocked = 0;
    if (this.blocked > 8 && !air) { this.jumpHold = 14; this.walk = 24; this.blocked = 0; }
    this.lastX = me.x;
    if (this.stuck > 20) { this.mash++; return [K.A, K.B, K.Left, K.Right, K.Up][this.mash % 5] | (this.mash % 2 ? K.A : 0); }
    if (!T) {
      // Nothing to shoot: drift to the middle of the band.
      const mid = ((this.o.minX ?? me.x) + (this.o.maxX ?? me.x)) / 2;
      if (Math.abs(mid - me.x) > 12) k |= mid < me.x ? K.Left : K.Right;
      return k;
    }
    const dx = T.x - me.x, dy = T.y - (me.y - 26);
    const face = dx < 0 ? K.Left : K.Right;
    // Movement: a band, keep-away, short walks.
    if (this.walk > 0) { this.walk--; k |= this.walkDir; }
    else if (this.r() < 0.02) { this.walk = this.ri(6, 24); this.walkDir = this.r() < 0.5 ? K.Left : K.Right; }
    if (Math.abs(dx) > (this.o.range ?? 140)) { this.walk = 2; this.walkDir = dx < 0 ? K.Left : K.Right; }
    if (this.o.keepAway !== undefined && Math.abs(dx) < this.o.keepAway) { this.walk = 4; this.walkDir = dx < 0 ? K.Right : K.Left; }
    if (this.o.minX !== undefined && me.x < this.o.minX) { this.walk = 4; this.walkDir = K.Right; }
    if (this.o.maxX !== undefined && me.x > this.o.maxX) { this.walk = 4; this.walkDir = K.Left; }
    if (this.walk === 0 || this.t % 5 === 0) k = (k & ~(K.Left | K.Right)) | face;
    // Jump now and then (and when the target is above).
    if (this.jumpHold > 0) { this.jumpHold--; k |= K.A; }
    else if (!air && this.r() < (this.o.jumpP ?? 0.02) + (dy < -60 ? 0.05 : 0)) this.jumpHold = this.ri(8, 24);
    // Aim.
    if (!this.o.straight) {
      if (Math.abs(dx) < 24 && dy < -24) k |= K.Up;
      else if (dy < -Math.abs(dx) * 0.4) k |= K.L;
      else if (dy > Math.abs(dx) * 0.5 && air) k |= K.L | K.Down;
    }
    // Fire.
    if (w === "charge") {
      if (this.charge < 70) { this.charge++; k |= K.B; }
      else { this.charge = 0; this.shots++; } // release
    } else {
      this.charge = 0;
      if (w === "missile" || w === "super") k |= K.R;
      if (this.gap > 0) this.gap--;
      else if (this.t % 2 === 0) { k |= K.B; this.gap = this.ri(6, 16); this.shots++; }
    }
    k |= this.o.extra?.(g, this.t) ?? 0;
    return k;
  }
}

/** Walk (and jump over a lip now and then) toward a door at px `x`, until the room changes. */
export function walkTo(g: Game, x: number, t: number): number {
  const me = pos(g);
  let k = x < me.x ? K.Left : K.Right;
  if (t % 50 > 40) k |= K.A;
  return k;
}

/** Counts lag: frames in play where the game's own frame counter didn't move. */
export class Lag {
  games: Game[]; last: number[]; n: number[]; of: number[]; bins: number[][];
  constructor(games: Game[]) { this.games = games; this.last = games.map((g) => g.read16(G.gFrameCounter16Bit)); this.n = games.map(() => 0); this.of = games.map(() => 0); this.bins = games.map(() => []); }
  tick(): void {
    this.games.forEach((g, i) => {
      const f = g.read16(G.gFrameCounter16Bit);
      if (playing(g)) {
        const b = Math.floor(this.of[i]++ / 300);
        this.bins[i][b] ??= 0;
        if (f === this.last[i]) { this.n[i]++; this.bins[i][b]++; }
      }
      this.last[i] = f;
    });
  }
  report(): string { return "lag frames in the fight: " + this.games.map((_, i) => `${"AB"[i]} ${this.n[i]}/${this.of[i]} (per 300: ${this.bins[i].join(",")})`).join("; "); }
}

// ---- One boss, start to end ------------------------------------------------------------------
export interface Ctx { p: Pair; w: Watch; log: (s: string) => void; frame: number }
export interface BossSpec {
  name: string;
  area: number;
  /** The room before the boss's, and the boss's. */
  ante: number;
  room: number;
  kit: Gear;
  /** Story events set in both files at set-up. */
  events?: number[];
  rules?: Partial<Values>;
  /** Where in the antechamber both start: its door index (default: the door from the boss room's side). */
  startDoor?: number;
  /** Extra set-up (both games) after the warp, before play. */
  prep?: (p: Pair) => void;
  /** Who dies in this fight (their energy set low at set-up), and to what. */
  dier?: "a" | "b";
  dierEnergy?: number;
  /** A's keys to get from the start into the boss room (default: walk at the door, shooting). */
  enter?: (g: Game, t: number) => number;
  /** The fight: each player's keys this frame. */
  fight: (c: Ctx) => [number, number];
  /** The boss is beaten (in this game). */
  beaten: (g: Game) => boolean;
  /** The boss (or its body) is in this game's room. */
  present: (g: Game) => boolean;
  /** After the kill: frames to wait (cutscenes, item) before leaving, with keys. */
  after?: (c: Ctx) => [number, number] | null;
  /** The door to leave by (index in the boss room; default: the one we came in by). */
  exitDoor?: number;
  /** The room that stands for the boss's once it's beaten (Kraid's: 37), if another. */
  afterRoom?: number;
  /** A mini-boss (not in the module's boss list): no pull, both walk in; a death revives at once. */
  mini?: boolean;
  /** Events to watch for agreement. */
  watchEvents?: number[];
  maxFight?: number;
  /** The fight ended some other way (e.g. Deorem leaves): why, or null. */
  ended?: (c: Ctx) => string | null;
  /** Give up the fight when no enemy's health has changed in either game for this long (default 90 s). */
  stall?: number;
  /** Navigation keys to a door, if the default (walk + jump) won't do. */
  nav?: (g: Game, d: DoorRow, t: number) => number;
}
export interface BossResult {
  name: string; won: boolean; byShots: boolean; pulled: string; revive: string; stays: string; left: string;
  assists: string[]; fails: string[]; notes: string[]; frames: number;
}

const doorPx = (d: DoorRow) => ({ x: ((d.x0 + d.x1) / 2) * 16 + 8, y: (d.y1 + 1) * 16, left: d.x0 < 8 });

/** Keys to walk out by a door: toward it, shooting it open now and then, hopping when blocked. */
export function toDoor(g: Game, d: DoorRow, t: number, missile = false): number {
  const me = pos(g), D = doorPx(d);
  const dir = D.left ? K.Left : K.Right;
  const morphed = spose(g) === G.SPOSE_MORPH_BALL || spose(g) === 16 || spose(g) === 18;
  // A short door (two blocks): roll through it.
  if (d.y1 - d.y0 <= 1 && Math.abs(D.x - me.x) < 100 && Math.abs(D.y - me.y) < 24) {
    if (!morphed) return t % 8 < 2 ? K.Down : 0;
    return (t % 90 < 50 ? dir : 0) | (t % 45 === 0 ? K.B : 0);
  }
  let k = dir;
  if (t % 24 < 2) k |= K.B;
  if (missile && t % 48 < 4) k |= K.R;
  const vx = (g.read16(G.gSamusData + G.SD_X_VELOCITY) << 16) >> 16;
  if (vx === 0 && t % 40 > 20) k |= K.A; // blocked: hop
  if (me.y > D.y + 24 && t % 60 > 30) k |= K.A; // below the door: jump up to it
  return k;
}

export async function runBoss(s: BossSpec, seed = 1): Promise<BossResult> {
  const res: BossResult = { name: s.name, won: false, byShots: true, pulled: "-", revive: "-", stays: "-", left: "-", assists: [], fails: [], notes: [], frames: 0 };
  const log = (m: string) => { res.notes.push(m); console.log(`  ${s.name}: ${m}`); };
  const p = await pair(s.rules);
  const A = p.a.game, B = p.b.game;
  const w = new Watch(p, { name: s.name, events: s.watchEvents });
  const c: Ctx = { p, w, log, frame: 0 };
  const sheet = new Sheet();
  const clip = new Clip();
  let input: [number, number] = [0, 0];
  const step = (ka = 0, kb = 0) => {
    p.step(ka, kb);
    c.frame++;
    input = [ka, kb];
    w.check(input);
    clip.grab(p);
    if (c.frame % 20 === 0) sheet.grab(p, `f${c.frame} A ${room(A)} ${pos(A).x.toFixed(0)},${pos(A).y.toFixed(0)} e${energy(A)} | B ${room(B)} ${pos(B).x.toFixed(0)},${pos(B).y.toFixed(0)} e${energy(B)}`);
  };
  // ---- Set-up (memory) ----
  for (const g of [A, B]) {
    gear(g, s.kit);
    for (const e of s.events ?? []) setEvent(g, e);
  }
  const into = doorInto(A, s.area, s.ante, s.room);
  const start = s.startDoor ?? into.i;
  for (const g of [A, B]) warp(g, s.area, s.ante, start, () => step());
  for (let i = 0; i < 40; i++) step();
  s.prep?.(p);
  if (s.dier) { const g = p[s.dier].game; g.write16(G.gEquipment + G.EQ_CUR_ENERGY, s.dierEnergy ?? 20); }
  log(`set-up: both in ${s.area}:${s.ante} by door ${start}; A ${pos(A).x},${pos(A).y} B ${pos(B).x},${pos(B).y}`);
  // ---- Buttons only from here ----
  // Enter: A walks in; B waits, and should be pulled in.
  const bossRoom = `${s.area}:${s.room}`;
  let aIn = -1, bIn = -1;
  for (let t = 0; t < 60 * 60 && bIn < 0; t++) {
    const ka = aIn < 0 ? (s.enter ? s.enter(A, t) : toDoor(A, into, t, true)) : 0;
    const kb = s.mini && bIn < 0 && t > 20 ? (s.enter ? s.enter(B, t) : toDoor(B, into, t, true)) : 0;
    step(ka, kb);
    if (aIn < 0 && room(A) === bossRoom) { aIn = t; log(`A walked into ${bossRoom} at t${t}`); }
    if (aIn >= 0 && room(B) === bossRoom && playing(B)) { bIn = t; }
    if (aIn >= 0 && t - aIn > 30 * 60) break;
  }
  res.pulled = aIn < 0 ? "A never got in" : bIn < 0 ? "NO: B not pulled" : s.mini ? `n/a (mini-boss: both walked in)` : `yes (${bIn - aIn} f)`;
  if (aIn < 0) { w.fail("enter", "A could not walk into the boss room"); }
  if (aIn >= 0 && bIn < 0) w.fail("pull", "B was not brought into the boss room");
  log(`pull: ${res.pulled}`);
  // Scenes on the way: wait for both to play.
  for (let i = 0; i < 2400 && !(playing(A) && playing(B) && !p.a.together.held && !p.b.together.held); i++) step();
  sheet.save(`boss_${slug(s.name)}_enter`, Math.max(0, sheet.frames.length - 24));
  const enterAt = sheet.frames.length;
  // ---- Fight ----
  let dieAt = -1, revivedAt = -1, holdOk = true, wonAt = -1;
  const dierHost = s.dier ? p[s.dier] : null;
  const rev0 = dierHost?.revive.stats.revived ?? 0;
  const max = s.maxFight ?? 60 * 60 * 6;
  let hpSum = -1, hpAt = 0;
  const lag = new Lag([A, B]);
  for (let t = 0; t < max; t++) {
    const [ka, kb] = s.fight(c);
    step(ka, kb);
    lag.tick();
    if (dierHost && dieAt < 0 && dying(dierHost.game)) { dieAt = t; log(`${s.dier!.toUpperCase()} died at t${t}`); }
    if (dierHost && dieAt >= 0 && revivedAt < 0 && s.mini && dierHost.revive.stats.revived > rev0) { revivedAt = t; log(`${s.dier!.toUpperCase()} revived ${t - dieAt} f after dying, mid-fight (mini-boss) in ${room(dierHost.game)} at ${pos(dierHost.game).x},${pos(dierHost.game).y}`); }
    if (dierHost && dieAt >= 0 && !s.mini && wonAt < 0 && !s.beaten(dierHost === p.a ? B : A) && s.present(dierHost === p.a ? B : A) && dierHost.revive.stats.revived > rev0) { holdOk = false; w.fail("revive-early", `${s.dier} revived while the boss lived`); }
    const other = s.dier === "a" ? B : A;
    if (dying(other) && !(s.dier && dieAt >= 0 && other === p[s.dier].game)) { if (!(dierHost && other === dierHost.game)) { log(`the survivor died too at t${t}: game over`); res.left = "both died"; w.fail("both-down", `both down at t${t}`); break; } }
    if (t % 30 === 0) {
      const sum = sprites(A).concat(sprites(B)).reduce((n, x) => n + x.health * (x.id + 1), 0);
      if (sum !== hpSum) { hpSum = sum; hpAt = t; }
      else if (t - hpAt > (s.stall ?? 5400)) { log(`stalled: no health changed for ${t - hpAt} f; A ${pos(A).x},${pos(A).y} B ${pos(B).x},${pos(B).y}`); break; }
    }
    if (t % 900 === 0) log(`t${t}: A ${pos(A).x.toFixed(0)},${pos(A).y.toFixed(0)} B ${pos(B).x.toFixed(0)},${pos(B).y.toFixed(0)} boss hp ${sprites(A).filter((x) => !x.secondary && x.health > 1).map((x) => x.id.toString(16) + ":" + x.health).join(" ")} A e${energy(A)} m${missiles(A)} B e${energy(B)} m${missiles(B)}`);
    const end = s.ended?.(c);
    if (end) { log(`t${t}: ${end}`); break; }
    if (s.beaten(A) && s.beaten(B)) { wonAt = t; log(`beaten in both at t${t} (${(t / 60).toFixed(1)} s)`); break; }
    if (wonAt < 0 && s.beaten(A) !== s.beaten(B) && t % 60 === 0) log(`beaten A ${s.beaten(A)} B ${s.beaten(B)}; boss here A ${p.a.self().boss} B ${p.b.self().boss}; modes ${A.read16(G.gMainGameMode)}/${B.read16(G.gMainGameMode)}; B revive decision ${p.b.revive.stats.decision}`);
  }
  sheet.save(`boss_${slug(s.name)}_fight`, enterAt, Math.min(sheet.frames.length, enterAt + 60));
  if (sheet.frames.length - enterAt > 60) sheet.save(`boss_${slug(s.name)}_fight2`, sheet.frames.length - 48);
  log(lag.report());
  res.won = wonAt >= 0;
  if (!res.won) w.fail("won", `not beaten: A ${s.beaten(A)} B ${s.beaten(B)}`);
  if (!res.won && (res.left === "both died" || dying(A) || dying(B))) {
    // Nothing left to check: stop here.
    clip.save(`boss_${slug(s.name)}_tail`);
    res.fails = w.fails; res.frames = c.frame;
    p.done();
    return res;
  }
  // After: cutscenes, the revive.
  const killFrame = sheet.frames.length;
  for (let t = 0; t < 60 * 30; t++) {
    const k = s.after?.(c) ?? null;
    if (!k && t > 120 && (!dierHost || dieAt < 0 || revivedAt >= 0) && playing(A) && playing(B)) break;
    step(...(k ?? [0, 0]));
    if (dierHost && dieAt >= 0 && revivedAt < 0 && dierHost.revive.stats.revived > rev0 && playing(dierHost.game)) {
      revivedAt = t;
      const me = pos(dierHost.game), them = pos((dierHost === p.a ? p.b : p.a).game);
      log(`${s.dier!.toUpperCase()} revived ${t} f after the kill in ${room(dierHost.game)} at ${me.x},${me.y} (partner ${them.x},${them.y})`);
    }
  }
  if (s.dier) {
    if (dieAt < 0) res.revive = "no death happened";
    else if (revivedAt < 0) { res.revive = "NO: never revived"; w.fail("revive", `${s.dier} never got up after the kill`); }
    else res.revive = s.mini ? "yes: up beside partner mid-fight (mini-boss)" : holdOk ? "yes: down until the kill, then up" : "NO: up during the fight";
  }
  sheet.save(`boss_${slug(s.name)}_after`, killFrame);
  // ---- Leave by the door ----
  const ds = doors(A, s.area);
  const exit = s.exitDoor !== undefined ? ds[s.exitDoor] : ds[into.dest];
  const nextRoom = `${s.area}:${ds[exit.dest].src}`;
  const out = [-1, -1];
  const leaveAt = sheet.frames.length;
  const nav = s.nav ?? toDoor;
  for (let t = 0; t < 60 * 60 && (out[0] < 0 || out[1] < 0); t++) {
    // A leads; B follows a little later.
    const ka = out[0] < 0 && playing(A) ? nav(A, exit, t) : 0;
    const kb = out[1] < 0 && playing(B) && t > 30 ? nav(B, exit, t) : 0;
    step(ka, kb);
    [A, B].forEach((g, i) => { if (out[i] < 0 && room(g) === nextRoom && playing(g)) out[i] = t; });
    if (t === 60 * 25) {
      for (const [i, g] of [[0, A], [1, B]] as const) if (out[i] < 0) {
        const D = doorPx(exit);
        res.assists.push(`${s.name}: ${"AB"[i]} moved to door ${exit.i} (stuck at ${pos(g).x},${pos(g).y})`);
        g.write16(G.gSamusData + G.SD_X, Math.round((D.left ? D.x + 24 : D.x - 24) * 4));
        g.write16(G.gSamusData + G.SD_Y, Math.round(D.y * 4));
      }
    }
  }
  res.left = out[0] >= 0 && out[1] >= 0 ? `yes, by door ${exit.i} to ${nextRoom}` : `NO: A ${room(A)} B ${room(B)}`;
  if (out[0] < 0 || out[1] < 0) w.fail("leave", `couldn't both leave by door ${exit.i}`);
  log(`left: ${res.left}`);
  // ---- Re-enter: the boss stays beaten ----
  for (let i = 0; i < 30; i++) step();
  const back = ds.find((d) => d.src === ds[exit.dest].src && ds[d.dest]?.src === s.room) ?? ds[exit.dest];
  const inAgain = [-1, -1];
  const againRoom = `${s.area}:${s.afterRoom ?? s.room}`;
  for (let t = 0; t < 60 * 30 && (inAgain[0] < 0 || inAgain[1] < 0); t++) {
    const ka = inAgain[0] < 0 && playing(A) ? toDoor(A, back, t) : 0;
    const kb = inAgain[1] < 0 && playing(B) && t > 20 ? toDoor(B, back, t) : 0;
    step(ka, kb);
    [A, B].forEach((g, i) => { if (inAgain[i] < 0 && room(g) === againRoom && playing(g)) inAgain[i] = t; });
  }
  if (inAgain.includes(-1)) {
    // The game may send this door elsewhere now (sEventBasedConnections, e.g. Kraid's): check by
    // the module's warp instead (a check, not play).
    log(`re-entry by the door led to A ${room(A)} B ${room(B)}: re-entering by warp to check`);
    res.assists.push(`${s.name}: re-entry by warp (door goes elsewhere: A ${room(A)} B ${room(B)})`);
    for (const g of [A, B]) if (room(g) !== againRoom) warp(g, s.area, s.afterRoom ?? s.room, 0xff, () => step());
    for (const [i, g] of [[0, A], [1, B]] as const) if (room(g) === againRoom) inAgain[i] = 0;
  }
  for (let i = 0; i < 120; i++) step();
  const gone = [A, B].map((g) => room(g) === againRoom && !s.present(g) && s.beaten(g));
  res.stays = inAgain.includes(-1) ? `couldn't re-enter (A ${room(A)} B ${room(B)})` : gone[0] && gone[1] ? "yes, in both" : `NO: A ${gone[0]} B ${gone[1]}`;
  if (!inAgain.includes(-1) && !(gone[0] && gone[1])) w.fail("stays", `boss back on re-entry: present A ${s.present(A)} B ${s.present(B)}, beaten A ${s.beaten(A)} B ${s.beaten(B)}`);
  log(`stays beaten: ${res.stays}`);
  if (s.watchEvents?.length) log(`events at the end: ${s.watchEvents.map((e) => `${e}: A ${event(A, e)} B ${event(B, e)}`).join("; ")}`);
  for (const e of s.watchEvents ?? []) if (event(A, e) !== event(B, e)) w.fail(`endevent${e}`, `at the end event ${e} is A ${event(A, e)} B ${event(B, e)}`);
  sheet.save(`boss_${slug(s.name)}_leave`, leaveAt);
  clip.save(`boss_${slug(s.name)}_tail`);
  res.fails = w.fails;
  res.frames = c.frame;
  p.done();
  return res;
}
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_");

export function table(rs: BossResult[]): string {
  const rows = rs.map((r) => `| ${r.name} | ${r.won ? "yes" : "NO"} | ${r.pulled} | ${r.revive} | ${r.stays} | ${r.left} | ${r.assists.length} | ${r.fails.length ? r.fails.join("; ") : "-"} |`);
  return ["| boss | won by shots | pulled | revive | stays dead | left | assists | invariant failures |", "|---|---|---|---|---|---|---|---|", ...rows].join("\n");
}

/** Story events (constants/event.h order). */
export const EV = {
  LONG: 8, BOMBS: 9, ICE: 10, SPEED: 11, HIJUMP: 12, VARIA_GRABBED: 13, WAVE: 14, SCREW_GRABBED: 15, POWER_GRIP: 16,
  HIJUMP_OBT: 18, VARIA_OBT: 19, CHARGE: 20, SCREW_OBT: 21, SPACE_OBT: 22, GRAVITY: 23, PLASMA: 24,
  DEOREM_FIRST: 25, DEOREM_SECOND: 26, DEOREM_KILLED: 27, ACID_WORM: 28, KRAID_GADORA: 29, KRAID: 30,
  KRAID_ELEVATOR_STATUE: 31, CATERPILLAR: 32, IMAGO_TUNNEL: 33, COCOON: 34, IMAGO: 35, RIDLEY_GADORA: 36, RIDLEY: 37,
  RIDLEY_ELEVATOR_STATUE: 38, MOTHER_BRAIN: 39, VIEWED_STATUE_ROOM: 42, ZIPLINES: 46, KRAID_STATUE_OPENED: 53,
  RIDLEY_STATUE_OPENED: 54, ZEBETITE1: 61, ZEBETITE2: 62, ZEBETITE3: 63, ZEBETITE4: 64, ESCAPED_ZEBES: 65,
  FULLY_POWERED: 67, MECHA_RIDLEY: 74, ESCAPED_CHOZODIA: 75,
};
/** A vanilla-ish route's kit at each boss. */
export const KITS: Record<string, Gear> = {
  deorem1: { energy: 199, missiles: 10, supers: 0, pbs: 0, beams: BEAM.LONG | BEAM.BOMBS, misc: MISC.MORPH },
  acid: { energy: 299, missiles: 20, supers: 0, pbs: 0, beams: BEAM.LONG | BEAM.BOMBS | BEAM.CHARGE, misc: MISC.MORPH | MISC.HIJUMP },
  kraid: { energy: 399, missiles: 50, supers: 0, pbs: 0, beams: BEAM.LONG | BEAM.BOMBS | BEAM.CHARGE, misc: MISC.MORPH | MISC.HIJUMP | MISC.GRIP },
  deorem2: { energy: 399, missiles: 30, supers: 0, pbs: 0, beams: BEAM.LONG | BEAM.BOMBS | BEAM.CHARGE, misc: MISC.MORPH | MISC.HIJUMP | MISC.GRIP },
  cocoon: { energy: 499, missiles: 35, supers: 0, pbs: 0, beams: BEAM.LONG | BEAM.BOMBS | BEAM.CHARGE | BEAM.ICE, misc: MISC.MORPH | MISC.HIJUMP | MISC.GRIP | MISC.SPEED | MISC.VARIA },
  imago: { energy: 599, missiles: 40, supers: 0, pbs: 0, beams: BEAM.LONG | BEAM.BOMBS | BEAM.CHARGE | BEAM.ICE | BEAM.WAVE, misc: MISC.MORPH | MISC.HIJUMP | MISC.GRIP | MISC.SPEED | MISC.VARIA },
  ridley: { energy: 699, missiles: 45, supers: 10, pbs: 0, beams: BEAM.LONG | BEAM.BOMBS | BEAM.CHARGE | BEAM.ICE | BEAM.WAVE, misc: MISC.MORPH | MISC.HIJUMP | MISC.GRIP | MISC.SPEED | MISC.VARIA | MISC.SCREW },
  tourian: { energy: 899, missiles: 60, supers: 15, pbs: 4, beams: BEAM.LONG | BEAM.BOMBS | BEAM.CHARGE | BEAM.ICE | BEAM.WAVE, misc: MISC.MORPH | MISC.HIJUMP | MISC.GRIP | MISC.SPEED | MISC.VARIA | MISC.SCREW },
  mecha: { energy: 1299, missiles: 90, supers: 25, pbs: 10, beams: 0x1f | BEAM.BOMBS, misc: 0xff },
};
