// Death with a partner (D38, docs/design/revive.md), in real games: up beside your partner,
// except in a boss fight, where you stay down until they win it.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, playing, placeSamus, sprites, G, Key, type Game } from "../lib.ts";
import { defaults } from "../../web/src/settings.ts";

const energy = (g: Game) => g.read16(G.gEquipment + G.EQ_CUR_ENERGY);
const maxEnergy = (g: Game) => g.read16(G.gEquipment + G.EQ_MAX_ENERGY);
const dying = (g: Game) => g.read16(G.gSubGameMode1) === G.SUB_GAME_MODE_DYING;
const gameOver = (g: Game) => g.read16(G.gMainGameMode) === G.GM_GAMEOVER;
const room = (g: Game) => `${g.read8(G.gCurrentArea)}:${g.read8(G.gCurrentRoom)}`;
const samus = (g: Game) => ({ x: g.read16(G.gSamusData + G.SD_X), y: g.read16(G.gSamusData + G.SD_Y) });
const event = (g: Game, e: number) => (g.read8(G.gEventsTriggered + (e >> 3)) >> (e & 7)) & 1;
const kraid = (g: Game) => sprites(g).find((s) => s.id === G.PSPRITE_KRAID && !s.secondary);

type Pair = Awaited<ReturnType<typeof linkedPair>>;

/** A, at 1 energy below a Skree in Brinstar room 4, until its dive kills her. */
function skreeKillsA(p: Pair): void {
  warp(p.a.game, 0, 4, 0xff, () => p.step());
  p.a.game.write16(G.gEquipment + G.EQ_CUR_ENERGY, 1);
  for (let i = 0; i < 900 && !dying(p.a.game); i++) {
    placeSamus(p.a.game, 39);
    p.step();
  }
  assert.ok(dying(p.a.game), "a Skree's dive killed A");
}

/** Steps until `done` (or n frames); returns the frames taken, -1 if never. */
function until(p: Pair, done: () => boolean, n: number, each: () => void = () => {}): number {
  for (let i = 0; i < n; i++) {
    if (done()) return i;
    each();
    p.step();
  }
  return done() ? n : -1;
}

