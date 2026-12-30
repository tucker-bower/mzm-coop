// Repro: A falls while B rides an elevator; if B is just coming into the next area as A gets up,
// A is put beside B at the top of the shaft, on the way back out, and bounces between the two
// areas instead of standing anywhere.   node harness/playthrough/repro_revive_elevator.ts [t ...]
// (t: B sets off t frames after A's fall.) Exits 1 while the bug is there.
import { linkedPair, warp, playing, G, Key, type Game } from "../lib.ts";
const room = (g: Game) => `${g.read8(G.gCurrentArea)}:${g.read8(G.gCurrentRoom)}`;
const pose = (g: Game) => g.read8(G.gSamusData + G.SD_POSE);
const y = (g: Game) => g.read16(G.gSamusData + G.SD_Y) / 4;
const place = (g: Game, bx: number, by: number) => { g.write16(G.gSamusData + G.SD_X, bx * 64 + 32); g.write16(G.gSamusData + G.SD_Y, (by + 1) * 64 - 1); };
const ts = process.argv.slice(2).map(Number);
// A's player tries to get out (after 600 frames of it): nothing, then holding a side, Down, jumping.
const TRY: [string, (i: number) => number][] = [["no buttons", () => 0], ["Left", () => Key.Left], ["Right+jump", (i) => Key.Right | (i % 40 < 20 ? Key.A : 0)], ["Down", () => Key.Down]];
let bad = 0;
for (const [t, how] of (ts.length ? ts : [60, 70, 80, 90, 100]).flatMap((t) => (t === 80 ? TRY : TRY.slice(0, 1)).map((h) => [t, h] as const))) {
  const p = await linkedPair(), A = p.a.game, B = p.b.game;
  warp(B, 0, 8, 0xff, () => p.step()); place(B, 9, 9); // set-up: B on Brinstar's elevator to Kraid
  warp(A, 1, 5, 0xff, () => p.step()); // set-up: A over the acid with 1 energy
  A.write16(G.gEquipment + G.EQ_CUR_ENERGY, 1);
  place(A, 13, 19);
  for (let i = 0; i < 200 && A.read16(G.gSubGameMode1) !== G.SUB_GAME_MODE_DYING; i++) p.step();
  const up0 = A.read8(G.COOP_STATE + G.COOP_STATE_REVIVES);
  let i = 0, upAt = -1, spot = "", rooms: string[] = [], bEnd = "";
  for (; i < 2400; i++) {
    p.step(upAt >= 0 && i > upAt + 600 ? how[1](i) : 0, i >= t && room(B) === "0:8" && pose(B) !== G.SPOSE_USING_AN_ELEVATOR ? Key.Down : 0);
    if (upAt < 0 && A.read8(G.COOP_STATE + G.COOP_STATE_REVIVES) > up0 && playing(A)) { upAt = i; spot = `${room(A)} y ${y(A)}, B ${room(B)} y ${y(B)}`; }
    if (upAt >= 0 && rooms.at(-1) !== room(A)) rooms.push(room(A));
    bEnd = room(B);
  }
  const looped = rooms.length > 3;
  if (looped) bad++;
  console.log(`t ${t}: A up after ${upAt} frames in ${spot}; then A's rooms (${how[0]}): ${rooms.slice(0, 8).join(" ")}${rooms.length > 8 ? ` ... (${rooms.length} in ${2400 - upAt} frames)` : ""}; ends A ${room(A)} pose ${pose(A)}, B ${bEnd}`);
  p.done();
}
console.log(bad ? `BUG in ${bad} of the timings` : "ok");
process.exit(bad ? 1 : 0);
