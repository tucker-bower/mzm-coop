// Going to the partner from the map (D40, docs/design/go-to-partner.md), in real games: L on
// the map takes you to your partner's room, onto their last spot standing on the ground.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, playing, loadBrightness, G, Key, type Game } from "../lib.ts";
import { Mailbox } from "../../web/src/link/mailbox.ts";

const room = (g: Game) => `${g.read8(G.gCurrentArea)}:${g.read8(G.gCurrentRoom)}`;
const samus = (g: Game) => ({ x: g.read16(G.gSamusData + G.SD_X), y: g.read16(G.gSamusData + G.SD_Y) });
const onMap = (g: Game) =>
  g.read16(G.gMainGameMode) === G.GM_MAP_SCREEN && g.read8(G.gSubGameModeStage) === G.PAUSE_RUNNING && pauseState(g) === G.PAUSE_STATE_MAP;
const pauseState = (g: Game) => g.read8(G.gNonGameplayRam + G.PAUSE_STATE);
const goes = (g: Game) => g.read16(G.COOP_STATE + G.COOP_STATE_GOES);
const music = (g: Game) => g.read16(G.gMusicInfo + G.MUSIC_TRACK);
const BLOCK = 64;
/** The brightest a room's load gets through a door, the game's own way (its dark hatch: ~5). */
const DARK = 8;
/** The HUD's common sprite graphics: the first 2 KB of OBJ VRAM, the same in every room. */
const hudGfx = (g: Game) => Buffer.from(Array.from({ length: 0x800 }, (_, i) => g.read8(0x06010000 + i)));

type Pair = Awaited<ReturnType<typeof linkedPair>>;
type Side = "a" | "b";

/** Steps until `done` (or n frames); returns the frames taken, -1 if never. */
function until(p: Pair, done: () => boolean, n: number, ka = 0, kb = 0): number {
  for (let i = 0; i < n; i++) {
    if (done()) return i;
    p.step(ka, kb);
  }
  return done() ? n : -1;
}

/** One player presses Start and waits on the map. */
function openMap(p: Pair, who: Side): void {
  const k = (key: number) => (who === "a" ? [key, 0] : [0, key]) as [number, number];
  p.run(4, ...k(Key.Start));
  assert.ok(until(p, () => onMap(p[who].game), 300) >= 0, `${who.toUpperCase()}'s map is open`);
}

/** A presses L on the map (one press, as a player does). */
function pressL(p: Pair): void {
  p.step(Key.L);
  p.step();
}

/** B in Kraid's area, walked away from its door, standing. */
function bAway(p: Pair): { room: string; x: number; y: number } {
  warp(p.b.game, 1, 4, 0xff, () => p.step());
  p.run(60, 0, Key.Left);
  p.run(40);
  return { room: room(p.b.game), ...samus(p.b.game) };
}

