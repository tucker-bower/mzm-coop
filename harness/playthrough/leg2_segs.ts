// Leg 2's route, in segments: each a start (room, door, gear, events) and its steps. A segment can
// start at any step (set-up works out the room and what was taken by then), so one hard room never
// holds up the rest.   node harness/playthrough/leg2_segs.ts <segment> [first step] [last step]
import { G } from "../lib.ts";
import type { Gear } from "./leg.ts";
import { Run, KIT0, AFTER_KRAID, D, I, S, K, sprint, roomKey, playing, samus, type Step, type GoOpts } from "./leg2_run.ts";
import type { NavGoal } from "./leg2_nav.ts";

const door = (id: number, x: Partial<NavGoal> = {}, o: GoOpts = {}): Step => ({ goal: D(id, x), door: id, o });
const item = (x: number, y: number, got: Partial<Gear>, o: GoOpts = {}): Step => ({ goal: I(x, y), got, o });
export interface Seg { start: [number, number, number]; kit: Gear; events: number[]; steps: Step[] }

export const SEGS: Record<string, Seg> = {
  // Kraid's room, just beaten -> Speed Booster -> up out of Kraid -> Brinstar -> Norfair.
  s1: { start: [1, 37, 89], kit: KIT0, events: AFTER_KRAID, steps: [
    door(90), item(6, 6, { misc: 0xc2 }), { goal: S(4, 10) },
    // The blocks in 1:37 need a run from inside 1:34: straight through the door.
    // It carries on up 1:28's slope and through 1:27's.
    { name: "speed run 1:34->1:27", door: 82, run: (r) => sprint(r, K.Right, (g) => roomKey(g) === "1:27" && samus(g).x > 192) },
    door(65), door(33), door(0), door(8), door(3), door(6), door(12), door(17), door(21), door(28), door(57),
  ] },
};
export async function startSeg(name: string, first = 0): Promise<Run> {
  const s = SEGS[name], kit = { ...s.kit }, ev = [...s.events];
  const { areaDoors, doorTarget } = await import("./room.ts"), { gameAt } = await import("../lib.ts");
  const g = await gameAt();
  let at = s.start;
  for (const q of s.steps.slice(0, first)) {
    Object.assign(kit, q.got ?? {}); ev.push(...(q.events ?? []));
    if (q.door !== undefined) { const t = doorTarget(g, at[0], areaDoors(g, at[0])[q.door])!; at = [t.area, t.room, t.door.id]; }
  }
  g.destroy();
  return Run.start(`leg2_${name}${first ? "_" + first : ""}`, kit, ev, at);
}
export function runSeg(r: Run, name: string, first = 0, last = 1e9): boolean {
  for (const q of SEGS[name].steps.slice(first, last + 1)) if (!(q.run ? q.run(r) : r.go(q.goal!, q.o))) return false;
  return true;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const [name, a, b] = process.argv.slice(2);
  const r = await startSeg(name, Number(a ?? 0));
  const ok = runSeg(r, name, Number(a ?? 0), Number(b ?? 1e9));
  r.leg.finish({ reached: ok });
}
