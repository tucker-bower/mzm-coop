// Prints rooms as ASCII with their doors, hatches and sprites: `node harness/playthrough/map.ts 0:0 0:1 ...`
// (warps a lone game there; read-only otherwise). For finding targets for a leg.
import { gameAt, warp, sprites } from "../lib.ts";
import { terrain, ascii, doorsOf, doorTarget, hatches, samus, area, roomNo } from "./room.ts";
const g = await gameAt();
for (const spec of process.argv.slice(2)) {
  const [a, r] = spec.split(":").map(Number);
  if (!(a === 0 && r === 0 && area(g) === 0 && roomNo(g) === 0)) warp(g, a, r);
  for (let i = 0; i < 30; i++) g.runFrame(0);
  const t = terrain(g), p = samus(g);
  console.log(`== ${spec} (${t.w}x${t.h}) samus at block ${(p.x / 16).toFixed(1)},${(p.y / 16).toFixed(1)}`);
  for (const d of doorsOf(g, a, r)) {
    const to = doorTarget(g, a, d);
    console.log(`  door ${d.id} type ${d.type.toString(16)} x${d.x0}-${d.x1} y${d.y0}-${d.y1} -> ${to ? `${to.area}:${to.room} (door ${to.door.id})` : "?"}`);
  }
  console.log("  hatches", hatches(g).map((h) => `${h.door}@${h.bx},${h.by} t${h.type} s${h.state}`).join(" "));
  console.log("  sprites", sprites(g).map((s) => `${s.id.toString(16)}${s.secondary ? "'" : ""}@${s.x.toFixed(0)},${s.y.toFixed(0)}`).join(" "));
  console.log(ascii(t));
}
process.exit(0);
