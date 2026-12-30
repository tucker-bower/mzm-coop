// Repro: with "Share tanks" off ("you each find your own"), a tank A takes with B in the room is
// gone from B's room too: the shared room blocks (room_blocks.ts) pass its emptied cell on.
//   node harness/playthrough/repro_tankoff.ts     exits 1 while the bug is there
import { linkedPair, warp, equip, playing, G, Key, type Game } from "../lib.ts";
import { defaults } from "../../web/src/settings.ts";
import { clipAt } from "./sys_lib.ts";
const T = { area: 0, room: 1, x: 13, y: 7 }; // a missile tank in Brinstar
const there = (g: Game) => clipAt(g, T.x, T.y) === G.CLIP_BEHAVIOR_MISSILE_TANK;
let bad = false;
for (const how of ["B in the room as A takes it", "B comes in after, A still there", "control: B comes in after, A gone"]) {
  const p = await linkedPair({ ...defaults(), shareTanks: 0 });
  const A = p.a.game, B = p.b.game, late = !how.startsWith("B in");
  warp(A, T.area, T.room, 0xff, () => p.step());
  warp(B, 0, late ? 4 : T.room, 0xff, () => p.step());
  p.run(30);
  A.write16(G.gSamusData + G.SD_X, T.x * 64 + 32); // set-up: at the tank; the game's own touch takes it
  A.write16(G.gSamusData + G.SD_Y, (T.y + 1) * 64 - 1);
  for (let i = 0; i < 800 && (i < 60 || A.read16(G.gPreventMovementTimer)); i++) p.step(i > 100 && i % 30 < 3 ? Key.A : 0);
  for (let i = 0, calm = 0; i < 900 && calm < 30; i++) { // a first missile tank opens the status screen: closed as a player would
    calm = playing(A) ? calm + 1 : 0;
    p.step(!calm && i % 24 < 3 ? Key.A : 0);
  }
  if (how.startsWith("control")) warp(A, 0, 4, 0xff, () => p.step());
  if (late) warp(B, T.area, T.room, 0xff, () => p.step());
  p.run(120);
  const ok = there(B) && equip(A).maxMissiles === 5 && equip(B).maxMissiles === 0;
  bad ||= !ok;
  console.log(`${how}: the tank is ${there(B) ? "in" : "GONE from"} B's room (max missiles A ${equip(A).maxMissiles}, B ${equip(B).maxMissiles})`);
  p.done();
}
console.log(bad ? "BUG: B's tank should be there every time" : "ok");
process.exit(bad ? 1 : 0);
