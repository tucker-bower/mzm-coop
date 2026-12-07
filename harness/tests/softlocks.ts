// Two-player soft-lock audit tests (M6, #17, docs/design/softlock-audit.md):
// elevator L-warp guard, ungrounded morph-tunnel L-warp guard, Imago asymmetric Super Missiles,
// simultaneous save stations, dying partner when a shared cutscene starts, and revive during escape.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, playing, placeSamus, sprites, G, Key, type Game } from "../lib.ts";
import { event, setEvent, kill, inFight } from "../fight.ts";
import { readEscape } from "../../web/src/link/escape.ts";
import { defaults } from "../../web/src/settings.ts";

const room = (g: Game) => `${g.read8(G.gCurrentArea)}:${g.read8(G.gCurrentRoom)}`;
const state16 = (g: Game, off: number) => g.read16(G.COOP_STATE + off);
const cursor = (g: Game) => sprites(g).find((s) => s.secondary && s.id === G.SSPRITE_SAVE_YES_NO_CURSOR);
const dying = (g: Game) => g.read16(G.gSubGameMode1) === G.SUB_GAME_MODE_DYING;

function closeMap(p: Awaited<ReturnType<typeof linkedPair>>, g: Game): void {
  p.run(4, Key.Start);
  for (let i = 0; i < 120 && !playing(g); i++) p.step();
}

