// Escapes together (D46, docs/design/escapes.md), in real games: one timer for both, the
// first aboard waits in the ship for the other, and if time runs out, both fail.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, G, Key, sprites, type Game } from "../lib.ts";
import { setEvent, event } from "../fight.ts";
import { readEscape } from "../../web/src/link/escape.ts";

type Pair = Awaited<ReturnType<typeof linkedPair>>;

/** The escape starts as Mother Brain's message starts it: its timer's particle. */
function startEscape(g: Game): void {
  for (let i = 0; i < G.PARTICLE_SLOTS; i++) {
    const at = G.gParticleEffects + i * G.PARTICLE_SIZE;
    if (g.read8(at + G.PARTICLE_STATUS) & 1) continue;
    g.write8(at + G.PARTICLE_EFFECT, G.PE_ESCAPE);
    g.write8(at + G.PARTICLE_STAGE, 0);
    g.write8(at + G.PARTICLE_STATUS, 1);
    return;
  }
  throw new Error("no free particle");
}
const left = (g: Game) => readEscape(g).left;
const gunship = (g: Game) => sprites(g).find((s) => s.id === G.PSPRITE_GUNSHIP && !s.secondary);
const state = (g: Game, off: number) => g.read16(G.COOP_STATE + off);

/** Both files after Mother Brain, both escaping. */
async function escaping(): Promise<Pair> {
  const p = await linkedPair();
  p.run(5);
  for (const g of [p.a.game, p.b.game]) setEvent(g, G.EVENT_MOTHER_BRAIN_KILLED);
  startEscape(p.a.game);
  startEscape(p.b.game);
  p.run(5);
  for (const g of [p.a.game, p.b.game]) assert.ok(readEscape(g).bits & G.COOP_ESCAPE_RUNNING, "escaping");
  return p;
}

/** To the gunship's room (Crateria's first, by its door 1: door 0 is the intro's landing). */
function toShip(p: Pair, g: Game): void {
  warp(g, 5, 0xff, 1, () => p.step());
  p.run(10);
  assert.equal(gunship(g)?.pose, 0xf, "the gunship waits for an escape");
}

/** Onto the gunship, as Samus drops onto it: she boards. */
function board(p: Pair, g: Game, keys: (k: number) => [number, number] = () => [0, 0]): void {
  const s = gunship(g)!;
  g.write16(G.gSamusData + G.SD_X, s.x * 64 + 6 * 64); // beside the ship, the camera on it first
  g.write16(G.gSamusData + G.SD_Y, s.y * 64 - 32);
  p.run(90, ...keys(0));
  for (let tries = 0; tries < 4 && !event(g, G.EVENT_ESCAPED_ZEBES); tries++) {
    g.write16(G.gSamusData + G.SD_X, s.x * 64);
    g.write16(G.gSamusData + G.SD_Y, s.y * 64 - 5 * 64);
    p.run(40, ...keys(0));
  }
  assert.ok(event(g, G.EVENT_ESCAPED_ZEBES), "aboard");
}

