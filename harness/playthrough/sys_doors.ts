// Sweep: doors (#63). Every kind of hatch, opened by either player's real shots with the other in
// the room, or elsewhere and coming later; then both going through at once, from one side and
// from both. Hatches are each game's own; what a missile, super or power bomb hatch needs is shared.
//   node harness/playthrough/sys_doors.ts [text in a case's name ...] [part/of] [mutate]
// mutate: the other never hears of it (in the room), or forgets it (coming later): must fail.
import { G, Key, warp, playing, gear, pos, cam, room, poseOf, mode, POSE, placeAt, isSolid, inWall, hatches, doors, setEvent, watchedPair, logger, Clip, type Watch, type Hatch } from "./sys_lib.ts";
import type { Game } from "../lib.ts";

const args = process.argv.slice(2), mutate = args.includes("mutate");
const part = (args.find((a) => /^\d+\/\d+$/.test(a)) ?? "0/1").split("/").map(Number);
const only = args.filter((a) => !/^\d+\/\d+$/.test(a) && a !== "mutate");
const { log } = logger(`sys_doors_${part[0]}`);

type Side = "a" | "b";
const other = (s: Side): Side => (s === "a" ? "b" : "a");
const KIND: Record<number, string> = { 2: "normal", 3: "missile", 4: "super", 5: "power bomb" };
/** Ice and Plasma off: a frozen enemy is a wall, and beams shouldn't matter here. */
const GEAR = { energy: 1299, missiles: 100, supers: 20, pbs: 10, beams: 0x81, misc: 0xff };
/** (Super missiles sit just before power bombs in the decompilation's struct Equipment; game.ts doesn't export them.) */
const ammo = (g: Game, type: number) => {
  const E = G.gEquipment;
  return type === 3 ? g.read16(E + G.EQ_CUR_MISSILES) : type === 4 ? g.read8(E + G.EQ_CUR_PBS - 1) : g.read8(E + G.EQ_CUR_PBS);
};
const hatchAt = (g: Game, door: number) => hatches(g).find((h) => h.door === door);
const facing = (h: Hatch) => (h.x < 8 ? Key.Left : Key.Right);
/** One player's keys for n frames, the other's none. */
const press = (w: Watch, s: Side, n: number, k: number) => w.run(n, s === "a" ? k : 0, s === "b" ? k : 0);

/** Set-up: a Samus standing a few blocks inside a door, facing it. Null when nowhere to stand. */
function stand(w: Watch, s: Side, door: number, off = 0): string | null {
  const g = w.p[s].game, h = hatchAt(g, door);
  if (!h) return `no hatch for door ${door} in ${room(g)}`;
  const dir = facing(h), inward = dir === Key.Left ? 1 : -1, floor = h.y + 4;
  for (const d of off ? [3 + off, 4 + off, 3, 2] : [3, 4, 2, 5, 6, 7]) {
    const x = h.x + inward * d;
    if (!isSolid(g, x, floor) || [1, 2, 3].some((up) => isSolid(g, x, floor - up))) continue;
    placeAt(g, x * 16 + 8, floor * 16 - 0.25);
    press(w, s, 3, dir);
    // The camera catches up: a door taken long before it has hangs the retail game too.
    for (let i = 0, still = 0, last = ""; i < 1500 && still < 20; i++) { const c = cam(g), now = `${c.x},${c.y}`; still = now === last ? still + 1 : 0; last = now; w.step(); }
    return null;
  }
  return `nowhere level to stand by door ${door} in ${room(g)}`;
}
function goTo(w: Watch, s: Side, area: number, r: number): void {
  warp(w.p[s].game, area, r, 0xff, () => w.step());
  w.run(20);
}
/** Real shots at the hatch with what it takes. True when it opened (its state moved on). */
function shoot(w: Watch, s: Side, door: number, type: number): boolean {
  const g = w.p[s].game, open = () => (hatchAt(g, door)?.state ?? 1) !== 0;
  const n0 = type > 2 ? ammo(g, type) : 0;
  if (type === 4) { press(w, s, 3, Key.Select); w.run(8); }
  if (type === 5) {
    for (let i = 0; i < 3 && poseOf(g) !== POSE.MORPH_BALL && poseOf(g) !== POSE.ROLLING; i++) { press(w, s, 4, Key.Down); w.run(8); }
    press(w, s, 6, Key.R); press(w, s, 2, Key.R | Key.B); press(w, s, 10, Key.R);
  } else for (let i = 0; i < 4 && !open(); i++) {
    if (type > 2) press(w, s, 6, Key.R);
    press(w, s, 2, Key.B | (type > 2 ? Key.R : 0));
    w.until(open, 40);
  }
  const ok = w.until(open, 200) >= 0;
  if (ok && type > 2 && ammo(g, type) >= n0) log(`   (note: opened with no ${KIND[type]} spent)`);
  if (type === 4) { press(w, s, 3, Key.Select); w.run(4); }
  if (type === 5) { w.run(150); for (let i = 0; i < 3 && poseOf(g) >= POSE.MORPHING && poseOf(g) <= 20; i++) { press(w, s, 4, Key.Up); w.run(12); } }
  return ok;
}
/** Keys that walk a Samus out by a hatch with plain shots only. */
const out = (g: Game, from: string, dir: number) => (i: number) =>
  room(g) !== from || !playing(g) ? 0 : dir | (i % 16 < 2 ? Key.B : 0) | (i % 70 > 46 ? Key.A : 0);
