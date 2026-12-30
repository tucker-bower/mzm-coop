// Sweep: two hands on one item (#63). Both touching a tank or an upgrade within a few frames of
// each other; one taking while the other is mid-door, paused, on an elevator, in a
// banner of their own or dying; mixed sharing settings; and enemy drops.
//   node harness/playthrough/sys_pickups.ts [text in a case's name ...] [part/of] [mutate]
// mutate: the two are unlinked as the case starts, so the sharing cases must fail.
import { itemsOf } from "../lib.ts";
import { G, Key, warp, playing, sprites, pos, room, mode, poseOf, POSE, PSPRITE, placeAt, heldStill, world, worldDiff, watchedPair, logger, Clip, type Watch } from "./sys_lib.ts";
import type { Game } from "../lib.ts";

const args = process.argv.slice(2), mutate = args.includes("mutate");
const part = (args.find((a) => /^\d+\/\d+$/.test(a)) ?? "0/1").split("/").map(Number);
const only = args.filter((a) => !/^\d+\/\d+$/.test(a) && a !== "mutate");
const { log } = logger(`sys_pickups_${part[0]}`);
type Side = "a" | "b";
const E = G.gEquipment, SIDES = ["a", "b"] as const;

interface Thing { name: string; area: number; room: number; kind: "E" | "M" | "ball" | "statue"; x: number; y: number; sprite?: number; bit?: number; note: string }
const MISSILE: Thing = { name: "Missile Tank 0:1", area: 0, room: 1, kind: "M", x: 13, y: 7, note: "Missile Tank" };
const ENERGY: Thing = { name: "Energy Tank 3:4", area: 3, room: 4, kind: "E", x: 6, y: 8, note: "Energy Tank" };
const BALL: Thing = { name: "Morph Ball 0:0", area: 0, room: 0, kind: "ball", x: 0, y: 0, sprite: PSPRITE.MORPH_BALL, bit: 0x40, note: "Morph Ball" };
const LONG: Thing = { name: "Long Beam statue 0:5", area: 0, room: 5, kind: "statue", x: 0, y: 0, bit: 1, note: "Long Beam" };

const maxOf = (g: Game, t: Thing) => (t.kind === "E" ? g.read16(E + G.EQ_MAX_ENERGY) : g.read16(E + G.EQ_MAX_MISSILES));
const has = (g: Game, t: Thing) => !!(g.read8(E + (t.kind === "statue" ? G.EQ_BEAMS : G.EQ_SUIT)) & t.bit!);
const count = (g: Game, t: Thing) => itemsOf(g, t.area).filter((i) => i[0] === t.room && (t.bit ? i[1] === G.ITEM_TYPE_ABILITY : i[2] === t.x && i[3] === t.y)).length;
const total = (g: Game, t: Thing) => g.read8(G.gNumberOfItemsCollected + t.area);
const ballOf = (g: Game, t: Thing) => sprites(g).find((s) => (t.kind === "statue" ? s.secondary && s.id === G.SSPRITE_CHOZO_BALL : !s.secondary && s.id === t.sprite));
/** Set-up: into a room, waiting out its load (warp() returns at once within an area) and the camera. */
const go = (w: Watch, s: Side, a: number, r: number) => {
  const g = w.p[s].game;
  w.p[s].mailbox.command(G.COOP_CMD_WARP, a, r, 0xff);
  w.until(() => !playing(g), 60);
  if (w.until(() => playing(g) && room(g) === `${a}:${r}`, 900) < 0) throw new Error(`${s} never got to ${a}:${r} (${room(g)})`);
  w.run(20);
};

