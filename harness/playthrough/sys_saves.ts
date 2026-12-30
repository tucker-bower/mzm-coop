// Sweep: every save station in the game (#63). In each save room both players walk onto the
// station and save by buttons (who goes first alternates), then both files are loaded back the
// way the page loads them (pairFromSaves: restore, boot past the title and file select, link)
// and both loaded worlds are checked against each other and against the world at the save.
//   node harness/playthrough/sys_saves.ts [area:room ...]
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { G, Key, warp, playing, sprites, AREA, OUTDIR, gear, LATE, pos, room, world, worldDiff, watchedPair, pairFromSaves, toward, logger, Clip, type Watch } from "./sys_lib.ts";

const { log } = logger("sys_saves");
const survey = JSON.parse(readFileSync(join(OUTDIR, "sys_survey.json"), "utf8"));
let rooms: { area: number; room: number; x: number }[] = survey.filter((r: any) => r.save).map((r: any) => ({ area: r.area, room: r.room, x: r.save.x }));
if (process.argv.length > 2) rooms = rooms.filter((r) => process.argv.slice(2).includes(`${r.area}:${r.room}`));

const cursor = (g: any) => sprites(g).find((s) => s.secondary && s.id === G.SSPRITE_SAVE_YES_NO_CURSOR);
type Side = "a" | "b";

/** One player walks onto the station and answers Yes. Returns whether that game saved. */
function saveBy(w: Watch, side: Side, stationX: number): boolean {
  const host = w.p[side], g = host.game;
  const before = host.jointSave.stats.saved;
  const px = stationX * 16;
  const keys = (i: number) => (cursor(g) ? 0 : toward(g, px, i));
  const k = (i: number) => (side === "a" ? [keys(i), 0] : [0, keys(i)]) as [number, number];
  let i = 0;
  for (; i < 900 && !cursor(g); i++) w.step(...k(i));
  if (!cursor(g)) return false;
  w.run(40);
  w.step(...((side === "a" ? [Key.A, 0] : [0, Key.A]) as [number, number]));
  for (let j = 0; j < 300 && host.jointSave.stats.saved === before; j++) w.step();
  // "Save complete": A dismisses it, and the station lets Samus go.
  const a = (j: number) => (j % 30 < 2 ? Key.A : 0);
  for (let j = 0; j < 600 && g.read8(G.gSamusData + G.SD_POSE) === G.SPOSE_SAVING_LOADING_GAME; j++)
    w.step(...((side === "a" ? [a(j), 0] : [0, a(j)]) as [number, number]));
  w.run(30);
  return host.jointSave.stats.saved > before;
}

