// Leg 1 (issue #63): a new game to Kraid beaten and out of his lair, two players, by buttons.
//   node harness/playthrough/leg1.ts [seed]                  the whole leg in one go
//   LEG1_DIR=<dir> node harness/playthrough/leg1.ts 1 <segment> [<last>]   from a saved pair (building it)
import { Leg } from "./leg.ts";
import { load, save, Stop } from "./leg1_kit.ts";
import { SEGMENTS, endState } from "./leg1_segments.ts";

const [seed = "1", from = SEGMENTS[0].name, to = from === SEGMENTS[0].name && process.argv.length < 5 ? SEGMENTS[SEGMENTS.length - 1].name : from] = process.argv.slice(2);
const l = await Leg.start("leg1", { seed: Number(seed) });
const first = SEGMENTS.findIndex((s) => s.name === from), last = SEGMENTS.findIndex((s) => s.name === to);
if (first < 0 || last < 0) throw new Error(`segments: ${SEGMENTS.map((s) => s.name).join(" ")}`);
if (first > 0) load(l, SEGMENTS[first - 1].name);
let reached = false;
try {
  for (const s of SEGMENTS.slice(first, last + 1)) {
    const t = Date.now(), f = l.frame;
    l.note(`-- ${s.name}: ${s.what}`);
    await s.play(l);
    save(l, s.name);
    l.note(`-- ${s.name} done: ${l.frame - f} frames, ${((Date.now() - t) / 1000).toFixed(0)} s`);
  }
  reached = last === SEGMENTS.length - 1;
  if (!reached) l.note(`played ${from}..${to} only: not the whole leg`);
} catch (e) {
  if (!(e instanceof Stop)) throw e;
  l.note(`STOPPED: ${e.message}`);
  save(l, "stopped");
}
l.finish({ reached, endState: endState(l) });
