// Repro: the partner's ball isn't drawn bouncing on her own bombs. A quiet room (4:12), no enemies:
// A stands and watches, B goes into ball form and bombs. Compares B's real height with where A's
// game draws her ball; the frames before each bomb are the control (both on the floor).
//   node harness/playthrough/repro_bombbounce.ts
import { K, startAt, samus, pose, cam } from "./leg3_kit.ts";
import { bankObjects } from "../ext.ts";
import { OUTDIR } from "./leg.ts";
import { writePng } from "../lib.ts";
const leg = await startAt("repro_bombbounce", 4, 12, 11);
const go = (g: typeof leg.A, x: number) => { const d = x - samus(g).x; return Math.abs(d) < 4 ? 0 : d < 0 ? K.Left : K.Right; };
for (let i = 0; i < 90; i++) leg.step(go(leg.A, 100), go(leg.B, 160));
const S = { floor: { n: 0, worst: 0 }, bounce: { n: 0, worst: 0, off: 0 } }, shots: Uint8Array[] = [];
for (let t = 0; t < 500; t++) {
  const ball = [16, 17, 18, 20].includes(pose(leg.B));
  leg.step(0, !ball ? (t % 12 < 3 ? K.Down : 0) : t % 70 === 0 ? K.B : 0);
  const n = leg.p.a.mailbox.partnerOamCount;
  if (t < 60 || !ball || !n) continue;
  const real = samus(leg.B).y - cam(leg.A).y, drawn = Math.min(...bankObjects(leg.A).slice(0, n).map((o) => o[0] & 255)) + 16;
  const d = Math.abs(real - drawn);
  if (pose(leg.B) === 20) {
    S.bounce.n++; S.bounce.worst = Math.max(S.bounce.worst, d); if (d > 16) S.bounce.off++;
    if (S.bounce.n % 10 === 5 && shots.length < 8) shots.push(leg.A.video().slice(), leg.B.video().slice());
  } else { S.floor.n++; S.floor.worst = Math.max(S.floor.worst, d); }
}
const W = 480, H = 160 * (shots.length / 2), im = new Uint8Array(W * H * 4);
shots.forEach((f, q) => { for (let y = 0; y < 160; y++) im.set(f.subarray(y * 960, y * 960 + 960), ((Math.floor(q / 2) * 160 + y) * W + (q % 2) * 240) * 4); });
writePng(`${OUTDIR}/leg3/bounce.png`, im, W, H);
console.log(`on the floor: ${S.floor.n} frames, drawn at most ${S.floor.worst.toFixed(0)} px off`);
console.log(`bouncing: ${S.bounce.n} frames, drawn up to ${S.bounce.worst.toFixed(0)} px off, over 16 px in ${S.bounce.off}`);
process.exit(S.bounce.off > 20 ? 1 : 0);
