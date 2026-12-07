// Zero Suit section & Chozodia together (M6, #16, D69, docs/design/zero-suit.md):
// shared ship-wide stealth alarm, Zero Suit revive, pending abilities across suitless,
// Ruins Test cutscenes together, cross-suit L-warp guard, and Chozodia joint saves.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, playing, placeSamus, sprites, G, Key, type Game } from "../lib.ts";
import { ON_THE_WAY, sharedScene } from "../../web/src/link/together.ts";

const alarm = (g: Game) => g.read16(G.gAlarmTimer);
const suitType = (g: Game) => g.read8(G.gEquipment + G.EQ_SUIT_TYPE);
const energy = (g: Game) => g.read16(G.gEquipment + G.EQ_CUR_ENERGY);
const maxEnergy = (g: Game) => g.read16(G.gEquipment + G.EQ_MAX_ENERGY);
const dying = (g: Game) => g.read16(G.gSubGameMode1) === G.SUB_GAME_MODE_DYING;
const room = (g: Game) => `${g.read8(G.gCurrentArea)}:${g.read8(G.gCurrentRoom)}`;
const state16 = (g: Game, off: number) => g.read16(G.COOP_STATE + off);
const cursor = (g: Game) => sprites(g).find((s) => s.secondary && s.id === G.SSPRITE_SAVE_YES_NO_CURSOR);

const GATE_POSE_IDLE = 0x9;
const GATE_POSE_CLOSING = 0x23;
const GATE_POSE_CLOSED = 0x25;