/** Set-up: the ball in the statue's hand shot open by A (real shots), so that a touch takes it. */
function openBall(w: Watch, t: Thing): boolean {
  if (t.kind !== "statue") return true;
  const g = w.p.a.game, b = ballOf(g, t);
  if (!b) return false;
  const pose = () => ballOf(g, t)?.pose ?? -1, p0 = pose();
  const statue = sprites(g).find((s) => !s.secondary && Math.abs(s.x - b.x) < 4 && Math.abs(s.x - b.x) > 0.2);
  const d = statue ? Math.sign(b.x - statue.x) : -1;
  for (const off of [3, 2, 4]) {
    placeAt(g, (Math.floor(b.x) + d * off) * 16 + 8, (Math.floor(b.y) + 1) * 16 - 0.25);
    w.run(20); w.run(3, d > 0 ? Key.Left : Key.Right);
    for (let i = 0; i < 160 && pose() === p0; i++) w.step((i % 12 < 2 ? Key.B : 0) | (i > 50 && i % 50 < 14 ? Key.A : 0));
    if (pose() !== p0) break;
  }
  w.run(90);
  return pose() !== p0;
}
/** Onto the item: she touches it on the next frame. `dx` sets the two apart, as two players are. */
function onto(w: Watch, s: Side, t: Thing, dx = 0): void {
  const g = w.p[s].game;
  if (!t.bit) { placeAt(g, t.x * 16 + 8 + dx, (t.y + 1) * 16 - 0.25); return; }
  const b = ballOf(g, t);
  if (!b) throw new Error(`no ${t.name} in ${s}'s room (${room(g)})`);
  placeAt(g, b.x * 16 + dx, b.y * 16 + (t.kind === "statue" ? 12 : 4));
}
/** Set-up: beside the item, off it, until the camera has come (its sprite sleeps off the screen). */
function beside(w: Watch, s: Side, t: Thing): void {
  const g = w.p[s].game, b = ballOf(g, t);
  if (!b) return;
  for (let i = 0; i < 120; i++) { if (i % 10 === 0) placeAt(g, b.x * 16 - 40, b.y * 16 + 4); w.step(); }
}
/** Both answer their banners and screens like players, until both have been calm in play a while. */
const ready = (g: Game) => playing(g) && !heldStill(g) && poseOf(g) !== POSE.FACING_THE_FOREGROUND;
const answerKey = (g: Game, i: number) => (ready(g) ? 0 : playing(g) && poseOf(g) === POSE.FACING_THE_FOREGROUND ? (i % 24 > 12 ? Key.Right : 0) : i > 60 && i % 24 < 3 ? Key.A : 0);
function settle(w: Watch, max = 2400): boolean {
  let calm = 0;
  for (let i = 0; i < max && calm < 60; i++) {
    const A = w.p.a.game, B = w.p.b.game;
    calm = ready(A) && ready(B) ? calm + 1 : 0;
    w.step(answerKey(A, i), answerKey(B, i));
  }
  return calm >= 60;
}
interface Before { max: number[]; total: number[]; notes: number[] }
const look = (w: Watch, t: Thing): Before => ({ max: SIDES.map((s) => maxOf(w.p[s].game, t)), total: SIDES.map((s) => total(w.p[s].game, t)), notes: SIDES.map((s) => w.p[s].notes.length) });
/** Shared: each has it once, recorded once, and the worlds agree. */
function shared(w: Watch, t: Thing, was: Before, n = 1): string[] {
  const bad: string[] = [];
  SIDES.forEach((s, i) => {
    const g = w.p[s].game;
    if (t.bit) { if (!has(g, t)) bad.push(`${s} doesn't have it`); }
    else { const inc = t.kind === "E" ? 100 : 5; if (maxOf(g, t) - was.max[i] !== inc) bad.push(`${s}'s max ${was.max[i]} -> ${maxOf(g, t)}, not +${inc}`); }
    if (count(g, t) !== 1) bad.push(`${s} has it recorded ${count(g, t)} times ${JSON.stringify(itemsOf(g, t.area))}`);
    if (total(g, t) - was.total[i] !== n) bad.push(`${s}'s item count +${total(g, t) - was.total[i]}, not +${n}`);
    if (t.bit && ballOf(g, t) && room(g) === `${t.area}:${t.room}`) bad.push(`its sprite is still in ${s}'s room`);
  });
  const d = worldDiff(world(w.p.a.game), world(w.p.b.game)).filter((x) => !x.startsWith("map"));
  if (d.length) bad.push(`worlds differ: ${d.join("; ")}`);
  return bad;
}
const told = (w: Watch, s: Side, t: Thing, was: Before) => w.p[s].notes.slice(was.notes[s === "a" ? 0 : 1]).filter((n) => n.includes(t.note)).length;

