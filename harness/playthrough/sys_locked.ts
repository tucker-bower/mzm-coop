// Sweep: the ten rooms that lock until their enemies are dead (#63, #65), cleared by one player's
// real shots with the other standing by, by either player, or before the other comes. Both files
// get the event, both sets of doors unlock, and both walk out by plain shots.
//   node harness/playthrough/sys_locked.ts [text in a case's name ...] [part/of]
import { G, Key, playing, sprites, gear, pos, cam, room, mode, setEvent, heldStill, isSolid, hatches, watchedPair, logger, Clip, type Watch } from "./sys_lib.ts";
import { Hunter } from "./leg3_hunter.ts";
import type { Game } from "../lib.ts";

const args = process.argv.slice(2);
const part = (args.find((a) => /^\d+\/\d+$/.test(a)) ?? "0/1").split("/").map(Number);
const only = args.filter((a) => !/^\d+\/\d+$/.test(a));
const { log } = logger(`sys_locked_${part[0]}`);
type Side = "a" | "b";
const other = (s: Side): Side => (s === "a" ? "b" : "a");
const M = [G.PSPRITE_METROID, G.PSPRITE_FROZEN_METROID];
interface Room { name: string; area: number; room: number; event: number; ids: number[]; needs?: number }
const ROOMS: Room[] = [
  { name: "Dessgeega 0:9", area: 0, room: 9, event: G.EVENT_LONG_BEAM_DESSGEEGA_KILLED, ids: [G.PSPRITE_DESSGEEGA_AFTER_LONG_BEAM], needs: G.EVENT_VIEWED_STATUE_ROOM },
  { name: "bugs 0:24", area: 0, room: 24, event: G.EVENT_BUGS_KILLED, ids: [G.PSPRITE_PARASITE_MULTIPLE] },
  { name: "Baristutes 1:7", area: 1, room: 7, event: G.EVENT_KRAID_BARISTUTES_KILLED, ids: [G.PSPRITE_BARISTUTE_KRAID_UPPER, G.PSPRITE_BARISTUTE_KRAID_LOWER] },
  { name: "caterpillars 2:42", area: 2, room: 42, event: G.EVENT_CATERPILLAR_KILLED, ids: [G.PSPRITE_IMAGO_LARVA_LEFT, G.PSPRITE_IMAGO_LARVA_RIGHT] },
  { name: "Metroids 4:14", area: 4, room: 14, event: G.EVENT_FIRST_METROID_ROOM_CLEARED, ids: M },
  { name: "Metroids 4:15", area: 4, room: 15, event: G.EVENT_SECOND_METROID_ROOM_CLEARED, ids: M },
  { name: "Metroids 4:1", area: 4, room: 1, event: G.EVENT_THIRD_METROID_ROOM_CLEARED, ids: M },
  { name: "Metroids 4:19", area: 4, room: 19, event: G.EVENT_FOURTH_METROID_ROOM_CLEARED, ids: M },
  { name: "Metroids 4:2", area: 4, room: 2, event: G.EVENT_FIFTH_METROID_ROOM_CLEARED, ids: M },
  { name: "Metroids 4:16", area: 4, room: 16, event: G.EVENT_SIXTH_METROID_ROOM_CLEARED, ids: M },
];
const event = (g: Game, e: number) => !!(g.read32(G.gEventsTriggered + (e >> 5) * 4) & (1 << (e & 31)));
const locked = (g: Game) => g.read16(G.gHatchesState + G.HATCHES_LOCKED) !== 0;
const unlocking = (g: Game) => g.read8(G.gHatchesState + G.HATCHES_UNLOCKING) !== 0;
const go = (w: Watch, s: Side, r: Room) => {
  const g = w.p[s].game;
  w.p[s].mailbox.command(G.COOP_CMD_WARP, r.area, r.room, 0xff);
  w.until(() => !playing(g), 60);
  if (w.until(() => playing(g) && room(g) === `${r.area}:${r.room}`, 900) < 0) throw new Error(`${s} never got there (${room(g)})`);
};
/** A plain fighter: faces the nearest of the room's enemies, hops, and fires beams and missiles. */
function fight(g: Game, r: Room, i: number): number {
  if (!playing(g)) return 0;
  const p = pos(g), cx = p.x / 16, cy = (p.y - 20) / 16;
  const e = sprites(g).filter((s) => !s.secondary && r.ids.includes(s.id)).sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))[0];
  if (!e) return i % 200 < 100 ? Key.Right : Key.Left;
  const dx = e.x - cx, dy = e.y - cy, dir = dx < 0 ? Key.Left : Key.Right;
  const missile = i % 90 < 45 ? Key.R : 0, fire = i % 10 < 2 ? Key.B : 0, hop = i % 80 > 50 ? Key.A : 0;
  if (Math.abs(dx) < 1.5 && dy < -1.5) return Key.Up | missile | fire;
  if (Math.abs(dx) > 7) return dir | fire | hop;
  return (i % 40 < 6 ? dir : 0) | missile | fire | hop;
}
/** Set-up: beside a hatch that unlocked; then out by plain shots. */
function leave(w: Watch, s: Side, r: Room): string | null {
  const g = w.p[s].game, at = room(g);
  if (at !== `${r.area}:${r.room}`) return null;
  let why = "no hatch with a floor by it";
  for (const h of hatches(g)) {
    const inward = h.x < 8 ? 1 : -1, d = [2, 3, 4, 5, 6].find((k) => [3, 4, 5].some((f) => isSolid(g, h.x + inward * k, h.y + f)) && ![0, 1, 2].some((f) => isSolid(g, h.x + inward * k, h.y + f)));
    if (!d) continue;
    g.write16(G.gSamusData + G.SD_X, (h.x + inward * d) * 64 + 32);
    g.write16(G.gSamusData + G.SD_Y, (h.y + 3) * 64 - 1);
    for (let i = 0, still = 0, last = ""; i < 900 && still < 20; i++) { const c = cam(g), now = `${c.x},${c.y}`; still = now === last ? still + 1 : 0; last = now; w.step(); }
    const k = (i: number) => (room(g) !== at || !playing(g) ? 0 : (h.x < 8 ? Key.Left : Key.Right) | (i % 16 < 2 ? Key.B : 0) | (i % 70 > 46 ? Key.A : 0));
    if (w.until(() => room(g) !== at && playing(g), 500, s === "a" ? k : 0, s === "b" ? k : 0) >= 0) return null;
    why = `door ${h.door} type ${h.type} state ${h.state} locked ${h.locked}, she's at ${pos(g).x | 0},${pos(g).y | 0} ${mode(g)}`;
  }
  return why;
}

