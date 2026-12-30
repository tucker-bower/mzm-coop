// Shared helpers for the headless harness: load the core in Node, make games from
// the ROM in roms/, step them with scripted input, and write screenshots. Game state is
// set up by playing (and by the module's warp), kept as in-memory checkpoints.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCore, Core, Game, Key, SCREEN_W, SCREEN_H, Region } from "../web/src/core.ts";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const OUT = join(ROOT, ".env", "out");

import { applyPatch, type CoopPatch } from "../web/src/patch.ts";
import * as G from "../web/src/generated/game.ts";
import { Mailbox } from "../web/src/link/mailbox.ts";
import { CoopHost } from "../web/src/link/host.ts";
import { localPair, pump } from "../web/src/link/protocol.ts";
import { simPair, type NetProfile, type ProfileName } from "../web/src/link/netsim.ts";
import { defaults } from "../web/src/settings.ts";
import { Skip } from "./test.ts";

let corePromise: Promise<Core> | undefined;

/** One core module per process; games share it, as on the couch. */
export function core(): Promise<Core> {
  if (!corePromise) {
    corePromise = (async () => {
      const mod = await import(join(ROOT, "web/public/core/mzcore.js"));
      return loadCore(mod.default);
    })();
  }
  return corePromise;
}

/** The player's ROM, as `roms/mzm_us.gba` (git-ignored). */
export function retailRom(): Uint8Array {
  const p = join(ROOT, "roms", "mzm_us.gba");
  if (!existsSync(p)) throw new Error("No ROM: put your Metroid Zero Mission (USA) at roms/mzm_us.gba");
  return new Uint8Array(readFileSync(p));
}

/** The co-op patch as the page loads it (module/build.sh writes it). */
export function coopPatch(): CoopPatch {
  const p = join(ROOT, "web", "public", "coop.patch.json");
  if (!existsSync(p)) throw new Error("No co-op patch: run module/build.sh");
  return JSON.parse(readFileSync(p, "utf8")) as CoopPatch;
}

/** The co-op ROM, made the way the page makes it: retail plus the patch. */
export function coopRom(): Uint8Array {
  return applyPatch(retailRom(), coopPatch());
}

export { G };

/** Whether this machine has the ROM: game tests skip without it. */
export const haveRom = existsSync(join(ROOT, "roms", "mzm_us.gba"));
export function needRom(): void {
  if (!haveRom) throw new Skip("no roms/mzm_us.gba");
}

export const playing = (g: Game) => g.read16(G.gMainGameMode) === G.GM_INGAME && g.read16(G.gSubGameMode1) === G.SUB_GAME_MODE_PLAYING;

/** The picture's mean brightness, 0 (black) to 255 (white). */
export function brightness(g: Game): number {
  const v = g.video();
  let sum = 0;
  for (let i = 0; i < v.length; i += 4) sum += v[i] + v[i + 1] + v[i + 2];
  return sum / (v.length / 4) / 3;
}

/** Steps (at most `max` frames) until a room has loaded and play is back: the brightest frame
 * while the in-game loop loads it (gSubGameMode1 0, the frames InitAndLoadGenerics takes),
 * and how many there were. */
export function loadBrightness(g: Game, step: () => void, max = 900): { top: number; frames: number } {
  let top = 0, frames = 0;
  for (let i = 0; i < max && !(frames > 0 && playing(g)); i++) {
    step();
    if (g.read16(G.gMainGameMode) !== G.GM_INGAME || g.read16(G.gSubGameMode1) !== 0) continue;
    top = Math.max(top, brightness(g));
    frames++;
  }
  return { top: Math.round(top), frames };
}

/** From power-on to file select, pressing Start now and then. */
export function toFileSelect(g: Game): void {
  for (let i = 0; i < 1200 && g.read16(G.gMainGameMode) !== G.GM_FILE_SELECT; i++) g.runFrame(i % 20 < 2 ? Key.Start : 0);
}

/**
 * From power-on into the game on a new file: Start and A through the menus and the
 * intro, until five steady seconds of play. Made fresh in each process (and kept in
 * memory by checkpoint()), never as a file, so it can't go stale when the module changes (D19).
 */
export function toInGame(g: Game): void {
  let steady = 0;
  for (let f = 0; f < 8000 && steady < 300; f++) {
    const p = playing(g);
    steady = p ? steady + 1 : 0;
    const k = Math.floor(f / 20) % 2 ? Key.A : Key.Start;
    g.runFrame(p ? 0 : f % 20 < 3 ? k : 0);
  }
  if (steady < 300) throw new Error("couldn't get in game");
}

