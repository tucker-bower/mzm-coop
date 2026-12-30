// Repro: Deorem's fight runs at about half speed with two players. Counts the frames where a game's
// own frame counter doesn't move (lag), 900 frames of the fight, nobody pressing anything.
// Control: the same co-op ROM, one game alone. `node harness/playthrough/repro_deorem_lag.ts`
import { linkedPair, gameAt, warp, G } from "../lib.ts";
import { KITS, gear, pos, K, Lag, sprites, room, energy } from "./boss_ai.ts";
for (const [name, r, kit, ante, door] of [["1st place 0:12", 12, KITS.deorem1, 7, 21], ["2nd place 0:19", 19, KITS.deorem2, 16, 36]] as const) {
  const E = { ...kit, energy: 1299 };
  const solo = await gameAt();
  gear(solo, E); warp(solo, 0, r);
  for (let i = 0; i < 400 && pos(solo).x < 316; i++) solo.runFrame(K.Right);
  const l = new Lag([solo]);
  for (let i = 0; i < 900; i++) { solo.runFrame(0); l.tick(); }
  console.log(`${name} alone  : ${l.report()} sprites ${sprites(solo).length} energy ${energy(solo)}`);
  solo.destroy();
  const p = await linkedPair(); p.run(10);
  const A = p.a.game, B = p.b.game;
  for (const g of [A, B]) { gear(g, E); warp(g, 0, ante, door, () => p.step()); }
  warp(A, 0, r, 0xff, () => p.step());
  for (let i = 0; i < 900 && room(B) !== room(A); i++) p.step();
  p.run(60);
  for (let i = 0; i < 400 && pos(A).x < 316; i++) p.step(pos(A).x < 280 || pos(B).x > 262 ? K.Right : 0, pos(B).x < 292 ? K.Right : 0);
  const m = new Lag([A, B]);
  for (let i = 0; i < 900; i++) { p.step(); m.tick(); }
  console.log(`${name} co-op  : ${m.report()} sprites ${sprites(A).length} energy ${energy(A)}/${energy(B)}`);
  p.done();
}
process.exit(0);
