// Boss sweep survey (read-only): for each boss room, the doors into it (antechamber door indices),
// its sprites and its clipdata as ASCII. `node harness/playthrough/boss_survey.ts 1:30 3:12`
import { linkedPair, warp, sprites, G } from "../lib.ts";
import { ascii, doors } from "./boss_ai.ts";
const p = await linkedPair();
p.run(5);
const g = p.a.game;
for (const spec of process.argv.slice(2)) {
  const [a, r] = spec.split(":").map(Number);
  const ds = doors(g, a);
  console.log(`== ${spec}`);
  for (const d of ds.filter((d) => d.src === r)) {
    const dst = ds[d.dest];
    console.log(`  door ${d.i} type ${d.type.toString(16)} x${d.x0}-${d.x1} y${d.y0}-${d.y1} -> door ${d.dest} (room ${dst?.src})`);
  }
  for (const d of ds.filter((d) => d.src !== r && ds[d.dest]?.src === r)) console.log(`  in from room ${d.src} by its door ${d.i}`);
  warp(g, a, r, 0xff, () => p.step());
  p.run(30);
  console.log(ascii(g));
  console.log(sprites(g).map((x) => `${x.secondary ? "s" : "p"}${x.id.toString(16)}@${x.x.toFixed(1)},${x.y.toFixed(1)} h${x.health} p${x.pose.toString(16)}`).join(" "));
}
process.exit(0);
