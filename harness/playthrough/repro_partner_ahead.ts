// Repro: when a player's game slows down (lag), the other game's copy of them keeps full speed, so
// they're drawn ahead of where they are, then pulled back. A runs back and forth in 0:12; how far
// from A's real place does B draw A? Set-up: both by Deorem's place. Buttons only after that.
// Control: the same run before Deorem comes out (no missiles, so it never does): no lag.
//   node harness/playthrough/repro_partner_ahead.ts
import { linkedPair, warp, G } from "../lib.ts";
import { KITS, gear, pos, K, Lag, room } from "./boss_ai.ts";
for (const [name, missiles] of [["control (no Deorem)", 0], ["Deorem's fight   ", 5]] as const) {
  const p = await linkedPair(); p.run(10);
  const A = p.a.game, B = p.b.game;
  for (const g of [A, B]) { gear(g, { ...KITS.deorem1, energy: 1299, missiles }); warp(g, 0, 7, 21, () => p.step()); }
  warp(A, 0, 12, 0xff, () => p.step());
  for (let i = 0; i < 900 && room(B) !== room(A); i++) p.step();
  p.run(60);
  for (let i = 0; i < 400 && pos(A).x < 316; i++) p.step(pos(A).x < 280 || pos(B).x > 262 ? K.Right : 0, pos(B).x < 292 ? K.Right : 0);
  const lag = new Lag([A, B]);
  let far = 0, max = 0, dir: number = K.Left;
  for (let i = 0; i < 1200; i++) {
    if (pos(A).x < 270) dir = K.Right; else if (pos(A).x > 370) dir = K.Left;
    p.step(dir, 0); lag.tick();
    const q = p.b.mailbox.partnerPosition(), r = pos(A), off = Math.hypot(q.x / 4 - r.x, q.y / 4 - r.y);
    max = Math.max(max, off); if (off > 16) far++;
  }
  console.log(`${name}: B draws A up to ${max.toFixed(0)} px off, over 16 px for ${far}/1200 frames; ${lag.report()}; in ${room(A)}/${room(B)}`);
  p.done();
}
process.exit(0);
