// Leg 3's rooms: each one's doors, map (ASCII) and sprites, from the game (read-only survey).
//   node harness/playthrough/leg3_survey.ts [area:room ...]   (default: all of Tourian)
import { linkedPair, warp, sprites, G } from "../lib.ts";
import { gear, setEvent } from "./leg.ts";
import { doorsOf, doorTarget, snapTerrain, ascii, hatches, samus } from "./room.ts";
import { LATE, EVENTS } from "./leg3_kit.ts";

const p = await linkedPair();
p.run(10);
const g = p.a.game;
p.la.close(); p.lb.close();
gear(g, LATE);
for (const e of EVENTS) setEvent(g, e);
const want = process.argv.slice(2);
const list = want.length ? want.map((s) => s.split(":").map(Number)) : Array.from({ length: 32 }, (_, i) => [4, i]);
for (const [a, r] of list) {
  if (!doorsOf(g, a, r).length) continue;
  try { warp(g, a, r, 0xff, () => p.step()); } catch (e) { console.log(`== ${a}:${r} warp failed ${e}`); continue; }
  p.run(20);
  const s = samus(g);
  const t = snapTerrain(g);
  console.log(`== ${a}:${r} ${t.w}x${t.h} samus ${s.x},${s.y}`);
  for (const d of doorsOf(g, a, r)) { const to = doorTarget(g, a, d); console.log(`  door ${d.id} type ${d.type.toString(16)} x${d.x0}-${d.x1} y${d.y0}-${d.y1} -> ${to?.area}:${to?.room} (door ${to?.door.id})`); }
  console.log("  hatches", hatches(g).map((h) => `${h.bx},${h.by} t${h.type} lock${h.locked} d${h.door}`).join(" | "));
  console.log("  sprites", sprites(g).map((q) => `${q.secondary ? "s" : ""}${q.id.toString(16)}@${q.x.toFixed(0)},${q.y.toFixed(0)} hp${q.health} p${q.pose.toString(16)}`).join(" | "));
  console.log(ascii(t, [{ bx: Math.floor(s.x / 16), by: Math.floor((s.y - 1) / 16), ch: "@" }]));
}
process.exit(0);