const checkpoints = new Map<string, Uint8Array>();
/** A checkpoint's cartridge save: the core's savestates don't carry it. */
const checkpointSaves = new WeakMap<Uint8Array, Uint8Array>();

/** Loads a checkpoint into a game, with its cartridge save. */
export function loadCheckpoint(g: Game, state: Uint8Array): void {
  g.loadState(state);
  const save = checkpointSaves.get(state);
  if (save) g.restoreSaveData(save);
}

/** A savestate made once per process by `make` on a fresh game, then reused. */
export async function checkpoint(name: string, make: (g: Game) => void): Promise<Uint8Array> {
  let s = checkpoints.get(name);
  if (!s) {
    const g = (await core()).newGame(coopRom());
    make(g);
    s = g.saveState();
    checkpointSaves.set(s, g.saveData());
    g.destroy();
    checkpoints.set(name, s);
  }
  return s;
}

/**
 * In game, in the first room, past the moment Samus faces the screen and ignores the pad
 * (about 200 frames), and turned to the side by a tap of Left: ready to take input.
 */
export function ready(): Promise<Uint8Array> {
  return checkpoint("ready", (g) => {
    toInGame(g);
    hold(g, 0, 240);
    hold(g, Key.Left, 4);
    hold(g, 0, 20);
  });
}

/** A game started from a checkpoint (by default `ready`). */
export async function gameAt(state?: Uint8Array): Promise<Game> {
  const g = (await core()).newGame(coopRom());
  loadCheckpoint(g, state ?? (await ready()));
  return g;
}

/** Runs until play, then a few frames more. Throws after `max` frames. */
export function untilPlaying(step: () => void, isPlaying: () => boolean, max = 600): void {
  let n = 0;
  for (let f = 0; f < max; f++) {
    step();
    n = isPlaying() ? n + 1 : 0;
    if (n >= 10) return;
  }
  throw new Error("never got back to play");
}

/** The module's warp: into `room` of `area` by its first door (or `door`). Returns when in play there. */
export function warp(g: Game, area: number, room: number, door = 0xff, step: () => void = () => g.runFrame(0)): void {
  const mb = Mailbox.of(g);
  mb.command(G.COOP_CMD_WARP, area, room, door);
  for (let i = 0; i < 5 && mb.pending; i++) step();
  untilPlaying(step, () => playing(g) && g.read8(G.gCurrentArea) === area, 900);
}

/** Two linked hosts from one checkpoint, as on the couch. `a` is the senior. */
/** Two games linked, from `state`; `delay` frames more each way stands in for a slow connection. */
export async function linkedPair(rules = defaults(), state?: Uint8Array, delay = 0, rom: Uint8Array = coopRom()) {
  const c = await core();
  const st = state ?? (await ready());
  const [la, lb] = localPair(delay);
  const a = new CoopHost(c.newGame(rom), { ...rules }, true);
  const b = new CoopHost(c.newGame(rom), { ...rules }, false);
  loadCheckpoint(a.game, st);
  loadCheckpoint(b.game, st);
  a.partner = { name: "B", suit: 1 };
  b.partner = { name: "A", suit: 0 };
  a.suit = 0;
  b.suit = 1;
  a.attach(la);
  b.attach(lb);
  /** One frame of both, with keys, and the link delivered. */
  const step = (ka = 0, kb = 0) => {
    a.step(ka);
    b.step(kb);
    pump(la);
    pump(lb);
  };
  const run = (n: number, ka = 0, kb = 0) => {
    for (let i = 0; i < n; i++) step(ka, kb);
  };
  const done = () => {
    a.game.destroy();
    b.game.destroy();
  };
  return { a, b, la, lb, step, run, done };
}