const results: boolean[] = [];
let n = -1;
for (const r of ROOMS) for (const how of ["a fights, b there", "b fights, a there", "a fights, b comes after"]) {
  n++;
  const name = `${r.name}: ${how}`;
  if (n % part[1] !== part[0] || (only.length && !only.some((q) => name.includes(q)))) continue;
  const w = await watchedPair({}, undefined, log);
  w.label = name;
  const f: Side = how[0] as Side, o = other(f), late = how.endsWith("after"), metroid = r.ids === M;
  const F = w.p[f].game, O = w.p[o].game, bad: string[] = [];
  for (const g of [F, O]) {
    gear(g, { energy: 1299, missiles: 250, supers: 40, pbs: 20, beams: metroid ? 0x83 : 0x8d, misc: metroid ? 0x77 : 0x7f });
    if (r.needs !== undefined) setEvent(g, r.needs);
  }
  const clipA = new Clip(1600), clipB = new Clip(1600);
  try {
    // The authority is whoever came first: a, always.
    if (late) go(w, "a", r); else { go(w, "a", r); if (room(w.p.b.game) !== `${r.area}:${r.room}`) go(w, "b", r); }
    w.run(60);
    for (const [s, g] of [[f, F], ...(late ? [] : [[o, O]])] as [Side, Game][]) if (!locked(g) || event(g, r.event)) bad.push(`SCRIPT: ${s} isn't locked in at first`);
    const h = metroid ? new Hunter(F, 7) : null;
    w.clipA = clipA; w.clipB = clipB;
    // (The one standing by is kept alive: this is about the doors.)
    const took = w.until(() => event(F, r.event), 7200, ...([0, 1].map((side) => ((side === 0) === (f === "a")
      ? (i: number) => { F.write16(G.gEquipment + G.EQ_CUR_ENERGY, 1299); O.write16(G.gEquipment + G.EQ_CUR_ENERGY, 1299); return h ? h.keys() ?? (i < 100 ? Key.Left : 0) : fight(F, r, i); }
      : 0)) as [number, number]));
    if (took < 0) bad.push(`SCRIPT: not cleared in two minutes (left: ${sprites(F).filter((s) => !s.secondary && r.ids.includes(s.id)).map((s) => `${s.id} hp${s.health}@${s.x | 0},${s.y | 0}`).join(" ")}; she's at ${pos(F).x / 16 | 0},${pos(F).y / 16 | 0})`);
    else {
      w.run(120);
      if (late) { go(w, "b", r); w.run(60); }
      for (const [s, g] of [[f, F], [o, O]] as const) {
        if (!event(g, r.event)) bad.push(`${s}'s file doesn't have it cleared`);
        if (locked(g) && !unlocking(g)) bad.push(`${s}'s doors are still locked`);
        const left = sprites(g).filter((q) => !q.secondary && r.ids.includes(q.id) && q.pose < G.SPRITE_POSE_DESTROYED).length;
        if (left && room(g) === `${r.area}:${r.room}`) bad.push(`${left} enemies left in ${s}'s room`);
      }
      w.until(() => !heldStill(F) && !heldStill(O), 200);
      for (const s of [o, f]) { const why = leave(w, s, r); if (why) bad.push(`${s} can't leave: ${why}`); }
      log(`   cleared in ${took} frames`);
    }
  } catch (e) { bad.push(`SCRIPT: ${(e as Error).message}`); }
  for (const x of w.failures) bad.push(`watch: ${x.key.split("|")[1]} ${x.what}`);
  if (bad.length || only.length) { const tag = name.replace(/[^a-zA-Z0-9]+/g, "_"); clipA.sheet(`sys_lock_${tag}_A`, 30); clipB.sheet(`sys_lock_${tag}_B`, 30); }
  log(`${bad.length ? "FAIL" : "ok  "} ${name}${bad.length ? ": " + bad.join(" | ") : ""}`);
  results.push(!bad.length);
  w.p.done();
}
log(`\n== ${results.filter(Boolean).length} of ${results.length} ok (part ${part.join("/")})`);
process.exit(results.every(Boolean) ? 0 : 1);
