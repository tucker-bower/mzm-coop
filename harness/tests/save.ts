// Joint saves (D39, docs/design/joint-saves.md), in real games: a save at a station in
// one game saves both, and loading either file puts you both in that save room.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, playing, placeSamus, sprites, press, toInGame, core, coopRom, G, Key, type Game } from "../lib.ts";

/** Brinstar's first save room: Samus comes in at x 4.5; the station is at 10.5. */
const SAVE_ROOM = { area: 0, room: 34, station: 10 };
const room = (g: Game) => `${g.read8(G.gCurrentArea)}:${g.read8(G.gCurrentRoom)}`;
const missiles = (g: Game) => g.read16(G.gEquipment + G.EQ_MAX_MISSILES);
const cursor = (g: Game) => sprites(g).find((s) => s.secondary && s.id === G.SSPRITE_SAVE_YES_NO_CURSOR);
const samusX = (g: Game) => g.read16(G.gSamusData + G.SD_X) / 64;
const state16 = (g: Game, off: number) => g.read16(G.COOP_STATE + off);

type Pair = Awaited<ReturnType<typeof linkedPair>>;

/** A stands on the station and answers Yes, the way a player saves. */
function aSaves(p: Pair): void {
  warp(p.a.game, SAVE_ROOM.area, SAVE_ROOM.room, 0xff, () => p.step());
  placeSamus(p.a.game, SAVE_ROOM.station);
  for (let i = 0; i < 600 && !cursor(p.a.game); i++) p.step();
  assert.ok(cursor(p.a.game), "the save prompt");
  p.run(60);
  p.step(Key.A);
  for (let i = 0; i < 120 && cursor(p.a.game); i++) p.step(); // the save, then the prompt goes
  p.run(3);
}

/** A fresh game from a save: through the title and file select, into play. */
async function load(save: Uint8Array): Promise<Game> {
  const g = (await core()).newGame(coopRom());
  g.restoreSaveData(save);
  toInGame(g);
  return g;
}

export const tests: Test[] = [
  {
    name: "a save at a station saves both games, there, and play goes on",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      warp(p.b.game, 2, 5, 0xff, () => p.step()); // B in another area, with more missiles than A
      p.run(100, 0, Key.Right);
      p.b.game.write16(G.gEquipment + G.EQ_MAX_MISSILES, 25);
      const bRoom = room(p.b.game), bX = samusX(p.b.game);
      aSaves(p);
      for (let i = 0; i < 300 && state16(p.b.game, G.COOP_STATE_JOINT_SAVES) === 0; i++) p.step();
      assert.equal(p.a.jointSave.stats.saved, 1, "A saved");
      assert.equal(state16(p.b.game, G.COOP_STATE_JOINT_SAVES), 1, "B's game saved too");
      assert.equal(p.b.jointSave.stats.joint, 1);
      assert.match(p.b.notes.join(" "), /A saved: so did you/);
      assert.ok(p.a.jointSave.saveNow && p.b.jointSave.saveNow, "both go to the browser now");
      // B played on, where B was.
      p.run(30);
      assert.ok(playing(p.b.game), "B plays on");
      assert.equal(room(p.b.game), bRoom);
      assert.ok(Math.abs(samusX(p.b.game) - bX) < 0.5, "where B was");
      assert.equal(missiles(p.b.game), 25, "B's own missiles");
      // Load both files, fresh: both in the save room, at the station, each with their own things.
      const [a, b] = [await load(p.a.game.saveData()), await load(p.b.game.saveData())];
      p.done();
      assert.equal(room(a), "0:34", "A's file: the save room");
      assert.equal(room(b), "0:34", "B's file: the save room too");
      assert.ok(Math.abs(samusX(b) - (SAVE_ROOM.station + 0.5)) < 1, `B at the station (${samusX(b)})`);
      assert.ok(Math.abs(samusX(a) - samusX(b)) < 0.5, "beside A");
      assert.equal(missiles(b), 25, "with B's own missiles");
      assert.notEqual(missiles(a), 25, "and A with A's");
      a.destroy();
      b.destroy();
    },
  },
  {
    name: "a partner who is down when you save saves once they're up",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      // B falls to a Skree in Brinstar room 4, while A goes to the save room.
      warp(p.b.game, 0, 4, 0xff, () => p.step());
      p.b.game.write16(G.gEquipment + G.EQ_CUR_ENERGY, 1);
      for (let i = 0; i < 900 && p.b.game.read16(G.gSubGameMode1) !== G.SUB_GAME_MODE_DYING; i++) {
        placeSamus(p.b.game, 39);
        p.step();
      }
      aSaves(p);
      assert.equal(p.a.jointSave.stats.saved, 1, "A saved");
      assert.equal(state16(p.b.game, G.COOP_STATE_JOINT_SAVES), 0, "not while B is down");
      for (let i = 0; i < 900 && state16(p.b.game, G.COOP_STATE_JOINT_SAVES) === 0; i++) p.step(); // B gets up beside A
      assert.equal(state16(p.b.game, G.COOP_STATE_JOINT_SAVES), 1, "B saved once up");
      const b = await load(p.b.game.saveData());
      p.done();
      assert.equal(room(b), "0:34", "in the save room");
      b.destroy();
    },
  },
  {
    name: "both down after a joint save: Continue puts you both back in the save room",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      aSaves(p);
      for (let i = 0; i < 300 && state16(p.b.game, G.COOP_STATE_JOINT_SAVES) === 0; i++) p.step();
      assert.equal(state16(p.b.game, G.COOP_STATE_JOINT_SAVES), 1, "B saved there too");
      // Both fall to Kraid (B is brought in, D35), then Continue at each Game Over.
      warp(p.a.game, 1, 30, 0xff, () => p.step());
      for (let i = 0; i < 600 && !(playing(p.b.game) && room(p.b.game) === "1:30"); i++) p.step();
      p.a.game.write16(G.gEquipment + G.EQ_CUR_ENERGY, 1);
      p.b.game.write16(G.gEquipment + G.EQ_CUR_ENERGY, 1);
      const over = (g: Game) => g.read16(G.gMainGameMode) === G.GM_GAMEOVER;
      for (let i = 0; i < 3000 && !(over(p.a.game) && over(p.b.game)); i++) p.step();
      assert.ok(over(p.a.game) && over(p.b.game), "both Game Overs");
      for (let i = 0; i < 1200 && !(playing(p.a.game) && playing(p.b.game)); i++) p.step(i % 30 < 2 ? Key.A : 0, i % 30 < 2 ? Key.A : 0);
      assert.ok(playing(p.a.game) && playing(p.b.game), "both continue");
      assert.equal(room(p.a.game), "0:34", "A in the save room");
      assert.equal(room(p.b.game), "0:34", "B in the save room");
      p.done();
    },
  },
];
