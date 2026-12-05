// Bosses fought together, scenes seen together (D35, docs/design/together.md), in real games.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, playing, G, type Game } from "../lib.ts";

const room = (g: Game) => `${g.read8(G.gCurrentArea)}:${g.read8(G.gCurrentRoom)}`;
/** The game's own frame count: it doesn't move while the host holds the game. */
const frameOf = (g: Game) => g.read16(G.gFrameCounter16Bit);
const scene = (g: Game) => g.read16(G.gMainGameMode) === G.GM_CUTSCENE ? g.read8(G.gCurrentCutscene) : 0;

export const tests: Test[] = [
  {
    name: "entering a boss room brings the partner, and the game waits for them",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      assert.notEqual(room(p.b.game), "1:30");
      let heldFrames = 0;
      const frame = () => {
        const before = frameOf(p.a.game), held = p.a.together.held;
        p.step();
        if (!held) return;
        heldFrames++;
        assert.equal(frameOf(p.a.game), before, "A's game doesn't run while it waits");
      };
      warp(p.a.game, 1, 30, 0xff, frame);
      for (let i = 0; i < 300 && !(playing(p.b.game) && room(p.b.game) === "1:30" && !p.a.together.held); i++) frame();
      assert.equal(room(p.b.game), "1:30", "B was brought into Kraid's room");
      assert.ok(playing(p.b.game), "and plays there");
      assert.ok(heldFrames > 5, `A waited for B (${heldFrames} frames)`);
      assert.ok(!p.a.together.held, "and goes on once B is in");
      assert.equal(p.a.together.stats.pulls, 1);
      assert.match(p.b.notes.join(" "), /boss/);
      // Both in the room, no one pulls again.
      p.run(120);
      assert.equal(p.a.together.stats.pulls + p.b.together.stats.pulls, 1, "one pull");
      assert.notEqual(p.a.enemies.role, G.COOP_ROLE_ALONE, "fighting together");
      p.done();
    },
  },
  {
    name: "a scene on the way in plays in both games, and both get control back together",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      // A goes through the door to Kraid as it rises (what the door does: our warp plays it).
      p.a.mailbox.command(G.COOP_CMD_WARP, 1, 0xff, 72, G.CUTSCENE_KRAID_RISING);
      const seen = { a: false, b: false };
      let aBack = -1, bBack = -1;
      for (let i = 0; i < 900 && (aBack < 0 || bBack < 0); i++) {
        p.step();
        if (scene(p.a.game) === G.CUTSCENE_KRAID_RISING) seen.a = true;
        if (scene(p.b.game) === G.CUTSCENE_KRAID_RISING) seen.b = true;
        if (seen.a && aBack < 0 && playing(p.a.game)) aBack = i;
        if (seen.b && bBack < 0 && playing(p.b.game)) bBack = i;
      }
      assert.ok(seen.a && seen.b, `both saw Kraid rise (A ${seen.a}, B ${seen.b})`);
      assert.ok(aBack >= 0 && bBack >= 0, "both back in play");
      // Over the couch link a presence takes a frame: the second out sees the first a frame late.
      assert.ok(Math.abs(aBack - bBack) <= 1, `control back together (A ${aBack}, B ${bBack})`);
      assert.equal(room(p.a.game), "1:30");
      assert.equal(room(p.b.game), "1:30", "B is in Kraid's room");
      p.run(60);
      assert.equal(p.a.together.stats.pulls + p.b.together.stats.pulls, 1, "one pull, none back");
      p.done();
    },
  },
  {
    name: "a partner in their own boss fight isn't pulled, and you play on",
    async run() {
      needRom();
      const p = await linkedPair();
      warp(p.b.game, 3, 19, 0xff, () => p.step()); // B goes to Imago, and brings A
      p.run(120);
      warp(p.a.game, 0, 4, 0xff, () => p.step()); // A leaves B there
      p.run(30);
      assert.ok(p.b.self().boss, "B is in a boss room");
      const pulls = p.a.together.stats.pulls;
      warp(p.a.game, 1, 30, 0xff, () => p.step());
      p.run(60);
      assert.equal(p.a.together.stats.pulls, pulls + 1, "A asked");
      assert.ok(p.b.together.stats.refused >= 1, "B said no");
      assert.equal(room(p.b.game), "3:19", "B is still at Imago");
      assert.ok(!p.a.together.held, "A plays on");
      assert.ok(playing(p.a.game) && room(p.a.game) === "1:30", "in Kraid's room");
      p.done();
    },
  },
];
