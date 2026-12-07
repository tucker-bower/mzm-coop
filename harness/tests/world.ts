// The shared world (D43, docs/design/shared-world.md), in real games: the story's events, the
// explored map, map stations and hatches are one world. What one game sets reaches the other
// within a second; what's each file's own (its difficulty) doesn't; a file loaded later gets it all.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, G, Key, type Game } from "../lib.ts";
import { setEvent, event } from "../fight.ts";

const visited = (g: Game, area: number) => Array.from({ length: G.MINIMAP_SIZE }, (_, i) => g.read32(G.VISITED_MINIMAP_TILES + 4 * (area * G.MINIMAP_SIZE + i)) >>> 0);
const tiles = (words: number[]) => words.reduce((n, w) => n + w.toString(2).split("1").length - 1, 0);
const hatch = (g: Game, area: number, word: number) => g.read32(G.HATCHES_OPENED + 4 * (area * G.HATCH_WORDS + word)) >>> 0;
/** The HUD minimap's tiles for the area Samus is in (gDecompressedMinimapVisitedTiles): explored ones have 0xF000 bits. */
const MINIMAP_VISITED = G.MINIMAP_VISITED;
const redraws = (g: Game) => g.read16(G.COOP_STATE + G.COOP_STATE_MINIMAP_REDRAWS);