export const tests: Test[] = [
  {
    name: "one escape timer: a game behind takes the other's time, and a pause gives nobody time",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      const A = p.a.game, B = p.b.game;
      for (const g of [A, B]) setEvent(g, G.EVENT_MOTHER_BRAIN_KILLED);
      startEscape(A);
      p.run(180);
      startEscape(B); // three seconds later: alone, B would have three more
      p.run(30);
      assert.ok(left(B) < 12000 - 200, `B took A's time (${left(A)}, ${left(B)})`);
      assert.ok(Math.abs(left(B) - left(A)) <= 100, `one timer (${left(A)}, ${left(B)})`);
      assert.ok(state(B, G.COOP_STATE_ESCAPE_SYNCS) > 0 && state(A, G.COOP_STATE_ESCAPE_SYNCS) === 0, "B took A's, not the other way");
      // A pauses for five seconds: B's runs on, and A's catches up when A is back.
      p.run(4, Key.Start);
      p.run(300);
      p.run(4, Key.Start);
      for (let i = 0; i < 300 && A.read16(G.gMainGameMode) !== G.GM_INGAME; i++) p.step();
      p.run(60);
      assert.ok(Math.abs(left(B) - left(A)) <= 100, `still one timer after A's pause (${left(A)}, ${left(B)})`);
      p.done();
    },
  },
  {
    name: "out together: the first aboard waits in the ship, and both take off when the other boards",
    async run() {
      needRom();
      const p = await escaping();
      const A = p.a.game, B = p.b.game;
      toShip(p, A);
      board(p, A);
      p.run(300);
      assert.equal(gunship(A)?.pose, 0x13, "A's ship waits, closed");
      assert.ok(state(A, G.COOP_STATE_SHIP_WAITS) >= 200, `waited (${state(A, G.COOP_STATE_SHIP_WAITS)} frames)`);
      assert.ok(!event(B, G.EVENT_ESCAPED_ZEBES), "A's 'escaped' isn't B's: B is still inside");
      assert.ok(readEscape(B).bits & G.COOP_ESCAPE_RUNNING, "B's timer runs");
      toShip(p, B);
      board(p, B, (k) => [0, k]);
      let gone = -1;
      for (let f = 0; f < 600 && gone < 0; f++) {
        p.step();
        if (A.read16(G.gMainGameMode) !== G.GM_INGAME && B.read16(G.gMainGameMode) !== G.GM_INGAME) gone = f;
      }
      assert.ok(gone >= 0, "both take off and leave play");
      assert.equal(A.read16(G.gMainGameMode), G.GM_TOURIAN_ESCAPE);
      p.done();
    },
  },
  {
    name: "aboard, the partner is hidden: neither game draws the other under or over its own ship as they lift off (#55)",
    async run() {
      needRom();
      const p = await escaping();
      const A = p.a.game, B = p.b.game;
      toShip(p, A);
      toShip(p, B);
      const s = gunship(A)!;
      // Both stand beside the ship, B in A's view: the control, B is drawn there.
      for (const [g, dx] of [[A, 5], [B, 3]] as const) {
        g.write16(G.gSamusData + G.SD_X, s.x * 64 + dx * 64);
        g.write16(G.gSamusData + G.SD_Y, s.y * 64 - 32);
      }
      for (let f = 0; f < 400 && p.a.mailbox.partnerOamCount === 0; f++) p.step(); // the camera settles
      assert.ok(p.a.mailbox.partnerOamCount > 0, "A draws B beside the ship");
      board(p, A);
      assert.ok(p.b.mailbox.partnerOamCount > 0, "B draws A, sinking in through the hatch");
      board(p, B, (k) => [0, k]);
      // Inside with the hatch shut, each game hides its own Samus: the other's mustn't draw her.
      const shut = (g: Game) => g.read8(G.gSamusData + G.SD_POSE) === G.SPOSE_SAVING_LOADING_GAME && (gunship(g)?.pose ?? 0) >= 0x13;
      // (After the link's few frames: until the hatch's news arrives, she's in it, at the ship's foot.)
      const LINK = 4;
      const aboard = [0, 0], drawn = [0, 0], since = [0, 0];
      for (let f = 0; f < 600 && A.read16(G.gMainGameMode) === G.GM_INGAME && B.read16(G.gMainGameMode) === G.GM_INGAME; f++) {
        p.step();
        for (const [i, them, me] of [[0, B, p.a], [1, A, p.b]] as const) {
          since[i] = shut(them) ? since[i] + 1 : 0;
          if (since[i] <= LINK) continue;
          aboard[i]++;
          if (me.mailbox.partnerOamCount > 0) drawn[i]++;
        }
      }
      assert.ok(aboard[0] > 100 && aboard[1] > 100, `both were aboard a while (${aboard})`);
      assert.deepEqual(drawn, [0, 0], `frames A drew B, B drew A, while aboard: ${drawn} of ${aboard}`);
      p.done();
    },
  },
  {
    name: "time runs out for one, it runs out for both: the one waiting in the ship fails too",
    async run() {
      needRom();
      const p = await escaping();
      const A = p.a.game, B = p.b.game;
      toShip(p, A);
      board(p, A);
      p.run(30);
      // B is nowhere near: two seconds left.
      for (let i = 0; i < 6; i++) B.write8(G.gEscapeTimerDigits + i, [0, 0, 2, 0, 0, 0][i]);
      let failed = false;
      for (let f = 0; f < 240; f++) {
        p.step();
        if (B.read8(G.gCurrentEscapeStatus) === G.ESCAPE_STATUS_FAILED) failed = true;
      }
      assert.ok(failed, "B's escape failed");
      assert.equal(A.read8(G.COOP_STATE + G.COOP_STATE_ESCAPE_FAILED), 1, "and A's, aboard");
      let over = -1;
      for (let f = 0; f < 900 && over < 0; f++) {
        p.step();
        if (A.read16(G.gMainGameMode) === G.GM_GAMEOVER) over = f;
      }
      assert.ok(over >= 0, "A's game is over, as a failed escape's is");
      p.done();
    },
  },
  {
    name: "time runs out for one while the other is paused: the other's fails when they're back",
    async run() {
      needRom();
      const p = await escaping();
      const A = p.a.game, B = p.b.game;
      p.run(4, Key.Start); // A pauses
      p.run(60);
      for (let i = 0; i < 6; i++) B.write8(G.gEscapeTimerDigits + i, [0, 0, 2, 0, 0, 0][i]);
      let failed = false;
      for (let f = 0; f < 240; f++) {
        p.step();
        if (B.read8(G.gCurrentEscapeStatus) === G.ESCAPE_STATUS_FAILED) failed = true;
      }
      assert.ok(failed, "B's failed");
      assert.ok(left(A) > 1000, "A, paused, still has time on its clock");
      p.run(4, Key.Start);
      let aFailed = false;
      for (let f = 0; f < 600 && !aFailed; f++) {
        p.step();
        if (A.read8(G.gCurrentEscapeStatus) === G.ESCAPE_STATUS_FAILED) aFailed = true;
      }
      assert.ok(aFailed, "back in play, A's fails too");
      p.done();
    },
  },
  {
    name: "a partner gone (unheard 10 s): the ship stops waiting",
    async run() {
      needRom();
      const p = await escaping();
      const A = p.a.game;
      toShip(p, A);
      board(p, A);
      p.run(120);
      assert.equal(gunship(A)?.pose, 0x13, "waiting");
      p.la.close();
      p.lb.close();
      let off = -1;
      for (let f = 0; f < 1200 && off < 0; f++) {
        p.step();
        if (A.read16(G.gMainGameMode) !== G.GM_INGAME) off = f;
      }
      assert.ok(off > 300, `not at once (${off})`);
      assert.equal(A.read16(G.gMainGameMode), G.GM_TOURIAN_ESCAPE, "then off it goes");
      p.done();
    },
  },
  {
    name: "Chozodia's escape too: the escape ship waits, closed, for the partner to board theirs",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      const A = p.a.game, B = p.b.game;
      for (const g of [A, B]) for (const e of [G.EVENT_MOTHER_BRAIN_KILLED, G.EVENT_ESCAPED_ZEBES, G.EVENT_MECHA_RIDLEY_KILLED]) setEvent(g, e);
      startEscape(A);
      startEscape(B);
      p.run(5);
      const ship = (g: Game) => sprites(g).find((s) => s.id === G.PSPRITE_ESCAPE_SHIP && !s.secondary)!;
      /** Into its hangar (Chozodia's room 48), the ship open (as Samus walking up opens it), and onto its seat. */
      const boardShip = (g: Game) => {
        warp(g, 6, 48, 0xff, () => p.step());
        const s = ship(g);
        g.write16(G.gSamusData + G.SD_X, (s.x + 3) * 64);
        g.write16(G.gSamusData + G.SD_Y, (s.y - 0.02) * 64);
        p.run(60);
        const at = G.gSpriteData + ship(g).slot * G.SPRITE_SIZE;
        g.write8(at + G.SP_POSE, 0x22);
        g.write8(at + G.SP_SAMUS_COLLISION, G.SSC_CAN_STAND_ON_TOP);
        g.write16(G.gSamusData + G.SD_X, (s.x + 1.25) * 64);
        g.write16(G.gSamusData + G.SD_Y, (s.y - 1.5) * 64);
        p.run(60);
        assert.ok(event(g, G.EVENT_ESCAPED_CHOZODIA), "aboard");
      };
      boardShip(A);
      p.run(300);
      assert.equal(ship(A).pose, 0x25, "A's ship waits, closed");
      assert.equal(A.read16(G.gMainGameMode), G.GM_INGAME);
      assert.ok(state(A, G.COOP_STATE_SHIP_WAITS) >= 200);
      assert.ok(!event(B, G.EVENT_ESCAPED_CHOZODIA) && readEscape(B).bits & G.COOP_ESCAPE_RUNNING, "B is still escaping");
      boardShip(B);
      for (let f = 0; f < 600 && (A.read16(G.gMainGameMode) === G.GM_INGAME || B.read16(G.gMainGameMode) === G.GM_INGAME); f++) p.step();
      assert.ok(A.read16(G.gMainGameMode) !== G.GM_INGAME && B.read16(G.gMainGameMode) !== G.GM_INGAME, "both fly off");
      p.done();
    },
  },
  {
    name: "alone, the ship waits for nobody",
    async run() {
      needRom();
      const p = await linkedPair();
      p.la.close();
      p.lb.close();
      p.run(5);
      const A = p.a.game;
      setEvent(A, G.EVENT_MOTHER_BRAIN_KILLED);
      startEscape(A);
      toShip(p, A);
      board(p, A);
      for (let f = 0; f < 600 && A.read16(G.gMainGameMode) === G.GM_INGAME; f++) p.step();
      assert.equal(A.read16(G.gMainGameMode), G.GM_TOURIAN_ESCAPE, "off it goes");
      assert.equal(state(A, G.COOP_STATE_SHIP_WAITS), 0);
      p.done();
    },
  },
  {
    name: "after an aboard-ship failure, escapeFailed clears on a new session so a retry doesn't fail at once",
    async run() {
      needRom();
      const p = await linkedPair();
      const A = p.a.game;
      A.write8(G.COOP_STATE + G.COOP_STATE_ESCAPE_FAILED, 1);
      p.a.mailbox.command(G.COOP_CMD_SESSION);
      p.run(5);
      assert.equal(A.read8(G.COOP_STATE + G.COOP_STATE_ESCAPE_FAILED), 0, "COOP_CMD_SESSION cleared escapeFailed");
      p.done();
    },
  },
];