export const tests: Test[] = [
  {
    name: "L on the map takes you to your partner's room, beside them, in play",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      const b = bAway(p);
      assert.notEqual(room(p.a.game), b.room, "A starts elsewhere");
      const aMusic = music(p.a.game);
      const hud = hudGfx(p.a.game);
      // L while the map is still fading in is nobody's (the game ignores it too).
      p.run(4, Key.Start);
      until(p, () => p.a.game.read16(G.gMainGameMode) === G.GM_MAP_SCREEN, 300);
      pressL(p);
      assert.ok(until(p, () => onMap(p.a.game), 300) >= 0, "the map opens as usual");
      assert.equal(goes(p.a.game) + p.a.go.stats.refused + p.a.go.stats.went, 0, "L in the fade did nothing");
      assert.match(p.a.notes.join(" "), /On the map, L takes you to B/, "told how");
      pressL(p);
      assert.ok(until(p, () => playing(p.a.game) && room(p.a.game) === b.room, 600) >= 0, "A in B's room, in play");
      assert.equal(goes(p.a.game), 1);
      assert.equal(p.a.go.stats.went, 1, "one go");
      const a = samus(p.a.game);
      assert.ok(Math.abs(a.x - b.x) <= BLOCK && Math.abs(a.y - b.y) <= BLOCK, `beside B (${a.x},${a.y} vs ${b.x},${b.y})`);
      p.run(30);
      assert.notEqual(music(p.a.game), aMusic, "a new area's music");
      assert.equal(music(p.a.game), p.a.game.read16(G.gCurrentRoomEntry + G.ROOM_ENTRY_MUSIC), "the room's music");
      assert.ok(hudGfx(p.a.game).equals(hud), "the HUD's graphics, not the pause screen's");
      const x0 = samus(p.a.game).x;
      p.run(30, Key.Right);
      assert.ok(samus(p.a.game).x > x0, "A can move");
      assert.equal(room(p.b.game), b.room, "B is where B was");
      p.done();
    },
  },
  {
    name: "you land on your partner's last spot standing, not in their morph-ball tunnel",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      const b = bAway(p);
      openMap(p, "a");
      // B curls into the morph ball and rolls away: A lands where B last stood.
      p.b.game.write8(G.gEquipment + G.EQ_SUIT, p.b.game.read8(G.gEquipment + G.EQ_SUIT) | G.SMF_MORPH_BALL);
      p.b.game.write8(G.gEquipment + G.EQ_SUIT_ON, p.b.game.read8(G.gEquipment + G.EQ_SUIT_ON) | G.SMF_MORPH_BALL);
      for (let i = 0; i < 2; i++) { p.run(4, 0, Key.Down); p.run(6); }
      p.run(40, 0, Key.Right);
      const ball = samus(p.b.game);
      assert.ok(ball.x - b.x > 2 * BLOCK, `B rolled away (${b.x} to ${ball.x})`);
      assert.equal(p.a.game.read16(G.COOP_STATE + G.COOP_STATE_GROUND_X), b.x, "A's game knows where B stood");
      pressL(p);
      assert.ok(until(p, () => playing(p.a.game) && room(p.a.game) === b.room, 600) >= 0, "A in B's room");
      const a = samus(p.a.game);
      assert.ok(Math.abs(a.x - b.x) < BLOCK / 4 && Math.abs(a.y - b.y) < BLOCK / 4, `where B stood (${a.x},${a.y} vs ${b.x},${b.y})`);
      assert.ok(p.b.game.read8(G.gSamusData + G.SD_POSE) !== G.SPOSE_STANDING, "B still in the ball");
      p.done();
    },
  },
  {
    name: "a partner who can't be reached: the refusal, and the map stays",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      bAway(p);
      openMap(p, "b"); // B paused: not in play
      openMap(p, "a");
      const before = room(p.a.game);
      pressL(p);
      p.run(30);
      assert.ok(onMap(p.a.game), "A's map stays");
      assert.equal(goes(p.a.game), 0);
      assert.equal(p.a.go.stats.refused, 1);
      assert.match(p.a.notes.join(" "), /B can't be reached/);
      // Closing the map the game's way: A's own room.
      p.run(4, Key.Start);
      assert.ok(until(p, () => playing(p.a.game), 300) >= 0);
      assert.equal(room(p.a.game), before, "still A's room");
      p.done();
    },
  },
  {
    name: "L as the map closes isn't ours: you're back in your own room",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      const b = bAway(p);
      openMap(p, "a");
      const before = room(p.a.game);
      p.step(Key.Start);
      p.step();
      assert.ok(until(p, () => p.a.game.read8(G.gSubGameModeStage) !== G.PAUSE_RUNNING, 30) >= 0, "the map fades out");
      pressL(p);
      assert.ok(until(p, () => playing(p.a.game), 300) >= 0);
      p.run(30);
      assert.equal(room(p.a.game), before, "A's own room");
      assert.notEqual(room(p.a.game), b.room);
      assert.equal(goes(p.a.game) + p.a.go.stats.went, 0);
      p.done();
    },
  },
  {
    name: "alone, L on the map is the game's own Easy Sleep",
    async run() {
      needRom();
      const p = await linkedPair();
      p.la.close();
      p.lb.close();
      p.run(5);
      openMap(p, "a");
      pressL(p);
      p.run(2);
      assert.equal(goes(p.a.game), 0);
      assert.equal(p.a.go.stats.refused + p.a.go.stats.went, 0, "nothing of ours");
      assert.equal(pauseState(p.a.game), G.PAUSE_STATE_EASY_SLEEP_INIT, "Easy Sleep's screen");
      p.done();
    },
  },
  {
    name: "a warp brings the new area's music, and L on the status screen isn't ours",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      // (The pull into a boss room, D35, is a warp: it brings its area's music, as a door does.)
      const before = music(p.a.game);
      warp(p.a.game, 1, 4, 0xff, () => p.step());
      p.run(30);
      assert.notEqual(music(p.a.game), before);
      assert.equal(music(p.a.game), p.a.game.read16(G.gCurrentRoomEntry + G.ROOM_ENTRY_MUSIC), "Kraid's area's music");
      openMap(p, "a");
      p.step(Key.R);
      assert.ok(until(p, () => pauseState(p.a.game) === G.PAUSE_STATE_STATUS, 120) >= 0, "the status screen");
      p.run(10);
      pressL(p);
      p.run(30);
      assert.equal(goes(p.a.game) + p.a.go.stats.refused, 0, "nothing of ours");
      assert.equal(p.a.game.read16(G.gMainGameMode), G.GM_MAP_SCREEN, "still paused");
      p.done();
    },
  },
  {
    name: "a warp and going to the partner keep the screen dark while the room loads, as a door does (#51)",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      warp(p.a.game, 0, 4, 0xff, () => p.step());
      p.run(30);
      // The control: a door, the game's own load, by the measure below.
      let i = 0;
      const door = loadBrightness(p.a.game, () => p.step(i++ < 20 ? Key.Left : (i % 20 < 2 ? Key.B : 0) | Key.Right));
      assert.equal(room(p.a.game), "0:3", "through the door");
      assert.ok(door.frames > 0 && door.top <= DARK, `a door's load is dark (${door.top} over ${door.frames} frames)`);
      // The module's warp, from play (the pull into a boss room, D35).
      p.run(30);
      Mailbox.of(p.a.game).command(G.COOP_CMD_WARP, 1, 4, 0xff);
      const pulled = loadBrightness(p.a.game, () => p.step());
      assert.equal(room(p.a.game), "1:4", "warped");
      assert.ok(pulled.frames > 0 && pulled.top <= DARK, `a warp's load is dark (${pulled.top} over ${pulled.frames} frames)`);
      // Going to the partner, from the map.
      p.run(30);
      warp(p.b.game, 0, 4, 0xff, () => p.step());
      openMap(p, "a");
      pressL(p);
      const went = loadBrightness(p.a.game, () => p.step());
      assert.equal(room(p.a.game), "0:4", "at B's");
      assert.ok(went.frames > 0 && went.top <= DARK, `going's load is dark (${went.top} over ${went.frames} frames)`);
      p.done();
    },
  },
];