interface Case { name: string; rules?: Record<string, number>; run: (w: Watch) => string[] }
const CASES: Case[] = [];
for (const t of [MISSILE, ENERGY, BALL, LONG]) for (const lag of [0, 1, 2, 3, 4, 6, 10, 30]) for (const first of lag ? SIDES : (["a"] as const))
  CASES.push({ name: `${t.name}: ${lag ? `${first} touches it ${lag} frames before the other` : "both touch it on one frame"}`, run: (w) => {
    go(w, "a", t.area, t.room); go(w, "b", t.area, t.room);
    if (!openBall(w, t)) return ["SCRIPT: the ball never opened"];
    if (t.kind === "ball") { beside(w, "a", t); beside(w, "b", t); } else w.run(60);
    const was = look(w, t), last: Side = first === "a" ? "b" : "a";
    onto(w, first, t, first === "a" ? -5 : 5);
    w.run(lag);
    onto(w, last, t, last === "a" ? -5 : 5);
    if (!settle(w)) return [`not both back in play: a ${mode(w.p.a.game)} pose ${poseOf(w.p.a.game)}, b ${mode(w.p.b.game)} pose ${poseOf(w.p.b.game)}`];
    w.run(120);
    return shared(w, t, was);
  } });

/** What the other is up to as A takes the item. Leaves B in the middle of it. */
const BUSY: { name: string; into: (w: Watch) => string | void; back?: (w: Watch) => void }[] = [
  { name: "mid-door", into: (w) => {
    const B = w.p.b.game;
    go(w, "b", 0, 4);
    for (let i = 0; i < 500; i++) { if (!playing(B)) { w.run(8); return; } w.step(0, Key.Right | (i % 16 < 2 ? Key.B : 0) | (i % 60 > 36 ? Key.A : 0)); }
    return "B never reached a door";
  } },
  { name: "paused on the map", into: (w) => { go(w, "b", 0, 4); w.run(3, 0, Key.Start); w.run(90); return playing(w.p.b.game) ? "B isn't paused" : undefined; }, back: (w) => { w.run(400, 0, 0); w.run(3, 0, Key.Start); w.run(200); } },
  { name: "on an elevator", into: (w) => {
    const B = w.p.b.game;
    go(w, "b", 0, 8); placeAt(B, 9 * 16 + 8, 10 * 16 - 0.25);
    return w.until(() => poseOf(B) === POSE.USING_AN_ELEVATOR, 200, 0, (i) => (i % 20 < 10 ? Key.Down : 0)) < 0 ? "B never got on" : undefined;
  }, back: (w) => { w.until(() => false, 900, (i) => answerKey(w.p.a.game, i)); } },
  { name: "dying", into: (w) => {
    const B = w.p.b.game;
    go(w, "b", 1, 5);
    B.write16(E + G.EQ_CUR_ENERGY, 1); placeAt(B, 13 * 16 + 8, 20 * 16 - 0.25); // set-up: over the acid
    if (w.until(() => B.read16(G.gSubGameMode1) === G.SUB_GAME_MODE_DYING, 200) < 0) return "B didn't fall";
    w.run(30);
  }, back: (w) => { w.until(() => playing(w.p.b.game), 1500); } },
];
for (const t of [MISSILE, BALL]) for (const s of BUSY) CASES.push({ name: `${t.name}: a takes it with b ${s.name}`, run: (w) => {
  go(w, "a", t.area, t.room);
  beside(w, "a", t);
  const why = s.into(w);
  if (why) return [`SCRIPT: ${why}`];
  const was = look(w, t);
  onto(w, "a", t);
  s.back?.(w);
  if (!settle(w)) return [`not both back in play: a ${mode(w.p.a.game)}, b ${mode(w.p.b.game)} pose ${poseOf(w.p.b.game)}`];
  w.run(150);
  const n = told(w, "b", t, was); // (dying: she gets up on the item beside a, and takes it herself)
  return [...shared(w, t, was), ...(n !== 1 && s.name !== "dying" ? [`b told ${n} times`] : [])];
} });
for (const lag of [0, 1, 5, 30]) CASES.push({ name: `a takes a Missile Tank as b takes an Energy Tank elsewhere, ${lag} frames apart`, run: (w) => {
  go(w, "a", 0, 1); go(w, "b", 3, 4);
  const m = look(w, MISSILE), e = look(w, ENERGY);
  onto(w, "a", MISSILE); w.run(lag); onto(w, "b", ENERGY);
  if (!settle(w)) return [`not both back in play: a ${mode(w.p.a.game)}, b ${mode(w.p.b.game)}`];
  w.run(150);
  return [...shared(w, MISSILE, m), ...shared(w, ENERGY, e)];
} });
// Mixed settings: only the shared kind goes over; the other kind stays its finder's.
for (const [rules, t, goes] of [
  [{ shareTanks: 1, shareAbilities: 0 }, BALL, false], [{ shareTanks: 0, shareAbilities: 1 }, BALL, true],
  [{ shareTanks: 1, shareAbilities: 0 }, MISSILE, true],
] as const) CASES.push({ name: `tanks ${rules.shareTanks ? "shared" : "not"}, abilities ${rules.shareAbilities ? "shared" : "not"}: a takes ${t.name}, b ${goes ? "gets it" : "keeps their own to take"}`, rules, run: (w) => {
  w.equipment = false;
  go(w, "a", t.area, t.room); go(w, "b", t.area, t.room);
  beside(w, "a", t);
  const was = look(w, t), B = w.p.b.game;
  onto(w, "a", t);
  if (!settle(w)) return ["a not back in play"];
  w.run(150);
  if (goes) return shared(w, t, was).filter((x) => !x.startsWith("worlds"));
  const bad: string[] = [];
  if (has(B, t)) bad.push("b has it though not shared");
  if (count(B, t)) bad.push("b has it recorded though not shared");
  if (!ballOf(B, t)) bad.push("it's gone from b's room");
  go(w, "b", 0, 4); go(w, "b", t.area, t.room);
  if (!ballOf(B, t)) bad.push("it's gone when b comes back");
  else { beside(w, "b", t); onto(w, "b", t); settle(w); w.run(60); if (!has(B, t)) bad.push("b can't take their own"); if (count(B, t) !== 1) bad.push(`b's own recorded ${count(B, t)} times`); }
  return bad;
} });
// Drops: one kill, one drop; whoever takes it, it goes from both.
const DROPS = [G.PSPRITE_LARGE_ENERGY_DROP, G.PSPRITE_SMALL_ENERGY_DROP, G.PSPRITE_MISSILE_DROP, G.PSPRITE_SUPER_MISSILE_DROP, G.PSPRITE_POWER_BOMB_DROP];
const dropsIn = (g: Game) => sprites(g).filter((s) => !s.secondary && (DROPS as number[]).includes(s.id));
for (const who of ["a", "b", "both"] as const) for (const killer of SIDES) CASES.push({ name: `a drop from ${killer}'s kill, taken by ${who}`, run: (w) => {
  const g = w.p[killer].game, have = (q: Game) => q.read16(E + G.EQ_CUR_ENERGY) + q.read16(E + G.EQ_CUR_MISSILES);
  const bad: string[] = [];
  for (let n = 0; n < 12; n++) {
    go(w, "a", 0, 4); go(w, "b", 0, 4);
    for (const s of SIDES) { const q = w.p[s].game; q.write16(E + G.EQ_MAX_ENERGY, 899); q.write16(E + G.EQ_CUR_ENERGY, 400); q.write16(E + G.EQ_MAX_MISSILES, 50); q.write16(E + G.EQ_CUR_MISSILES, 5); placeAt(q, (s === killer ? 39 : 44) * 16 + 8, pos(q).y); }
    w.run(n * 3); // (another roll)
    placeAt(g, 39 * 16 + 8, 9 * 16 - 0.25);
    const up = (i: number) => Key.Up | (i % 8 < 2 ? Key.B : 0);
    const got = w.until(() => dropsIn(w.p.a.game).length > 0 && dropsIn(w.p.b.game).length > 0, 200, (i) => (killer === "a" ? up(i) : 0), (i) => (killer === "b" ? up(i) : 0));
    if (got < 0) continue;
    const kinds = SIDES.map((s) => dropsIn(w.p[s].game).map((d) => d.id).join());
    if (kinds[0] !== kinds[1]) bad.push(`different drops: a ${kinds[0]}, b ${kinds[1]}`);
    const was = SIDES.map((s) => have(w.p[s].game));
    for (const s of SIDES) { const q = w.p[s].game, d = dropsIn(q)[0]; if (d && (who === s || who === "both")) placeAt(q, d.x * 16, d.y * 16 + 14); else placeAt(q, 47 * 16, pos(q).y); }
    const gone = w.until(() => !dropsIn(w.p.a.game).length && !dropsIn(w.p.b.game).length, 90);
    if (gone < 0) bad.push(`still there 90 frames after: a ${dropsIn(w.p.a.game).length}, b ${dropsIn(w.p.b.game).length}`);
    w.run(20);
    const gain = SIDES.map((s, i) => have(w.p[s].game) - was[i]);
    log(`   drop ${kinds[0]}: gone after ${gone} frames; a ${gain[0] >= 0 ? "+" : ""}${gain[0]}, b ${gain[1] >= 0 ? "+" : ""}${gain[1]}`);
    if (who !== "both") { const i = who === "a" ? 0 : 1; if (gain[i] <= 0) bad.push(`${who} got nothing`); if (gain[1 - i] > 0) bad.push("the other gained too"); }
    else if (gain[0] <= 0 && gain[1] <= 0) bad.push("nobody got it");
    return bad;
  }
  return ["SCRIPT: no drop in 12 kills"];
} });

