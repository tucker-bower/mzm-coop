// The sweep's map of the game (#63): warps one game into every room and writes
// out/sys_survey.json: each room's save station, hatches (by type), tanks, elevator blocks,
// and the door table. `node harness/playthrough/sys_survey.ts`
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { gameAt } from "../lib.ts";
import { G, warp, playing, sprites, AREA, ROOMS, CLIP, OUTDIR, doors, hatches, clipAt, roomSize, gear, LATE, pos, room } from "./sys_lib.ts";

const T = { E: G.CLIP_BEHAVIOR_ENERGY_TANK, M: G.CLIP_BEHAVIOR_MISSILE_TANK, S: G.CLIP_BEHAVIOR_MISSILE_TANK + 1, P: G.CLIP_BEHAVIOR_POWER_BOMB_TANK };
const TANK_KIND = new Map<number, string>();
for (const [k, v] of Object.entries(T)) for (const d of [-4, 0, 4]) TANK_KIND.set(v + d, k + (d === -4 ? "h" : d === 4 ? "w" : ""));

const g = await gameAt();
gear(g, LATE);
const start = g.saveState();
const out: any[] = [];
for (let area = 0; area < 7; area++) {
  const ds = doors(g, area);
  for (let r = 0; r < ROOMS[area]; r++) {
    g.loadState(start);
    const row: any = { area, room: r, doors: ds.filter((d) => d.room === r).map((d) => ({ i: d.index, type: d.type, x: d.xs, y: d.ys, dest: d.dest })) };
    try {
      warp(g, area, r);
      for (let i = 0; i < 20; i++) g.runFrame(0);
    } catch (e) {
      row.error = String(e);
      out.push(row);
      continue;
    }
    row.at = room(g);
    row.samus = pos(g);
    const ids = sprites(g).filter((s) => !s.secondary);
    row.sprites = [...new Set(ids.map((s) => s.id))];
    const save = ids.find((s) => s.id === G.PSPRITE_SAVE_PLATFORM || s.id === G.PSPRITE_SAVE_PLATFORM_CHOZODIA);
    if (save) row.save = { x: save.x, y: save.y };
    row.hatches = hatches(g);
    const { w, h } = roomSize(g);
    row.size = { w, h };
    row.tanks = [];
    row.elevator = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = clipAt(g, x, y);
      if (TANK_KIND.has(c)) row.tanks.push({ kind: TANK_KIND.get(c), x, y });
      if (c === CLIP.ELEVATOR_DOWN || c === CLIP.ELEVATOR_UP) row.elevator.push({ dir: c === CLIP.ELEVATOR_DOWN ? "down" : "up", x, y });
    }
    out.push(row);
    const tags = [save && "SAVE", row.elevator.length && `ELEV(${row.elevator[0].dir})`, row.tanks.length && `tanks ${row.tanks.map((t: any) => t.kind).join("")}`,
      row.hatches.length && `hatches ${row.hatches.map((x: any) => x.type).join("")}`].filter(Boolean);
    console.log(`${AREA[area]} ${r}: ${playing(g) ? "" : "(not playing) "}${tags.join(", ")}`);
  }
}
writeFileSync(join(OUTDIR, "sys_survey.json"), JSON.stringify(out));
console.log(`saves: ${out.filter((r) => r.save).map((r) => `${r.area}:${r.room}`).join(" ")}`);
console.log(`elevators: ${out.filter((r) => r.elevator?.length).map((r) => `${r.area}:${r.room}`).join(" ")}`);
console.log(`errors: ${out.filter((r) => r.error).map((r) => `${r.area}:${r.room}`).join(" ")}`);
process.exit(0);