/** Afterwards: each in play, out of walls, and able to walk. */
function sane(w: Watch): string[] {
  const bad: string[] = [], P = { a: w.p.a.game, b: w.p.b.game };
  if (w.until(() => playing(P.a) && playing(P.b), 400) < 0) return ["not both in play after"];
  w.run(30);
  for (const s of ["a", "b"] as const) {
    const g = P[s], r = room(g), p0 = pos(g);
    if (inWall(g)) bad.push(`${s} in a wall at ${p0.x | 0},${p0.y | 0} in ${r}`);
    let span = 0;
    for (const d of [Key.Left, Key.Right]) for (let i = 0; i < 25; i++) { press(w, s, 1, d); span = Math.max(span, Math.abs(pos(g).x - p0.x)); }
    if (span < 8 && room(g) === r) bad.push(`${s} can't move in ${r} (${span | 0} px)`);
  }
  return bad;
}

interface Case { name: string; run: (w: Watch) => string[] }
const CASES: Case[] = [];
const SPOTS: [number, number, number, number][] = [ // type, area, room, door
  [2, 0, 4, 13], [3, 1, 0, 2], [3, 0, 13, 29], [4, 2, 16, 39], [4, 3, 3, 7], [5, 5, 13, 32], [5, 5, 9, 25],
];
const bitOpen = (g: Game, area: number, door: number) => !((g.read32(G.HATCHES_OPENED + 4 * (area * G.HATCH_WORDS + (door >> 5))) >>> (door & 31)) & 1);
const setBit = (g: Game, area: number, door: number) => {
  const at = G.HATCHES_OPENED + 4 * (area * G.HATCH_WORDS + (door >> 5));
  g.write32(at, (g.read32(at) | (1 << (door & 31))) >>> 0);
};
for (const [type, area, r, door] of SPOTS) for (const s of ["a", "b"] as const) {
  const at = `${area}:${r}`, o = other(s), name = `${KIND[type]} hatch ${at} door ${door}`;
  const opened = (w: Watch, bad: string[]): boolean => {
    const g = w.p[s].game;
    if (type > 2) { // control: a plain shot does nothing to it
      press(w, s, 2, Key.B); w.run(50);
      if (hatchAt(g, door)?.state !== 0) bad.push("a plain shot opened it");
    }
    if (hatchAt(g, door)?.type !== type) { bad.push(`SCRIPT: it's type ${hatchAt(g, door)?.type} before anyone opened it`); return false; }
    if (!shoot(w, s, door, type)) { bad.push(`SCRIPT: ${s} couldn't open it (${pos(g).x | 0},${pos(g).y | 0}, ammo ${ammo(g, type)})`); return false; }
    return true;
  };
  /** The one who didn't open it leaves by plain shots; then the opener. */
  const leave = (w: Watch, who: Side[], bad: string[]) => {
    for (const x of who) {
      const g = w.p[x].game;
      const why = stand(w, x, door);
      if (why) { bad.push(`SCRIPT: ${why}`); return; }
      const k = out(g, at, facing(hatchAt(g, door)!));
      const n = w.until(() => room(g) !== at && playing(g), 500, x === "a" ? k : 0, x === "b" ? k : 0);
      const want = doors(g, area)[doors(g, area)[door].dest]?.room;
      if (n < 0) bad.push(`${x} can't leave by it with plain shots (${room(g)} mode ${mode(g)} pose ${poseOf(g)}, held ${w.p[x].together.held}; the other ${room(w.p[other(x)].game)} mode ${mode(w.p[other(x)].game)}; hatch ${JSON.stringify(hatchAt(g, door))})`);
      else if (room(g) !== `${area}:${want}`) bad.push(`${x} came out in ${room(g)}, not ${area}:${want}`);
    }
  };
  CASES.push({ name: `${name}: ${s} opens it, ${o} in the room`, run: (w) => {
    const bad: string[] = [];
    goTo(w, s, area, r); goTo(w, o, area, r);
    const why = stand(w, o, door, 3) ?? stand(w, s, door);
    if (why) return [`SCRIPT: ${why}`];
    if (!opened(w, bad)) return bad;
    if (type > 2) {
      if (mutate) { w.p.la.close(); w.p.lb.close(); } // the news never comes
      // Plain, or already open (the partner's power bomb goes off in your room too).
      const seen = () => hatchAt(w.p[o].game, door);
      const n = w.until(() => seen()?.type === 2 || seen()?.state !== 0, 120);
      if (n < 0) bad.push(`${o} still sees a ${KIND[hatchAt(w.p[o].game, door)?.type ?? 0]} hatch 120 frames later`);
    }
    leave(w, [o, s], bad);
    return [...bad, ...sane(w)];
  } });
  if (type > 2) CASES.push({ name: `${name}: ${s} opens it and leaves, ${o} comes later`, run: (w) => {
    const bad: string[] = [];
    goTo(w, s, area, r); goTo(w, o, 0, 4);
    const why = stand(w, s, door);
    if (why) return [`SCRIPT: ${why}`];
    if (!opened(w, bad)) return bad;
    leave(w, [s], bad);
    w.run(60);
    if (!bitOpen(w.p[o].game, area, door)) bad.push(`${o}'s world doesn't have it open`);
    if (mutate) setBit(w.p[o].game, area, door);
    goTo(w, o, area, r);
    if (hatchAt(w.p[o].game, door)?.type !== 2) bad.push(`${o} finds a ${KIND[hatchAt(w.p[o].game, door)?.type ?? 0]} hatch`);
    leave(w, [o], bad);
    // The way back: its other side is open to both too.
    const back = doors(w.p[o].game, area)[door].dest;
    for (const x of ["a", "b"] as const) { const h = hatchAt(w.p[x].game, back); if (h && h.type !== 2) bad.push(`${x} sees the other side as ${KIND[h.type]}`); }
    return [...bad, ...sane(w)];
  } });
}
// Both at once. Plain hatches, three pairs of rooms.
for (const [area, r, door] of [[0, 4, 13], [0, 20, 43], [3, 4, 10]]) {
  const at = `${area}:${r}`;
  for (const lag of [0, 3, 12, 30, 60]) CASES.push({ name: `both through ${at} door ${door}, b ${lag} frames behind`, run: (w) => {
    const A = w.p.a.game, B = w.p.b.game;
    goTo(w, "a", area, r); goTo(w, "b", area, r);
    const why = stand(w, "a", door) ?? stand(w, "b", door);
    if (why) return [`SCRIPT: ${why}`];
    const dir = facing(hatchAt(A, door)!), ka = out(A, at, dir), kb = out(B, at, dir);
    const n = w.until(() => room(A) !== at && room(B) !== at && playing(A) && playing(B), 700, ka, (i) => (i < lag ? 0 : kb(i - lag)));
    if (n < 0) return [`not both through: a ${room(A)}, b ${room(B)}`];
    return [...(room(A) !== room(B) ? [`apart: ${room(A)} and ${room(B)}`] : []), ...sane(w)];
  } });
  for (const lag of [0, 3, 12, 30, 60]) CASES.push({ name: `opposite ways through ${at} door ${door}, b ${lag} frames behind`, run: (w) => {
    const A = w.p.a.game, B = w.p.b.game, D = doors(A, area), back = D[door].dest, to = `${area}:${D[back].room}`;
    goTo(w, "a", area, r); goTo(w, "b", area, D[back].room);
    const why = stand(w, "a", door) ?? stand(w, "b", back);
    if (why) return [`SCRIPT: ${why}`];
    const ka = out(A, at, facing(hatchAt(A, door)!)), kb = out(B, to, facing(hatchAt(B, back)!));
    const n = w.until(() => room(A) === to && room(B) === at && playing(A) && playing(B), 700, ka, (i) => (i < lag ? 0 : kb(i - lag)));
    if (n < 0) return [`didn't swap: a ${room(A)}, b ${room(B)}`];
    return sane(w);
  } });
}
// Locked until an event: shut to both, and open to both on the next visit once one has the event.
for (const s of ["a", "b"] as const) CASES.push({ name: `locked by an event (1:4 door 17): ${s} has the event`, run: (w) => {
  const A = w.p.a.game, B = w.p.b.game, bad: string[] = [], o = other(s);
  const lock = (g: Game) => hatchAt(g, 17)?.locked ?? -1;
  goTo(w, "a", 1, 4); goTo(w, "b", 1, 4);
  if (!lock(A) || !lock(B)) bad.push(`not locked at first: a ${lock(A)} b ${lock(B)}`);
  for (const x of ["a", "b"] as const) { const why = stand(w, x, 17); if (why) return [`SCRIPT: ${why}`]; press(w, x, 6, Key.R); press(w, x, 2, Key.R | Key.B); w.run(60); if (hatchAt(w.p[x].game, 17)?.state !== 0) bad.push(`${x}'s shot opened a locked hatch`); }
  setEvent(w.p[s].game, G.EVENT_ACID_WORM_KILLED); // set-up: as the fight would
  w.run(60);
  goTo(w, o, 1, 0); goTo(w, s, 1, 0); goTo(w, o, 1, 4); goTo(w, s, 1, 4);
  if (lock(A) || lock(B)) bad.push(`still locked after the event: a ${lock(A)} b ${lock(B)}`);
  return [...bad, ...sane(w)];
} });

