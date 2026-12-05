// Shared helpers for the headless harness: load the core in Node, make games from
// the ROM in roms/, step them with scripted input, and write screenshots.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCore, Core, Game, Key, SCREEN_W, SCREEN_H, Region } from "../web/src/core.ts";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const OUT = join(ROOT, ".env", "out");

import { applyPatch, type CoopPatch } from "../web/src/patch.ts";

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

export const MAIN_GAME_MODE = 0x03000c70;
export const GM_FILE_SELECT = 3;
export const GM_INGAME = 4;

/** From power-on to file select, pressing Start now and then. */
export function toFileSelect(g: Game): void {
  for (let i = 0; i < 1200 && g.read16(MAIN_GAME_MODE) !== GM_FILE_SELECT; i++) g.runFrame(i % 20 < 2 ? Key.Start : 0);
}

/**
 * From power-on into the game on a new file: Start and A through the menus and the
 * intro. Made fresh each time rather than kept as a savestate, so it can't go stale
 * when the module changes (a savestate holds the CPU inside the old module's code).
 */
export function toInGame(g: Game): void {
  // The game is briefly in play before the intro text, so wait for five steady seconds.
  let steady = 0;
  for (let f = 0; f < 8000 && steady < 300; f++) {
    const playing = g.read16(MAIN_GAME_MODE) === GM_INGAME && g.read16(0x03000c72) === 2;
    steady = playing ? steady + 1 : 0;
    const k = Math.floor(f / 20) % 2 ? Key.A : Key.Start;
    g.runFrame(playing ? 0 : f % 20 < 3 ? k : 0);
  }
  if (steady < 300) throw new Error("couldn't get in game");
}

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