export const tests: Test[] = [
  {
    name: "a fall outside a boss fight: the death plays, then you get up beside your partner, full",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      warp(p.b.game, 0, 5, 0xff, () => p.step()); // B a room away, and away from its door
      const door = samus(p.b.game);
      p.run(150, 0, Key.Left);
      p.run(30);
      const bAt = samus(p.b.game);
      assert.ok(Math.abs(bAt.x - door.x) >= 128, `B walked from the door (${door.x} to ${bAt.x})`);
      skreeKillsA(p);
      let deathFrames = 0;
      const back = until(p, () => playing(p.a.game) && !dying(p.a.game), 900, () => {
        if (dying(p.a.game)) deathFrames++;
        assert.ok(!gameOver(p.a.game), "never the Game Over");
      });
      assert.ok(back > 0, "A got up");
      assert.ok(deathFrames > 100, `the death played out first (${deathFrames} frames)`);
      assert.equal(room(p.a.game), "0:5", "in B's room");
      const at = samus(p.a.game);
      assert.ok(Math.abs(at.x - bAt.x) <= 64 && Math.abs(at.y - bAt.y) <= 64, `beside B (${at.x},${at.y} vs ${bAt.x},${bAt.y})`);
      assert.equal(energy(p.a.game), maxEnergy(p.a.game), "with full energy");
      assert.ok(p.a.game.read8(G.gSamusData + G.SD_INVINCIBLE) > 0, "and a moment's invincibility");
      assert.equal(p.a.revive.stats.revived, 1);
      assert.equal(p.a.game.read8(G.COOP_STATE + G.COOP_STATE_REVIVES), 1);
      assert.match(p.a.notes.join(" "), /Back on your feet/);
      // And she plays on: the camera is hers, and she can move.
      p.run(60, 0x10 /* right */);
      assert.ok(playing(p.a.game), "playing");
      assert.notEqual(samus(p.a.game).x, at.x, "moving");
      // The death stopped the music: the room's own plays again.
      const track = p.a.game.read16(G.gCurrentRoomEntry + G.ROOM_ENTRY_MUSIC);
      assert.ok(track > 0 && p.a.game.read16(G.gMusicInfo + G.MUSIC_TRACK) === track, `the room's music (${track})`);
      assert.equal(p.a.game.read8(G.gTrackData0), p.b.game.read8(G.gTrackData0), "and it plays, as B's does");
      p.done();
    },
  },
  {
    name: "in a boss fight you stay down while your partner clutches it, and get up when the boss dies",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      warp(p.a.game, 1, 30, 0xff, () => p.step()); // Kraid: B is brought in (D35)
      until(p, () => playing(p.b.game) && room(p.b.game) === "1:30" && !p.a.together.held, 600);
      p.run(30);
      p.a.game.write16(G.gEquipment + G.EQ_CUR_ENERGY, 1);
      assert.ok(until(p, () => dying(p.a.game), 1800) >= 0, "Kraid killed A");
      // Down for 15 s: no Game Over, no revive, and B's Kraid fights on.
      const kx = kraid(p.b.game)!.y;
      let moved = false;
      for (let i = 0; i < 900; i++) {
        p.step();
        assert.ok(dying(p.a.game) && !gameOver(p.a.game), `A stays down (${i})`);
        if (kraid(p.b.game) && kraid(p.b.game)!.y !== kx) moved = true;
      }
      assert.ok(playing(p.b.game), "B fights on");
      assert.ok(kraid(p.b.game), "Kraid is alive in B's game");
      assert.ok(moved || p.b.game.read16(G.gSubGameMode1) === G.SUB_GAME_MODE_PLAYING, "and moving");
      assert.match(p.a.notes.join(" "), /has to finish the boss/);
      assert.match(p.b.notes.join(" "), /A is down: it's up to you/);
      assert.equal(p.a.revive.stats.revived, 0);
      // B kills Kraid; when its death is over, A gets up beside B, and Kraid stays dead for A too.
      const k = kraid(p.b.game)!;
      p.b.game.write16(G.gEquipment + G.EQ_CUR_ENERGY, maxEnergy(p.b.game));
      const at = G.gSpriteData + k.slot * G.SPRITE_SIZE;
      p.b.game.write16(at + G.SP_HEALTH, 0);
      p.b.game.write8(at + G.SP_PROPS, p.b.game.read8(at + G.SP_PROPS) | G.SP_PROPS_DESTROYED);
      p.b.game.write8(at + G.SP_POSE, G.SPRITE_POSE_DESTROYED);
      const up = until(p, () => playing(p.a.game) && !dying(p.a.game), 3600, () => {
        assert.ok(!gameOver(p.a.game), "never the Game Over");
        p.b.game.write16(G.gEquipment + G.EQ_CUR_ENERGY, maxEnergy(p.b.game)); // B survives the death throes
      });
      assert.ok(up > 0, "A got up once Kraid was dead");
      assert.equal(event(p.b.game, G.EVENT_KRAID_KILLED), 1, "B killed Kraid");
      assert.equal(event(p.a.game, G.EVENT_KRAID_KILLED), 1, "and it counts for A");
      assert.equal(room(p.a.game), "1:30", "A is in Kraid's room");
      p.run(30);
      assert.ok(!kraid(p.a.game), "with no Kraid in it");
      assert.equal(p.a.revive.stats.revived, 1);
      p.done();
    },
  },
  {
    name: "both down: the game's own Game Over in both games",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      warp(p.a.game, 1, 30, 0xff, () => p.step());
      until(p, () => playing(p.b.game) && room(p.b.game) === "1:30" && !p.a.together.held, 600);
      p.run(30);
      p.a.game.write16(G.gEquipment + G.EQ_CUR_ENERGY, 1);
      assert.ok(until(p, () => dying(p.a.game), 1800) >= 0, "Kraid killed A");
      p.run(300);
      assert.ok(dying(p.a.game), "A is down, held");
      p.b.game.write16(G.gEquipment + G.EQ_CUR_ENERGY, 1);
      assert.ok(until(p, () => gameOver(p.a.game) && gameOver(p.b.game), 2400) >= 0, "both Game Overs");
      assert.match(p.a.notes.join(" "), /both down/);
      p.done();
    },
  },
  {
    name: "Revive at partner off: you stay down until your partner falls too",
    async run() {
      needRom();
      const p = await linkedPair({ ...defaults(), revive: 0 });
      p.run(5);
      warp(p.b.game, 0, 5, 0xff, () => p.step());
      skreeKillsA(p);
      for (let i = 0; i < 900; i++) {
        p.step();
        assert.ok(dying(p.a.game) && !gameOver(p.a.game), `A stays down (${i})`);
      }
      assert.equal(p.a.revive.stats.revived, 0);
      assert.equal(room(p.a.game), "0:4");
      p.done();
    },
  },
  {
    name: "alone, a fall is the game's own Game Over",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      p.a.link = null;
      p.b.link = null;
      skreeKillsA(p);
      assert.ok(until(p, () => gameOver(p.a.game), 900) >= 0, "Game Over");
      p.done();
    },
  },
];