const results: boolean[] = [];
for (const [n, c] of CASES.entries()) {
  if (n % part[1] !== part[0] || (only.length && !only.some((q) => c.name.includes(q)))) continue;
  const w = await watchedPair({}, undefined, log);
  w.label = c.name;
  gear(w.p.a.game, GEAR); gear(w.p.b.game, GEAR);
  const clipA = new Clip(1600), clipB = new Clip(1600);
  w.clipA = clipA; w.clipB = clipB;
  let bad: string[];
  try { bad = c.run(w); } catch (e) { bad = [`SCRIPT: ${(e as Error).message}`]; }
  for (const f of w.failures) bad.push(`watch: ${f.key.split("|")[1]} ${f.what}`);
  if (bad.length || only.length) {
    const tag = c.name.replace(/[^a-zA-Z0-9]+/g, "_").slice(0, 60);
    clipA.sheet(`sys_door_${tag}_A`, 20); clipB.sheet(`sys_door_${tag}_B`, 20);
  }
  log(`${bad.length ? "FAIL" : "ok  "} ${c.name}${bad.length ? ": " + bad.join(" | ") : ""}`);
  results.push(!bad.length);
  w.p.done();
}
log(`\n== ${results.filter(Boolean).length} of ${results.length} ok (part ${part.join("/")}${mutate ? ", mutated" : ""})`);
process.exit(results.every(Boolean) ? 0 : 1);