export const tests: Test[] = [
  {
    name: "what one explores shows on the other's map, and on their HUD's minimap if they're in that area",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      const A = p.a.game, B = p.b.game;
      // A explores Kraid's area (the game's own exploring, as A runs through rooms); B stays in Brinstar.
      const kraid0 = tiles(visited(B, 1));
      warp(A, 1, 4, 0xff, () => p.step());
      p.run(120, Key.Left);
      warp(A, 1, 30, 0xff, () => p.step());
      p.run(60, Key.Right);
      const mine = visited(A, 1);
      assert.ok(tiles(mine) > kraid0, `A explored Kraid's area (${tiles(mine)} tiles)`);
      p.run(60);
      assert.deepEqual(visited(B, 1), mine.map((w, i) => (w | visited(B, 1)[i]) >>> 0), "B's map of Kraid's area has all A explored");
      assert.equal(tiles(visited(B, 1)), tiles(mine), "and nothing else");
      // Now B explores Brinstar, where A... is not: and A goes back to Brinstar, then B explores more of it.
      warp(A, 0, 0, 0xff, () => p.step());
      p.run(30);
      const r0 = redraws(A);
      const before = visited(A, 0);
      warp(B, 0, 12, 0xff, () => p.step());
      p.run(120, 0, Key.Right);
      p.run(60);
      const after = visited(A, 0);
      assert.ok(tiles(after) > tiles(before), "B's Brinstar reaches A");
      assert.ok(redraws(A) > r0, "A is in Brinstar: A's minimap is redrawn");
      // Each tile B explored is drawn explored on A's HUD minimap (the game's own map of the area).
      let drawn = 0, fresh = 0;
      for (let row = 0; row < G.MINIMAP_SIZE; row++) {
        for (let col = 0; col < G.MINIMAP_SIZE; col++) {
          if (!((after[row] & ~before[row]) & (1 << col))) continue;
          fresh++;
          if (A.read16(MINIMAP_VISITED + 2 * (row * G.MINIMAP_SIZE + col)) & 0xf000) drawn++;
        }
      }
      assert.ok(fresh > 0 && drawn === fresh, `on A's minimap: ${drawn} of ${fresh}`);
      p.done();
    },
  },
  {
    name: "events (a statue's hint too), map stations and hatches go both ways; a file's difficulty and Deorem's whereabouts don't",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      const A = p.a.game, B = p.b.game;
      setEvent(A, G.EVENT_ZIPLINES_ACTIVATED);
      setEvent(A, G.EVENT_STATUE_LONG_BEAM_GRABBED); // A read the Long Beam statue: its hint's target is on the map
      setEvent(A, G.EVENT_HARD);
      setEvent(A, G.EVENT_DEOREM_SECOND);
      setEvent(B, G.EVENT_RIDLEY_KILLED);
      A.write8(G.gEquipment + G.EQ_MAP_STATUS, A.read8(G.gEquipment + G.EQ_MAP_STATUS) | (1 << 2)); // Norfair's map
      const hatchB = hatch(B, 3, 1);
      assert.ok(hatchB & (1 << 5), "a hatch in Ridley's area, closed in both");
      A.write32(G.HATCHES_OPENED + 4 * (3 * G.HATCH_WORDS + 1), (hatch(A, 3, 1) & ~(1 << 5)) >>> 0); // A opens it
      p.run(60);
      assert.ok(event(B, G.EVENT_ZIPLINES_ACTIVATED), "A's event in B's file");
      assert.ok(event(A, G.EVENT_RIDLEY_KILLED), "B's in A's");
      assert.ok(event(B, G.EVENT_STATUE_LONG_BEAM_GRABBED), "A's statue hint is B's (the pause map marks its target from this event)");
      assert.ok(!event(B, G.EVENT_HARD), "A's difficulty is A's");
      assert.ok(!event(B, G.EVENT_DEOREM_SECOND), "Deorem's whereabouts aren't shared");
      assert.ok(B.read8(G.gEquipment + G.EQ_MAP_STATUS) & (1 << 2), "A's map station's map in B's");
      assert.equal(hatch(B, 3, 1) & (1 << 5), 0, "A's hatch opened in B's");
      assert.equal(hatch(B, 3, 1), (hatchB & ~(1 << 5)) >>> 0, "only that one");
      assert.ok(B.read16(G.COOP_STATE + G.COOP_STATE_WORLD_WORDS) >= 3, "by B's module");
      // Nothing echoes back and forth.
      const sent = p.a.world.stats.sent + p.b.world.stats.sent;
      p.run(120);
      assert.equal(p.a.world.stats.sent + p.b.world.stats.sent, sent, "settled");
      p.done();
    },
  },
  {
    name: "a file loaded later gets the partner's world again",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      const A = p.a.game, B = p.b.game;
      const fresh = B.saveState();
      setEvent(A, G.EVENT_ZIPLINES_ACTIVATED);
      p.run(60);
      assert.ok(event(B, G.EVENT_ZIPLINES_ACTIVATED));
      // B goes back to how B's game was (as loading the file from before): the title, then the file.
      B.loadState(fresh);
      assert.ok(!event(B, G.EVENT_ZIPLINES_ACTIVATED), "B's older file, without it");
      B.write16(G.gMainGameMode, G.GM_TITLE); // the host sees a file start next
      p.run(2);
      B.loadState(fresh);
      p.run(60);
      assert.ok(event(B, G.EVENT_ZIPLINES_ACTIVATED), "given again when the file started");
      p.done();
    },
  },
  {
    name: "a hatch the partner opens in your room opens in yours too, as a plain hatch",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      const A = p.a.game, B = p.b.game;
      // Kraid's area, room 0: missile hatches (doors 2 and 4). Both there.
      warp(A, 1, 0, 0xff, () => p.step());
      warp(B, 1, 0, 0xff, () => p.step());
      p.run(30);
      const slot = (g: Game, door: number) => Array.from({ length: G.HATCH_SLOTS }, (_, i) => G.gHatchData + i * G.HATCH_SIZE)
        .find((at) => (g.read8(at) & 1) && g.read8(at + G.HATCH_SOURCE_DOOR) === door)!;
      assert.equal(B.read8(slot(B, 2) + G.HATCH_TYPE), G.HATCH_MISSILE, "missile hatches in B's room");
      assert.equal(B.read8(slot(B, 4) + G.HATCH_TYPE), G.HATCH_MISSILE);
      // A opens one (the game clears its "closed" bit).
      A.write32(G.HATCHES_OPENED + 4 * (1 * G.HATCH_WORDS), (hatch(A, 1, 0) & ~(1 << 2)) >>> 0);
      p.run(60);
      assert.equal(B.read8(slot(B, 2) + G.HATCH_TYPE), G.HATCH_NORMAL, "a plain hatch now in B's room, without a reload");
      assert.equal(B.read8(slot(B, 4) + G.HATCH_TYPE), G.HATCH_MISSILE, "the other stays shut");
      assert.equal(B.read8(G.COOP_STATE + G.COOP_STATE_HATCHES_OPENED), 1, "by B's module, once");
      // A boss/ambush lockdown hatch (HATCH_LOCKED = 6) must NOT be unlocked when the partner opens a hatch.
      const lockedDoor = slot(B, 4);
      B.write8(lockedDoor + G.HATCH_TYPE, 6); // HATCH_LOCKED
      A.write32(G.HATCHES_OPENED + 4 * (1 * G.HATCH_WORDS), (hatch(A, 1, 0) & ~(1 << 4)) >>> 0);
      p.run(60);
      assert.equal(B.read8(lockedDoor + G.HATCH_TYPE), 6, "locked lockdown hatch stays locked");
      p.done();
    },
  },
];