const results: boolean[] = [];
for (const [n, c] of CASES.entries()) {
  if (n % part[1] !== part[0] || (only.length && !only.some((q) => c.name.includes(q)))) continue;
  const w = await watchedPair(c.rules ?? {}, undefined, log);
  w.label = c.name;
  if (mutate) { w.p.la.close(); w.p.lb.close(); w.run(5); }
  const clipA = new Clip(1600), clipB = new Clip(1600);
  w.clipA = clipA; w.clipB = clipB;
  let bad: string[];
  try { bad = c.run(w); } catch (e) { bad = [`SCRIPT: ${(e as Error).message}`]; }
  for (const f of w.failures) bad.push(`watch: ${f.key.split("|")[1]} ${f.what}`);
  if (bad.length || only.length) {
    const tag = c.name.replace(/[^a-zA-Z0-9]+/g, "_").slice(0, 70);
    clipA.sheet(`sys_pick_${tag}_A`, 20); clipB.sheet(`sys_pick_${tag}_B`, 20);
  }
  log(`${bad.length ? "FAIL" : "ok  "} ${c.name}${bad.length ? ": " + bad.join(" | ") : ""}`);
  results.push(!bad.length);
  w.p.done();
}
log(`\n== ${results.filter(Boolean).length} of ${results.length} ok (part ${part.join("/")}${mutate ? ", mutated" : ""})`);
process.exit(results.every(Boolean) ? 0 : 1);
