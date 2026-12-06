// The extension bank (D49, patches/mgba.patch): our mGBA's 512 KB at 0x01000000, whose objects
// are drawn with the game's from their own tiles and palettes. Here, through the core alone:
// what it draws, in what order, how objects expire, and that states keep it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Test } from "../test.ts";
import { needRom, gameAt, ROOT, Region, type Game } from "../lib.ts";
import { EXT_BASE, EXT_CONTROL, EXT_OBJECTS, EXT_PALETTE, EXT_OAM, EXT_MATRIX, EXT_VRAM, EXT_RAM } from "../ext.ts";

const ENABLE = 1, ONE_D = 2, PER_FRAME = 4, FRESH = 0xc;
const FRONT = 0x100, GAME = 0x200;

/** `#define NAME value` lines of a C file, as a map. */
function defines(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of text.matchAll(/^\+?#define (COOP_EXT_\w+) (\S+)/gm)) out.set(m[1], m[2]);
  return out;
}

const pixel = (g: Game, x: number, y: number) => {
  const v = g.video(), i = (y * 240 + x) * 4;
  return [v[i], v[i + 1], v[i + 2]].join(",");
};

/** A game in play, the bank's objects on and nothing in it yet. */
async function bank(): Promise<Game> {
  const g = await gameAt();
  for (let i = 0; i < 5; i++) g.runFrame(0);
  g.write16(EXT_BASE + EXT_CONTROL, ENABLE);
  return g;
}
/** Bank colour `c` of palette `p` (BGR555). */
const colour = (g: Game, p: number, c: number, v: number) => g.write16(EXT_BASE + EXT_PALETTE + p * 32 + c * 2, v);
/** Fills bank tile `t` with colour index `c`. */
const fill = (g: Game, t: number, c: number) => {
  for (let i = 0; i < 32; i++) g.write8(EXT_BASE + EXT_VRAM + t * 32 + i, c | (c << 4));
};
const object = (g: Game, i: number, a: number[]) => a.forEach((v, k) => g.write16(EXT_BASE + EXT_OAM + i * 8 + k * 2, v));
const count = (g: Game, n: number) => g.write16(EXT_BASE + EXT_OBJECTS, n);
const frames = (g: Game, n: number) => {
  for (let i = 0; i < n; i++) g.runFrame(0);
};
const RED = 0x001f, BLUE = 0x7c00, GREEN = 0x03e0;

export const tests: Test[] = [
  {
    name: "extension bank layout: the module's ext.h is the core's coop-ext.h",
    run() {
      const core = defines(readFileSync(join(ROOT, "patches", "mgba.patch"), "utf8"));
      const mod = defines(readFileSync(join(ROOT, "module", "ext.h"), "utf8"));
      assert.ok(core.size >= 25, `read the core's (${core.size})`);
      for (const [k, v] of core) if (k !== "COOP_EXT_REGION") assert.equal(mod.get(k), v, k);
    },
  },
  {
    name: "extension bank: there on reset, in states, and plain RAM to the host",
    async run() {
      needRom();
      const g = await gameAt();
      assert.equal(g.read32(EXT_BASE), 0x54584543, "magic");
      assert.equal(g.read16(EXT_BASE + 4), Number(defines(readFileSync(join(ROOT, "patches", "mgba.patch"), "utf8")).get("COOP_EXT_VERSION")), "version");
      g.write32(EXT_BASE + EXT_RAM + 0x3fffc, 0xdeadbeef);
      const st = g.saveState();
      g.write32(EXT_BASE + EXT_RAM + 0x3fffc, 0);
      g.loadState(st);
      assert.equal(g.read32(EXT_BASE + EXT_RAM + 0x3fffc), 0xdeadbeef, "a state keeps the bank");
      g.destroy();
    },
  },
  {
    name: "extension bank: its objects draw from its tiles and palettes, every bit of the tile and palette numbers",
    async run() {
      needRom();
      const g = await bank();
      // Tile 1 in palette 0; tile 0x405 (bits 10-11 in attr3) in palette 0x21 (bits 4-5 in attr3).
      colour(g, 0, 1, RED);
      colour(g, 0x21, 2, BLUE);
      fill(g, 1, 1);
      fill(g, 0x405, 2);
      object(g, 0, [100, 20, 1, 0]); // 8 × 8 at (20, 100)
      object(g, 1, [100, 60, 0x405 & 0x3ff | (0x1 << 12), 1 | (2 << 4)]);
      count(g, 2);
      frames(g, 2);
      assert.equal(pixel(g, 23, 103), "255,0,0", "tile 1, palette 0");
      assert.equal(pixel(g, 63, 103), "0,0,255", "tile 0x405, palette 0x21");
      // 2D (the default) and 1D mapping: a 16 × 16 object's second row of tiles.
      fill(g, 2, 1); // 1D: tile 2 is the bottom-left of a 16 × 16 at tile 0
      fill(g, 32, 2); // 2D: tile 32 is
      colour(g, 0, 2, GREEN);
      object(g, 0, [120, 100 | (1 << 14), 0, 0]);
      count(g, 1);
      frames(g, 2);
      assert.equal(pixel(g, 103, 131), "0,255,0", "2D: the next row is 32 tiles on");
      g.write16(EXT_BASE + EXT_CONTROL, ENABLE | ONE_D);
      frames(g, 2);
      assert.equal(pixel(g, 103, 131), "255,0,0", "1D: the next row follows");
      g.destroy();
    },
  },
  {
    name: "extension bank: behind the game's objects at equal priority, in front with FRONT, and the game's own tiles with GAME",
    async run() {
      needRom();
      const g = await bank();
      // Samus is the game's object 0: cover her with a red 64 × 64 square at her priority.
      const o = g.region(Region.OAM);
      const a0 = o[0] | (o[1] << 8), a1 = o[2] | (o[3] << 8), a2 = o[4] | (o[5] << 8);
      const x = a1 & 0x1ff, y = a0 & 0xff, priority = (a2 >> 10) & 3;
      colour(g, 0, 1, RED);
      for (let t = 0; t < 8; t++) for (let r = 0; r < 8; r++) fill(g, r * 32 + t, 1);
      object(g, 0, [(y - 16) & 0xff, ((x - 16) & 0x1ff) | (3 << 14), priority << 10, 0]);
      count(g, 1);
      frames(g, 1);
      g.runFrame(0);
      // Where Samus has a pixel, hers wins; around her, ours shows.
      let hers = 0, ours = 0;
      const v = g.video();
      for (let py = Math.max(0, y - 16); py < Math.min(160, y + 48); py++) {
        for (let px = Math.max(0, x - 16); px < Math.min(240, x + 48); px++) {
          const i = (py * 240 + px) * 4;
          if (v[i] === 255 && v[i + 1] === 0 && v[i + 2] === 0) ours++;
          else hers++;
        }
      }
      assert.ok(ours > 1000 && hers > 50, `behind Samus (${ours} red, ${hers} not)`);
      object(g, 0, [(y - 16) & 0xff, ((x - 16) & 0x1ff) | (3 << 14), priority << 10, FRONT]);
      frames(g, 2);
      let red = 0;
      for (let py = Math.max(0, y); py < Math.min(160, y + 32); py++) for (let px = Math.max(0, x); px < Math.min(240, x + 16); px++) if (pixel(g, px, py) === "255,0,0") red++;
      assert.ok(red >= Math.min(160 - y, 32) * Math.min(240 - x, 16) - 1, `FRONT covers her (${red})`);
      // GAME: Samus's own first object, drawn again 40 px right from the game's tiles and palette:
      // every pixel it adds is the one 40 px left, hers.
      count(g, 0);
      frames(g, 2);
      const without = g.video().slice();
      object(g, 0, [a0, (a1 & ~0x1ff) | ((x + 40) & 0x1ff), a2, GAME]);
      count(g, 1);
      frames(g, 2);
      const v2 = g.video();
      let added = 0;
      for (let py = Math.max(0, y - 8); py < Math.min(160, y + 72); py++) {
        for (let px = Math.max(40, x + 32); px < Math.min(240, x + 112); px++) {
          const i = (py * 240 + px) * 4, j = (py * 240 + px - 40) * 4;
          if (v2[i] === without[i] && v2[i + 1] === without[i + 1] && v2[i + 2] === without[i + 2]) continue;
          added++;
          assert.deepEqual([v2[i], v2[i + 1], v2[i + 2]], [without[j], without[j + 1], without[j + 2]], `(${px}, ${py}) is hers`);
        }
      }
      assert.ok(added > 20, `drawn (${added} pixels)`);
      g.destroy();
    },
  },
  {
    name: "extension bank: affine objects use its matrices, and there's no per-line object limit",
    async run() {
      needRom();
      const g = await bank();
      colour(g, 0, 1, RED);
      fill(g, 0, 1);
      // An 8 × 8 tile, affine, double size, matrix 3 scaling ×2: a 16-pixel-wide square.
      [0x80, 0, 0, 0x80].forEach((v, k) => g.write16(EXT_BASE + EXT_MATRIX + 3 * 8 + k * 2, v));
      object(g, 0, [40 | 0x100 | 0x200, 100 | (3 << 9), 0, 0]);
      count(g, 1);
      frames(g, 2);
      const row = Array.from({ length: 30 }, (_, i) => pixel(g, 95 + i, 48) === "255,0,0").filter(Boolean).length;
      assert.equal(row, 16, "twice as wide");
      // 120 objects 64 px wide on one line: far past the GBA's per-line budget; all drawn.
      for (let t = 0; t < 8; t++) fill(g, t, 1);
      for (let i = 0; i < 120; i++) object(g, i, [100 | (1 << 14), (i * 2) & 0x1ff | (2 << 14), 0, 0]); // 64 × 8 wide shape
      count(g, 120);
      frames(g, 2);
      const red = Array.from({ length: 240 }, (_, px) => pixel(g, px, 103) === "255,0,0").filter(Boolean).length;
      assert.equal(red, 240, "the whole line");
      g.destroy();
    },
  },
  {
    name: "extension bank: commands run at a store, copy from anywhere into the bank, and never over its header or commands",
    async run() {
      needRom();
      const g = await bank();
      const cmd = (i: number, op: number, flags: number, b: number, c: number, d: number) => {
        const at = EXT_BASE + 0x2900 + i * 16;
        g.write16(at, op);
        g.write16(at + 2, flags);
        g.write32(at + 4, b);
        g.write32(at + 8, c);
        g.write32(at + 12, d);
      };
      cmd(0, 1, 0, 0x08000100, EXT_VRAM + 0x40, 64); // ROM to the bank's tiles
      cmd(1, 1, 0, 0x08000100, 0x0, 64); // onto the header: refused
      // A store through the CPU's bus (as the module's) runs them.
      g.busWrite8(EXT_BASE + 0x10, 2);
      assert.deepEqual(g.readBytes(EXT_BASE + EXT_VRAM + 0x40, 64), g.readBytes(0x08000100, 64), "copied");
      assert.equal(g.read32(EXT_BASE), 0x54584543, "the header untouched");
      assert.equal(g.read16(EXT_BASE + 0x10), 0, "the count reads 0 after");
      // CLOCK: a store latches the CPU's cycles so far.
      g.busWrite8(EXT_BASE + 0x1c, 0);
      const t0 = g.read32(EXT_BASE + 0x1c);
      g.runFrame(0);
      g.busWrite8(EXT_BASE + 0x1c, 0);
      const dt = (g.read32(EXT_BASE + 0x1c) - t0) >>> 0;
      assert.ok(Math.abs(dt - 280896) < 2000, `a frame's cycles (${dt})`);
      // Into its palettes, yes; over its commands, no.
      cmd(0, 1, 0, 0x05000200, EXT_PALETTE + 32, 32);
      cmd(1, 1, 0, 0x08000100, 0x2800, 0x200); // from the matrices into the commands
      g.busWrite8(EXT_BASE + 0x10, 2);
      assert.deepEqual(g.readBytes(EXT_BASE + EXT_PALETTE + 32, 32), g.readBytes(0x05000200, 32), "the game's palette 0, copied");
      assert.equal(g.read16(EXT_BASE + 0x2900 + 16), 1, "the commands untouched");
      // REMAP: a GAME list's tiles in [lo, hi) come from the bank's copy, in its palettes.
      const list = EXT_BASE + EXT_RAM; // one part: 8 × 8 at (0, 0), tile 130, palette 2; one tile 300
      [2, 0, 0, 130 | (2 << 12), 0, 0, 300 | (2 << 12)].forEach((v, k) => g.write16(list + k * 2, v));
      cmd(0, 3, 0, 128 | (256 << 16), 512, 16);
      cmd(1, 2, 0x8, list, 40 | (60 << 16), 0);
      cmd(2, 3, 0, 0, 0, 0);
      cmd(3, 2, 0x8, list, 40 | (60 << 16), 0);
      count(g, 0);
      g.busWrite8(EXT_BASE + 0x10, 4);
      const objs = Array.from({ length: 4 }, (_, i) => [2, 4, 6].map((k) => g.read16(EXT_BASE + EXT_OAM + i * 8 + k)));
      assert.deepEqual([objs[0][1] & 0x3ff, objs[0][1] >> 12, objs[0][2]], [514 & 0x3ff, 18 & 15, (514 >> 10) | (1 << 4)], "remapped: bank tile 514, palette 18");
      assert.deepEqual([objs[1][1], objs[1][2] & GAME], [300 | (2 << 12), GAME], "outside the range: the game's");
      assert.deepEqual([objs[2][1], objs[2][2] & GAME], [130 | (2 << 12), GAME], "remap off: the game's");
      g.destroy();
    },
  },
  {
    name: "extension bank: with PER_FRAME, objects nobody writes again are gone a frame later",
    async run() {
      needRom();
      const g = await bank();
      colour(g, 0, 1, RED);
      fill(g, 0, 1);
      g.write16(EXT_BASE + EXT_CONTROL, ENABLE | PER_FRAME);
      object(g, 0, [100, 20, 0, 0]);
      count(g, 1);
      g.write16(EXT_BASE + FRESH, 1);
      g.runFrame(0);
      assert.equal(g.read16(EXT_BASE + EXT_OBJECTS), 1, "kept: written since the last frame ended");
      g.runFrame(0);
      assert.equal(pixel(g, 23, 103), "255,0,0", "drawn");
      g.runFrame(0);
      assert.equal(g.read16(EXT_BASE + EXT_OBJECTS), 0, "dropped: not written again");
      g.runFrame(0);
      assert.notEqual(pixel(g, 23, 103), "255,0,0", "and not drawn");
      g.destroy();
    },
  },
];