export const tests: Test[] = [
  {
    name: "L-warp is refused while partner is on an elevator or in an ungrounded morph tunnel, then succeeds once grounded",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      const A = p.a.game, B = p.b.game;
      warp(B, 0, 5, 0xff, () => p.step());
      p.run(10);

      // 1. Partner riding an elevator -> L-warp refused so A never lands mid-shaft.
      p.run(4, Key.Start);
      for (let i = 0; i < 120 && A.read16(G.gMainGameMode) !== G.GM_MAP_SCREEN; i++) p.step();
      p.run(20);
      for (let i = 0; i < 10; i++) {
        B.write8(G.gSamusData + G.SD_POSE, G.SPOSE_USING_AN_ELEVATOR);
        p.step(i === 4 ? Key.L : 0);
      }
      p.run(15);
      assert.equal(state16(A, G.COOP_STATE_GOES), 0, "L-warp refused while partner is on an elevator");
      closeMap(p, A);
      assert.equal(room(A), "0:0", "A stayed in Brinstar 0:0");

      // 2. Partner enters a brand-new room morphed (groundKnown == FALSE) -> L-warp refused.
      warp(B, 0, 34, 0xff, () => {
        B.write8(G.gSamusData + G.SD_POSE, G.SPOSE_MORPH_BALL);
        p.step();
      });
      p.run(4, Key.Start);
      for (let i = 0; i < 120 && A.read16(G.gMainGameMode) !== G.GM_MAP_SCREEN; i++) {
        B.write8(G.gSamusData + G.SD_POSE, G.SPOSE_MORPH_BALL);
        p.step();
      }
      for (let i = 0; i < 30; i++) {
        B.write8(G.gSamusData + G.SD_POSE, G.SPOSE_MORPH_BALL);
        p.step(i === 24 ? Key.L : 0);
      }
      assert.equal(state16(A, G.COOP_STATE_GOES), 0, "L-warp refused while partner is morphed with no known standing spot");
      // Once partner stands up, L-warp succeeds cleanly!
      B.write8(G.gSamusData + G.SD_POSE, G.SPOSE_STANDING);
      p.run(10);
      p.run(4, Key.L);
      for (let i = 0; i < 240 && room(A) !== "0:34"; i++) p.step();
      assert.equal(room(A), "0:34", "A warped cleanly once B stood up");
      assert.equal(state16(A, G.COOP_STATE_GOES), 1);
      p.done();
    },
  },
  {
    name: "Imago doors unlock for guest even with asymmetric Super Missile capacity (shareTanks off)",
    async run() {
      needRom();
      const { auth, guest, step, done, slot } = await inFight({
        name: "Imago", area: 3, room: 19, id: G.PSPRITE_IMAGO, secondary: false,
        start: { keys: Key.Left, frames: 420 },
      }, { ...defaults(), shareTanks: 0 });
      const AG = auth.game, BG = guest.game;
      // Authority entered with 4 Super Missiles, guest entered with 0 (possible with shareTanks off).
      AG.write16(G.gEquipment + G.EQ_MAX_SUPERS, 4);
      AG.write8(G.gSubSpriteData1 + G.SSD_WORK4, 4); // authority's starting super count
      BG.write16(G.gEquipment + G.EQ_MAX_SUPERS, 0);
      BG.write8(G.gSubSpriteData1 + G.SSD_WORK4, 0); // guest's starting super count
      for (let i = 0; i < 10; i++) step();
      assert.equal(BG.read8(G.gSubSpriteData1 + G.SSD_WORK4), 0, "guest kept its own starting super count");

      kill(BG, slot);
      for (let i = 0; i < 900 && (sprites(AG).find((s) => !s.secondary && s.id === G.PSPRITE_IMAGO)?.pose ?? 0) < 0x45; i++) {
        for (const g of [AG, BG]) g.write16(G.gEquipment + G.EQ_CUR_ENERGY, 999);
        step();
      }
      // Guest picks up its own Super Missile tank (0 -> 2, STILL < authority's 4!).
      BG.write16(G.gEquipment + G.EQ_MAX_SUPERS, 2);
      for (let i = 0; i < 180 && !event(BG, G.EVENT_IMAGO_KILLED); i++) step();
      assert.ok(event(BG, G.EVENT_IMAGO_KILLED), "guest's Imago doors unlocked at 2 supers (not locked waiting for > 4)");
      done();
    },
  },
  {
    name: "both players saving at save stations at the exact same time completes cleanly without softlocking",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      const A = p.a.game, B = p.b.game;
      warp(A, 0, 34, 0xff, () => p.step());
      warp(B, 0, 34, 0xff, () => p.step());
      placeSamus(A, 10);
      placeSamus(B, 10);
      for (let i = 0; i < 600 && !(cursor(A) && cursor(B)); i++) p.step();
      assert.ok(cursor(A) && cursor(B), "both save prompts open");
      p.run(60);
      // Both press A on the EXACT same frame!
      p.step(Key.A, Key.A);
      for (let i = 0; i < 300 && (cursor(A) || cursor(B)); i++) p.step();
      for (let i = 0; i < 300 && (state16(A, G.COOP_STATE_JOINT_SAVES) === 0 || state16(B, G.COOP_STATE_JOINT_SAVES) === 0); i++) p.step();
      assert.equal(state16(A, G.COOP_STATE_JOINT_SAVES), 1, "A completed deferred joint save");
      assert.equal(state16(B, G.COOP_STATE_JOINT_SAVES), 1, "B completed deferred joint save");
      // Wait for the save tube + "Save complete" banner to finish and release both Samuses.
      for (let i = 0; i < 600; i++) {
        p.step(i % 20 === 0 ? Key.A : 0, i % 20 === 0 ? Key.A : 0);
        if (i > 200 && A.read8(G.gSamusData + G.SD_POSE) !== 44 && B.read8(G.gSamusData + G.SD_POSE) !== 44) break;
      }
      p.run(30);
      const xA = A.read16(G.gSamusData + G.SD_X), xB = B.read16(G.gSamusData + G.SD_X);
      p.run(30, Key.Right, Key.Left);
      assert.ok(playing(A) && playing(B), "both back in play");
      assert.notEqual(A.read16(G.gSamusData + G.SD_X), xA, "A moves freely");
      assert.notEqual(B.read16(G.gSamusData + G.SD_X), xB, "B moves freely");
      p.done();
    },
  },
  {
    name: "a player down when a shared cutscene starts does not hang the living player",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      const A = p.a.game, B = p.b.game;
      // Put B into dying state.
      B.write16(G.gEquipment + G.EQ_CUR_ENERGY, 0);
      B.write8(G.gSubGameMode1, G.SUB_GAME_MODE_DYING);
      B.write8(G.gSamusData + G.SD_POSE, G.SPOSE_DYING);
      p.run(5);
      assert.ok(dying(B), "B is dying");

      // A triggers an ON_THE_WAY shared cutscene (CUTSCENE_KRAID_RISING).
      p.a.mailbox.command(G.COOP_CMD_WARP, 1, 30, 0xff, G.CUTSCENE_KRAID_RISING);
      let refused = false;
      for (let i = 0; i < 120; i++) {
        p.step();
        if (p.b.together.stats.refused >= 1) { refused = true; break; }
      }
      assert.ok(refused, "dying B refused the pull immediately");
      assert.equal(p.a.together.held, false, "living A is not held waiting for dying B");
      p.done();
    },
  },
  {
    name: "dying during an escape revives beside partner with the escape timer still running",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      const A = p.a.game, B = p.b.game;
      for (const g of [A, B]) {
        setEvent(g, G.EVENT_MOTHER_BRAIN_KILLED);
        for (let i = 0; i < G.PARTICLE_SLOTS; i++) {
          const at = G.gParticleEffects + i * G.PARTICLE_SIZE;
          if (g.read8(at + G.PARTICLE_STATUS) & 1) continue;
          g.write8(at + G.PARTICLE_EFFECT, G.PE_ESCAPE);
          g.write8(at + G.PARTICLE_STAGE, 0);
          g.write8(at + G.PARTICLE_STATUS, 1);
          break;
        }
      }
      p.run(10);
      assert.ok((readEscape(A).bits & G.COOP_ESCAPE_RUNNING) && (readEscape(B).bits & G.COOP_ESCAPE_RUNNING), "both escaping");
      warp(B, 5, 0, 1, () => p.step()); // B in Crateria gunship room
      p.run(10);

      // A dies during the escape -> revives beside B in 5:0 with escape still running!
      A.write16(G.gEquipment + G.EQ_CUR_ENERGY, 0);
      A.write8(G.gSubGameMode1, G.SUB_GAME_MODE_DYING);
      A.write8(G.gSamusData + G.SD_POSE, G.SPOSE_DYING);
      let revived = false;
      for (let i = 0; i < 600 && !revived; i++) {
        p.step();
        if (playing(A) && !dying(A) && room(A) === "5:0") revived = true;
      }
      assert.ok(revived, "A revived beside B during escape");
      assert.ok((readEscape(A).bits & G.COOP_ESCAPE_RUNNING) !== 0, "A's escape timer is still running after revive");
      p.done();
    },
  },
];
