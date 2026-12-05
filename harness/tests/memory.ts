// Is our memory really free? The mailbox and module RAM live in EWRAM's tail
// (0x0203F300-0x0203FFFF), found free near the start (D8). This walks the whole game by
// warping through rooms in every area, playing each a little, and checks nothing of the
// game's lands there. Slow by design (category `memory`).
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, gameAt, warp, G, Key } from "../lib.ts";
import { Mailbox } from "../../web/src/link/mailbox.ts";

const EWRAM_END = 0x02040000; // the GBA's 256 KB of EWRAM end here

export const tests: Test[] = [
  {
    name: "EWRAM's tail stays ours in every area",
    async run() {
      needRom();
      const g = await gameAt();
      const mb = Mailbox.of(g);
      g.runFrame(0);
      // Paint what we don't use (the gap after the mailbox, and after module state) with a canary.
      const spans: [number, number][] = [
        [mb.layout.mailbox + mb.layout.linkSize, G.COOP_STATE],
        [G.COOP_STATE + G.COOP_STATE_SIZE, EWRAM_END],
      ];
      const canary = (a: number) => (a * 7 + 0x5a) & 0xff;
      const paint = () => {
        for (const [s, e] of spans) for (let a = s; a < e; a++) g.write8(a, canary(a));
      };
      paint();
      // A room the warp can't reach (no door leads in, or Samus died on the way) is skipped,
      // from a fresh start; an area ends after a run of them.
      const start = g.saveState();
      let rooms = 0;
      const keys = [Key.Left, Key.Right, Key.A, Key.Right | Key.A, 0];
      for (let area = 0; area < 7; area++) {
        for (let room = 0, misses = 0; room < 100 && misses < 4; room += 3) {
          let reached = false;
          try {
            warp(g, area, room);
            reached = g.read8(G.gCurrentRoom) === room && g.read8(G.gCurrentArea) === area;
          } catch {
            /* not reached */
          }
          if (!reached) {
            misses++;
            g.loadState(start);
            paint();
            continue;
          }
          misses = 0;
          rooms++;
          for (let i = 0; i < 120; i++) g.runFrame(keys[Math.floor(i / 24)]);
          assert.ok(mb.ready, `mailbox intact in ${area}:${room}`);
          for (const [s, e] of spans) {
            for (let a = s; a < e; a++) {
              if (g.read8(a) !== canary(a)) assert.fail(`the game wrote 0x${a.toString(16)} in ${area}:${room}`);
            }
          }
        }
      }
      assert.ok(rooms > 80, `visited ${rooms} rooms`);
      g.destroy();
    },
  },
];
