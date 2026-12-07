// Bug reports (D59, web/src/play/report.ts): what F9 saves, from two real linked games.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, G, OUT } from "../lib.ts";
import { writeFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { buildReport, logLine, gzip } from "../../web/src/play/report.ts";
import { openReport } from "../../tools/open_report.ts";
import { gameAt } from "../lib.ts";
import { load } from "../../web/src/settings.ts";

export const tests: Test[] = [
  {
    name: "a bug report holds each game's place, link state, save, savestates and the recent log, and nothing of the ROM",
    async run() {
      needRom();
      const p = await linkedPair();
      warp(p.a.game, 0, 4, 0xff, () => p.step());
      p.run(30);
      logLine("a note shown to a player");
      const before = p.a.game.saveState();
      p.run(60);
      const json = buildReport([{ label: "Player 1", host: p.a, earlier: [{ framesAgo: 60, state: before }] },
        { label: "Player 2", host: p.b }], load(), "test", "couch", () => "png");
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
      assert.deepEqual(Buffer.from(a.states.earlier[0].state, "base64"), Buffer.from(before), "A's from a second before");
      assert.equal(a.states.earlier[0].framesAgo, 60);
      assert.equal(b.states.earlier.length, 0);
      // Gzipped, as sent, it's small: no ROM in it (a savestate holds no ROM).
      const gz = await gzip(json);
      assert.ok(gz.length < 1_500_000, `small (${gz.length} bytes gzipped)`);
      // Unpacked (tools/open_report.ts), A's savestate plays in a game of ours, where A was.
      const tmp = `${OUT}/test-reports`;
      mkdirSync(tmp, { recursive: true });
      writeFileSync(`${tmp}/r.json.gz`, gz);
      const { dir, states } = openReport(`${tmp}/r.json.gz`, tmp);
      assert.deepEqual(states.map((s) => s.slice(dir.length + 1)), ["Player-1-now.state", "Player-1-1s.state", "Player-2-now.state"]);
      const g = await gameAt(new Uint8Array(readFileSync(states[0])));
      assert.deepEqual([g.read8(G.gCurrentArea), g.read8(G.gCurrentRoom)], [0, 4], "the state loads where A was");
      assert.equal(g.read16(G.gSamusData + G.SD_X), p.a.game.read16(G.gSamusData + G.SD_X));
      assert.ok(!/"save"|"states"/.test(readFileSync(`${dir}/about.json`, "utf8")), "about.json leaves out the big parts");
      g.destroy();
      rmSync(tmp, { recursive: true });
      p.done();
    },
  },
];
