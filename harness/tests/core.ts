// The emulator core: determinism, many games at once, and the module staying alive.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { core, coopRom, hashRam, hold, Key, toFileSelect, needRom, gameAt, G, Region } from "../lib.ts";
import { Mailbox } from "../../web/src/link/mailbox.ts";

export const tests: Test[] = [
  {
    name: "deterministic: two runs of the same input match",
    async run() {
      needRom();
      const c = await core();
      const a = c.newGame(coopRom()), b = c.newGame(coopRom());
      for (const g of [a, b]) {
        toFileSelect(g);
        hold(g, Key.Right, 60);
      }
      assert.equal(hashRam(a), hashRam(b));
      a.destroy();
      b.destroy();
    },
  },
  {
    name: "six games at once: the heap grows and every view still reads true",
    async run() {
      needRom();
      const c = await core();
      const games = [];
      for (let i = 0; i < 6; i++) games.push(await gameAt());
      // Views made before growth must be remade by the core, never used stale.
      for (const g of games) hold(g, Key.Left, 30);
      for (const g of games) {
        const v = g.video();
        assert.equal(v.length, 240 * 160 * 4);
        assert.ok(v.some((b) => b !== 0), "a picture");
        assert.equal(g.region(Region.EWRAM).length, 0x40000);
        assert.ok(g.audio().length >= 0);
        assert.equal(Mailbox.of(g).ready, true);
        assert.equal(g.read16(G.gMainGameMode), G.GM_INGAME);
      }
      // All six stepped identically, so their RAM is identical.
      const h = hashRam(games[0]);
      for (const g of games) assert.equal(hashRam(g), h);
      for (const g of games) g.destroy();
      void c;
    },
  },
  {
    name: "sound: the game is heard, from power-on and from a checkpoint (mGBA's master volume, #47)",
    async run() {
      needRom();
      const c = await core();
      const loudest = (g: { audio(): Int16Array }) => {
        let m = 0;
        for (const v of g.audio()) m = Math.max(m, Math.abs(v));
        return m;
      };
      const fresh = c.newGame(coopRom());
      let m = 0;
      for (let f = 0; f < 900; f++) {
        fresh.runFrame(f % 40 < 3 ? Key.Start : 0);
        m = Math.max(m, loudest(fresh));
      }
      assert.ok(m > 1000, `the title's music is heard (loudest ${m})`);
      fresh.destroy();
      const g = await gameAt();
      m = 0;
      for (let f = 0; f < 300; f++) {
        g.runFrame(f % 20 < 5 ? Key.A : 0);
        m = Math.max(m, loudest(g));
      }
      assert.ok(m > 1000, `in game, the music and jumps are heard (loudest ${m})`);
      g.destroy();
    },
  },
  {
    name: "module runs in game and its mailbox survives ten seconds",
    async run() {
      needRom();
      const g = await gameAt();
      const mb = Mailbox.of(g);
      const f0 = mb.frame;
      hold(g, 0, 600);
      assert.ok(mb.ready, "mailbox intact");
      assert.equal(mb.frame - f0, 600, "module frame counter");
      assert.equal(g.read16(G.gMainGameMode), G.GM_INGAME, "still in game");
      g.destroy();
      g.destroy(); // double-destroy is safe
    },
  },
  {
    name: "creating and destroying games frees the ROM copy (no 12 MB/game leak)",
    async run() {
      needRom();
      const c = await core();
      const rom = coopRom();
      // Warm up one create/destroy so allocator pages are in place, then repeat 12x.
      const warm = c.newGame(rom);
      warm.destroy();
      const before = c.mod.HEAPU8.byteLength;
      for (let i = 0; i < 12; i++) {
        const g = c.newGame(rom);
        g.runFrame(0);
        g.destroy();
      }
      const after = c.mod.HEAPU8.byteLength;
      assert.ok(after - before < 32 * 1024 * 1024, `WASM heap grew by ${((after - before) / (1024 * 1024)).toFixed(1)} MB over 12 cycles`);
    },
  },
];
