// Bug reports (D59, web/src/play/report.ts): what F9 saves, from two real linked games.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, G } from "../lib.ts";
import { buildReport, logLine } from "../../web/src/play/report.ts";
import { load } from "../../web/src/settings.ts";

export const tests: Test[] = [
  {
    name: "a bug report holds each game's place, link state, save and the recent log, and nothing of the ROM",
    async run() {
      needRom();
      const p = await linkedPair();
      warp(p.a.game, 0, 4, 0xff, () => p.step());
      p.run(30);
      logLine("a note shown to a player");
      const json = buildReport([{ label: "Player 1", host: p.a }, { label: "Player 2", host: p.b }], load(), "test", "couch", () => "png");
      const r = JSON.parse(json);
      assert.equal(r.kind, "mzm-coop bug report");
      assert.equal(r.seats.length, 2);
      const [a, b] = r.seats;
      assert.deepEqual([a.game.area, a.game.room], [0, 4], "A's place");
      assert.equal(b.game.room, p.b.game.read8(G.gCurrentRoom), "B's");
      assert.ok(a.linked && a.module.frame > 0, "the link and the module");
      assert.equal(a.module.role, p.a.enemies.role);
      assert.equal(a.screenshot, "png");
      assert.deepEqual(Buffer.from(a.save, "base64"), Buffer.from(p.a.game.saveData()), "A's save, whole");
      assert.ok(r.log.some((l: string) => l.endsWith("a note shown to a player")), "the log");
      assert.ok(json.length < 400_000, `small (${json.length} bytes): no savestate, no ROM`);
      assert.ok(!/"state"/.test(json));
      p.done();
    },
  },
];