const results: string[] = [];
const w0 = await watchedPair({}, undefined, log);
gear(w0.p.a.game, LATE);
gear(w0.p.b.game, LATE);
const w = w0;
for (const [n, r] of rooms.entries()) {
  const name = `${AREA[r.area]} ${r.room}`;
  w.label = `save ${r.area}:${r.room}`;
  log(`== ${name} (station x ${r.x})`);
  // Set-up: both into the save room (A first, then B, by the room's first door).
  warp(w.p.a.game, r.area, r.room, 0xff, () => w.step());
  warp(w.p.b.game, r.area, r.room, 0xff, () => w.step());
  w.run(30);
  const first: Side = n % 2 ? "b" : "a", second: Side = first === "a" ? "b" : "a";
  const clip = new Clip(1500);
  w.clipA = clip;
  const ok1 = saveBy(w, first, r.x);
  w.run(60);
  const joint = first === "a" ? w.p.b.jointSave.stats.joint : w.p.a.jointSave.stats.joint;
  const ok2 = saveBy(w, second, r.x);
  w.run(60);
  w.clipA = null;
  const sheet = clip.sheet(`sys_save_${r.area}_${r.room}`, 24);
  const liveA = world(w.p.a.game), liveB = world(w.p.b.game);
  const live = worldDiff(liveA, liveB);
  const saveA = w.p.a.game.saveData(), saveB = w.p.b.game.saveData();
  const eqA = { e: w.p.a.game.read16(G.gEquipment + G.EQ_MAX_ENERGY), m: w.p.a.game.read16(G.gEquipment + G.EQ_MAX_MISSILES) };
  // Load both back, as the page does.
  const L = await pairFromSaves(saveA, saveB, {}, log);
  L.w.label = `load ${r.area}:${r.room}`;
  L.w.run(240);
  const LA = L.w.p.a.game, LB = L.w.p.b.game;
  const problems: string[] = [];
  if (!ok1) problems.push(`${first.toUpperCase()} didn't save`);
  if (!ok2) problems.push(`${second.toUpperCase()} didn't save`);
  if (!joint) problems.push(`${second.toUpperCase()} got no joint save from ${first.toUpperCase()}'s`);
  if (live.length) problems.push(`live worlds differ: ${live.slice(0, 4).join("; ")}`);
  if (!L.okA || !L.okB) problems.push(`boot: A ${L.okA} B ${L.okB}`);
  const at = `${r.area}:${r.room}`;
  if (room(LA) !== at) problems.push(`A's file loads in ${room(LA)}`);
  if (room(LB) !== at) problems.push(`B's file loads in ${room(LB)}`);
  if (Math.abs(pos(LA).x - r.x * 16) > 12) problems.push(`A loads at x ${pos(LA).x} not the station ${r.x * 16}`);
  if (Math.abs(pos(LB).x - r.x * 16) > 12) problems.push(`B loads at x ${pos(LB).x} not the station ${r.x * 16}`);
  const dLoaded = worldDiff(world(LA), world(LB));
  if (dLoaded.length) problems.push(`loaded worlds differ: ${dLoaded.slice(0, 4).join("; ")}`);
  // Each file has the world as it was at its own save; the map may have grown since (walking).
  const dA = worldDiff(world(LA), liveA).filter((s) => !s.startsWith("map"));
  const dB = worldDiff(world(LB), liveB).filter((s) => !s.startsWith("map"));
  if (dA.length) problems.push(`A's file vs A at the save: ${dA.slice(0, 4).join("; ")}`);
  if (dB.length) problems.push(`B's file vs B at the save: ${dB.slice(0, 4).join("; ")}`);
  if (LA.read16(G.gEquipment + G.EQ_MAX_ENERGY) !== eqA.e || LA.read16(G.gEquipment + G.EQ_MAX_MISSILES) !== eqA.m) problems.push("A's equipment not as saved");
  // Both loaded games see each other and can walk.
  const drawn = L.w.p.a.mailbox.partnerOamCount > 0 && L.w.p.b.mailbox.partnerOamCount > 0;
  if (!drawn && room(LA) === room(LB)) problems.push("loaded: partner not drawn");
  const x0 = pos(LA).x, y0 = pos(LA).y;
  L.w.run(30, Key.Left, Key.Right);
  if (pos(LA).x === x0 && pos(LA).y === y0)
    problems.push(`loaded A can't move (pose ${LA.read8(G.gSamusData + G.SD_POSE)}, ${x0},${y0} -> ${pos(LA).x},${pos(LA).y}, ${playing(LA) ? "playing" : "not playing"})`);
  for (const f of L.w.failures) problems.push(`loaded watch: ${f.key} ${f.what}`);
  L.w.p.done();
  const line = `${name}: ${problems.length ? "FAIL " + problems.join(" | ") : "ok"} (${first.toUpperCase()} first; sheet ${sheet.split("/").pop()})`;
  log(line);
  results.push(line);
}
log("\n== summary");
for (const r of results) log(r);
log(`watch failures: ${w.failures.length}`);
for (const f of w.failures) log(`  ${f.key}: ${f.what}`);
w.p.done();
process.exit(0);