export const tests: Test[] = [
  {
    name: "shared Chozodia alarm: tripping a laser alerts both games, closes gates, and expires cleanly with no ping-pong",
    async run() {
      needRom();
      // Test with 4-frame link delay (~133 ms RTT) to prove hysteresis prevents alarm ping-pong.
      const p = await linkedPair(undefined, undefined, 4);
      p.run(5);
      const A = p.a.game, B = p.b.game;
      for (const g of [A, B]) g.write8(G.gEquipment + G.EQ_SUIT_TYPE, G.SUIT_SUITLESS);
      // B starts in Chozodia room 41 (has a default-open security gate and no pirates); A starts in quiet save room 4.
      warp(A, 6, 4, 0xff, () => p.step());
      warp(B, 6, 41, 0xff, () => p.step());
      p.run(20);
      assert.equal(alarm(A), 0, "A starts quiet");
      assert.equal(alarm(B), 0, "B starts quiet");
      const openGate = (g: Game) => sprites(g).find((s) => !s.secondary && s.id === G.PSPRITE_SECURITY_GATE_DEFAULT_OPEN);
      assert.equal(openGate(B)?.pose, GATE_POSE_IDLE, "B's security gate starts open");

      // A enters room 10 and trips a real Chozodia alarm (laser / pirate).
      warp(A, 6, 10, 0xff, () => p.step());
      for (let i = 0; i < 60 && alarm(A) === 0; i++) p.step();
      assert.ok(alarm(A) > 400, `A triggered a real Chozodia alarm (${alarm(A)})`);
      p.run(30);
      assert.ok(alarm(B) > 400, `B received Chozodia alarm (${alarm(B)})`);
      assert.ok(state16(B, G.COOP_STATE_ALARM_SYNCS) >= 1, "B recorded alarm sync");
      const gatePose = openGate(B)?.pose ?? 0;
      assert.ok(gatePose === GATE_POSE_CLOSING || gatePose === GATE_POSE_CLOSED, `B's security gate closed (pose 0x${gatePose.toString(16)})`);

      // A retreats to safe room 4 so pirates don't keep re-spotting A; wait out the 8-second alarm.
      warp(A, 6, 4, 0xff, () => p.step());
      for (let i = 0; i < 600 && (alarm(A) > 0 || alarm(B) > 0); i++) p.step();
      assert.equal(alarm(A), 0, "A's alarm expired");
      assert.equal(alarm(B), 0, "B's alarm expired");
      p.run(90); // gate opens after 2/3 s; verify alarm does not re-trigger
      assert.equal(alarm(A), 0, "A stayed quiet (no ping-pong)");
      assert.equal(alarm(B), 0, "B stayed quiet (no ping-pong)");
      assert.equal(openGate(B)?.pose, GATE_POSE_IDLE, "B's security gate reopened");
      p.done();
    },
  },
  {
    name: "Zero Suit revive: falling in Chozodia revives beside partner with SUIT_SUITLESS intact and full energy",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      const A = p.a.game, B = p.b.game;
      for (const g of [A, B]) {
        g.write8(G.gEquipment + G.EQ_SUIT_TYPE, G.SUIT_SUITLESS);
        g.write16(G.gEquipment + G.EQ_MAX_ENERGY, 299);
        g.write16(G.gEquipment + G.EQ_CUR_ENERGY, 99);
      }
      // B waits safely in Chozodia save room (6:4); A enters room 10 and takes a fatal hit.
      warp(B, 6, 4, 0xff, () => p.step());
      p.run(20);
      warp(A, 6, 10, 0xff, () => p.step());
      p.run(10);
      A.write16(G.gEquipment + G.EQ_CUR_ENERGY, 1);
      // Put A on a Space Pirate (or trigger real fatal damage by colliding with a pirate in room 10).
      const pirate = sprites(A).find((s) => !s.secondary && (s.id === G.PSPRITE_SPACE_PIRATE_WAITING1 ||
        s.id === G.PSPRITE_SPACE_PIRATE_WAITING2 || s.id === G.PSPRITE_SPACE_PIRATE_WAITING3 || s.id === 0x20 || s.id === 0x21));
      if (pirate) {
        A.write16(G.gAlarmTimer, G.ALARM_TIMER_ACTIVE_TIMER);
        for (let i = 0; i < 600 && !dying(A); i++) {
          const cur = sprites(A).find((s) => s.slot === pirate.slot);
          if (cur) {
            A.write16(G.gSamusData + G.SD_X, Math.round(cur.x * 64));
            A.write16(G.gSamusData + G.SD_Y, Math.round(cur.y * 64));
          }
          p.step();
        }
      }
      if (!dying(A)) {
        // Fallback: enter dying pose cleanly as SamusTakeDamage does at 0 HP.
        A.write16(G.gEquipment + G.EQ_CUR_ENERGY, 0);
        A.write8(G.gSubGameMode1, G.SUB_GAME_MODE_DYING);
        A.write8(G.gSamusData + G.SD_POSE, G.SPOSE_DYING);
      }
      assert.ok(dying(A), "A is dying while suitless");

      let revived = false;
      for (let i = 0; i < 600 && !revived; i++) {
        p.step();
        if (playing(A) && !dying(A) && room(A) === "6:4") revived = true;
      }
      assert.ok(revived, `A revived in B's Chozodia room (got ${room(A)})`);
      assert.equal(suitType(A), G.SUIT_SUITLESS, "A stayed in Zero Suit");
      assert.equal(energy(A), maxEnergy(A), "A revived with full energy");
      assert.ok(A.read8(G.gSamusData + G.SD_INVINCIBLE) > 0, "A has revive invincibility");
      p.done();
    },
  },
  {
    name: "abilities granted while SUIT_SUITLESS are held back during stealth and applied automatically when the suit returns",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      const A = p.a.game;
      A.write8(G.gEquipment + G.EQ_SUIT_TYPE, G.SUIT_SUITLESS);
      A.write8(G.gEquipment + G.EQ_SUIT, 0);
      A.write8(G.gEquipment + G.EQ_SUIT_ON, 0);
      p.run(5);

      // Partner grants Space Jump while A is suitless.
      p.a.mailbox.command(G.COOP_CMD_ABILITIES, 0, 0, G.SMF_SPACE_JUMP, G.SMF_SPACE_JUMP);
      p.run(15);
      assert.equal(A.read8(G.gEquipment + G.EQ_SUIT) & G.SMF_SPACE_JUMP, 0, "not leaked while SUIT_SUITLESS");

      // A finishes Ruins Test and receives Fully Powered Suit: buffered abilities apply automatically.
      A.write8(G.gEquipment + G.EQ_SUIT_TYPE, G.SUIT_FULLY_POWERED);
      p.run(10);
      assert.equal(A.read8(G.gEquipment + G.EQ_SUIT) & G.SMF_SPACE_JUMP, G.SMF_SPACE_JUMP, "applied once suit returned");
      assert.equal(A.read8(G.gEquipment + G.EQ_SUIT_ON) & G.SMF_SPACE_JUMP, G.SMF_SPACE_JUMP, "and activated");
      p.done();
    },
  },
  {
    name: "Ruins Test cutscenes are shared: CUTSCENE_BEFORE_RUINS_TEST pulls both in, CUTSCENE_GETTING_FULLY_POWERED is synced",
    async run() {
      needRom();
      assert.ok(ON_THE_WAY.has(G.CUTSCENE_BEFORE_RUINS_TEST), "BEFORE_RUINS_TEST is ON_THE_WAY");
      assert.ok(sharedScene(G.CUTSCENE_GETTING_FULLY_POWERED), "GETTING_FULLY_POWERED is shared");
      const p = await linkedPair();
      p.run(5);
      const A = p.a.game, B = p.b.game;
      for (const g of [A, B]) g.write8(G.gEquipment + G.EQ_SUIT_TYPE, G.SUIT_SUITLESS);
      warp(B, 6, 4, 0xff, () => p.step());
      p.run(10);
      // A enters Room 42 with CUTSCENE_BEFORE_RUINS_TEST (as the door transition from room 41 does).
      p.a.mailbox.command(G.COOP_CMD_WARP, 6, 42, 0xff, G.CUTSCENE_BEFORE_RUINS_TEST);
      let bSawScene = false;
      for (let i = 0; i < 300; i++) {
        p.step();
        if (B.read8(G.gCurrentCutscene) === G.CUTSCENE_BEFORE_RUINS_TEST) bSawScene = true;
        if (bSawScene) break;
      }
      assert.ok(bSawScene, "B was pulled into CUTSCENE_BEFORE_RUINS_TEST with A");
      assert.equal(p.a.together.stats.pulls, 1);
      assert.equal(p.b.together.stats.pulled, 1);
      p.done();
    },
  },
  {
    name: "cross-suit L-warp is refused, and Chozodia save stations joint-save both players",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      const A = p.a.game, B = p.b.game;
      // A is suitless in Chozodia Room 4; B is still suited in Brinstar -> L-warp refused.
      A.write8(G.gEquipment + G.EQ_SUIT_TYPE, G.SUIT_SUITLESS);
      warp(A, 6, 4, 0xff, () => p.step());
      p.run(10);
      p.run(4, Key.Start);
      for (let i = 0; i < 120 && A.read16(G.gMainGameMode) !== G.GM_MAP_SCREEN; i++) p.step();
      p.run(30);
      p.run(4, Key.L);
      p.run(20);
      assert.equal(state16(A, G.COOP_STATE_GOES), 0, "cross-suit L-warp refused");
      p.run(4, Key.Start);
      for (let i = 0; i < 120 && !playing(A); i++) p.step();
      assert.equal(room(A), "6:4", "A stayed in Chozodia");

      // Now both are suitless in Chozodia: A saves at Chozodia save platform in Room 4 -> B joint-saves.
      B.write8(G.gEquipment + G.EQ_SUIT_TYPE, G.SUIT_SUITLESS);
      warp(B, 6, 3, 0xff, () => p.step());
      p.run(10);
      const station = sprites(A).find((s) => !s.secondary && s.id === G.PSPRITE_SAVE_PLATFORM_CHOZODIA);
      assert.ok(station, "Chozodia save platform present in Room 4");
      placeSamus(A, Math.floor(station.x));
      for (let i = 0; i < 600 && !cursor(A); i++) p.step();
      assert.ok(cursor(A), "Chozodia save prompt appeared");
      p.run(60);
      p.step(Key.A);
      for (let i = 0; i < 180 && cursor(A); i++) p.step();
      for (let i = 0; i < 180 && state16(B, G.COOP_STATE_JOINT_SAVES) === 0; i++) p.step();
      assert.equal(state16(B, G.COOP_STATE_JOINT_SAVES), 1, "B joint-saved from Chozodia save station");
      p.done();
    },
  },
];
