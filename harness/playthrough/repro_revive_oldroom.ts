// Repro: getting up after the Game Over screen shows the room you fell in, lit, for a few frames
// before your partner's (module/revive.c CoopLeaveDownScreen loads it first). It happens without a
// boss too: B only has to be out of play (mid-door, paused) a second after A's death ends.
//   node harness/playthrough/repro_revive_oldroom.ts      exits 1 while it's there
import { linkedPair, warp, playing, brightness, G, Key, type Game } from "../lib.ts";
const room = (g: Game) => `${g.read8(G.gCurrentArea)}:${g.read8(G.gCurrentRoom)}`;
let bad = false;
for (const pause of [false, true]) {
  const p = await linkedPair(), A = p.a.game, B = p.b.game;
  warp(B, 0, 4, 0xff, () => p.step());
  warp(A, 1, 5, 0xff, () => p.step());
  A.write16(G.gEquipment + G.EQ_CUR_ENERGY, 1); // set-up: over the acid
  A.write16(G.gSamusData + G.SD_X, 13 * 64 + 32); A.write16(G.gSamusData + G.SD_Y, 20 * 64 - 1);
  for (let i = 0; i < 200 && A.read16(G.gSubGameMode1) !== G.SUB_GAME_MODE_DYING; i++) p.step();
  let lit = 0, top = 0, over = false;
  const r0 = A.read8(G.COOP_STATE + G.COOP_STATE_REVIVES);
  for (let i = 0; i < 1500 && !(A.read8(G.COOP_STATE + G.COOP_STATE_REVIVES) > r0 && playing(A)); i++) {
    p.step(0, pause && ((i > 60 && i < 64) || (i > 700 && i < 704)) ? Key.Start : 0);
    over ||= A.read16(G.gMainGameMode) === G.GM_GAMEOVER;
    if (over && A.read16(G.gMainGameMode) === G.GM_INGAME && room(A) === "1:5" && brightness(A) > 8) { lit++; top = Math.max(top, brightness(A)); }
  }
  console.log(`${pause ? "B paused as A fell, back later" : "control: B in play"}: A up in ${room(A)}${over ? ", past the Game Over screen" : ""}; the room she fell in lit for ${lit} frames (brightness up to ${top | 0})`);
  bad ||= lit > 0;
  p.done();
}
console.log(bad ? "BUG: the old room should never show" : "ok");
process.exit(bad ? 1 : 0);