/** Two games linked through a seeded simulated network (delay, jitter, loss, spikes; #13). */
export async function simLinkedPair(profile: ProfileName | NetProfile, seed = 1, rules = defaults(),
  state?: Uint8Array, rom: Uint8Array = coopRom()) {
  const c = await core();
  const st = state ?? (await ready());
  const [la, lb, ctrl] = simPair(profile, seed);
  const a = new CoopHost(c.newGame(rom), { ...rules }, true);
  const b = new CoopHost(c.newGame(rom), { ...rules }, false);
  loadCheckpoint(a.game, st);
  loadCheckpoint(b.game, st);
  a.partner = { name: "B", suit: 1 };
  b.partner = { name: "A", suit: 0 };
  a.suit = 0;
  b.suit = 1;
  a.attach(la);
  b.attach(lb);
  const step = (ka = 0, kb = 0) => {
    a.step(ka);
    b.step(kb);
    ctrl.step(1 / 60);
  };
  const stepA = (ka = 0) => {
    a.step(ka);
    ctrl.step(1 / 60);
  };
  const stepB = (kb = 0) => {
    b.step(kb);
    ctrl.step(1 / 60);
  };
  const run = (n: number, ka = 0, kb = 0) => {
    for (let i = 0; i < n; i++) step(ka, kb);
  };
  const done = () => {
    a.game.destroy();
    b.game.destroy();
  };
  return { a, b, la, lb, ctrl, step, stepA, stepB, run, done };
}

export interface Sprite {
  slot: number;
  id: number;
  secondary: boolean;
  pose: number;
  health: number;
  /** In blocks (64 sub-pixels). */
  x: number;
  y: number;
}

/** The game's sprite slots that exist. */
export function sprites(g: Game): Sprite[] {
  const out: Sprite[] = [];
  for (let i = 0; i < G.SPRITE_SLOTS; i++) {
    const s = G.gSpriteData + i * G.SPRITE_SIZE;
    if (!(g.read16(s + G.SP_STATUS) & 1)) continue;
    out.push({
      slot: i,
      id: g.read8(s + G.SP_ID),
      secondary: (g.read8(s + G.SP_PROPERTIES) & G.SP_PROPS_SECONDARY) !== 0,
      pose: g.read8(s + G.SP_POSE),
      health: g.read16(s + G.SP_HEALTH),
      x: g.read16(s + G.SP_X) / 64,
      y: g.read16(s + G.SP_Y) / 64,
    });
  }
  return out;
}

/** Puts Samus at a block column (test setup), on the floor she's standing on. */
export function placeSamus(g: Game, blockX: number): void {
  g.write16(G.gSamusData + G.SD_X, blockX * 64 + 32);
}

/** The game's collected-items list for an area, as [room, type, x, y]. */
export function itemsOf(g: Game, area: number): number[][] {
  const n = g.read8(G.gNumberOfItemsCollected + area);
  const out: number[][] = [];
  for (let i = 0; i < n; i++) out.push([...g.readBytes(G.gItemsCollected + (area * G.ITEMS_PER_AREA + i) * 4, 4)]);
  return out;
}

export const equip = (g: Game) => ({
  maxEnergy: g.read16(G.gEquipment + G.EQ_MAX_ENERGY),
  maxMissiles: g.read16(G.gEquipment + G.EQ_MAX_MISSILES),
  curMissiles: g.read16(G.gEquipment + G.EQ_CUR_MISSILES),
  beams: g.read8(G.gEquipment + G.EQ_BEAMS),
  suit: g.read8(G.gEquipment + G.EQ_SUIT),
});

export async function newGame(rom: Uint8Array = coopRom()): Promise<Game> {
  return (await core()).newGame(rom);
}

/** Runs n frames holding the given keys. */
export function hold(g: Game, keys: number, n: number): void {
  for (let i = 0; i < n; i++) g.runFrame(keys);
}

/** Presses a key for a few frames, then releases it for a few. */
export function press(g: Game, key: number, down = 4, up = 8): void {
  hold(g, key, down);
  hold(g, 0, up);
}

export function hashRam(g: Game): string {
  const h = createHash("sha1");
  h.update(g.region(Region.EWRAM));
  h.update(g.region(Region.IWRAM));
  return h.digest("hex").slice(0, 16);
}

/** Writes the game's picture as a PNG. Returns the path. */
export function screenshot(g: Game, path: string): string {
  writePng(path, g.video(), SCREEN_W, SCREEN_H);
  return path;
}

export function writePng(path: string, rgba: Uint8Array, w: number, h: number): void {
  mkdirSync(dirname(path), { recursive: true });
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4, d = y * (w * 4 + 1) + 1 + x * 4;
      raw[d] = rgba[s]; raw[d + 1] = rgba[s + 1]; raw[d + 2] = rgba[s + 2]; raw[d + 3] = 255;
    }
  }
  const crcTable = new Int32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c;
  });
  const crc = (b: Buffer) => {
    let c = -1;
    for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  writeFileSync(path, Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0)),
  ]));
}

export { Key, Region };
export type { Game };
