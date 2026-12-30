// Sweep: deaths in awkward places and moments (#63, D38). A falls to real damage (Kraid's acid)
// and should be up again beside B, full, free to move, whatever B was doing: under water, in
// acid, in a tunnel as a ball, on an elevator, mid-door, paused, saving, taking an item, falling too.
//   node harness/playthrough/sys_revive.ts [text in a case's name ...] [part/of]
import { G, Key, warp, playing, gear, LATE, pos, room, poseOf, mode, energy, placeAt, isSolid, inWall, POSE, watchedPair, logger, Clip, type Watch } from "./sys_lib.ts";
import type { Game } from "../lib.ts";

const args = process.argv.slice(2);
const part = (args.find((a) => /^\d+\/\d+$/.test(a)) ?? "0/1").split("/").map(Number);
const every = Number(args.find((a) => a.startsWith("every="))?.slice(6) ?? 20), from = Number(args.find((a) => a.startsWith("from="))?.slice(5) ?? 0); // the sheets' frames
const only = args.filter((a) => !/^\d+\/\d+$/.test(a) && !a.includes("="));
const { log } = logger(`sys_revive_${part[0]}`);

const dying = (g: Game) => g.read16(G.gSubGameMode1) === G.SUB_GAME_MODE_DYING && poseOf(g) === G.SPOSE_DYING;
const over = (g: Game) => g.read16(G.gMainGameMode) === G.GM_GAMEOVER;
const revives = (g: Game) => g.read8(G.COOP_STATE + G.COOP_STATE_REVIVES);
const maxE = (g: Game) => g.read16(G.gEquipment + G.EQ_MAX_ENERGY);
const ACID = { area: 1, room: 5, x: 13, y: 19 };

/** Set-up: a Samus with nothing on, 1 energy, over the acid; the acid does the rest. */
function intoAcid(w: Watch, side: "a" | "b", x = ACID.x): void {
  const g = w.p[side].game;
  if (room(g) !== "1:5") warp(g, ACID.area, ACID.room, 0xff, () => w.step());
  gear(g, { energy: 299, missiles: 20, beams: 0, misc: 0x40 });
  g.write16(G.gEquipment + G.EQ_CUR_ENERGY, 1);
  placeAt(g, x * 16 + 8, (ACID.y + 1) * 16 - 1);
}
const inRoom = (w: Watch, side: "a" | "b", a: number, r: number, x?: number, y?: number) => {
  const g = w.p[side].game;
  warp(g, a, r, 0xff, () => w.step());
  w.run(20);
  if (x !== undefined) { placeAt(g, x * 16 + 8, (y! + 1) * 16 - 0.25); w.run(20); }
};
/** A falls; runs until her death is on. */
function fall(w: Watch): boolean {
  intoAcid(w, "a");
  return w.until(() => dying(w.p.a.game), 200) >= 0;
}
const B = (k: number): [number, number] => [0, k];

interface Case {
  name: string;
  /** B's place and state, then A falls. Returns what's wrong with the set-up, if anything. */
  before: (w: Watch) => string | void;
  /** B's keys from A's fall on (frame i). */
  keys?: (i: number, w: Watch) => number;
  /** Anything instead of the usual checks. */
  instead?: (w: Watch) => string[];
  /** Up within this many frames of the fall. */
  within?: number;
  /** A gets up on a save station: she's asked too, and answers. */
  station?: boolean;
  /** B is in a tunnel: A gets up at B's last standing spot in the room. */
  tunnel?: boolean;
  /** B's room may hurt: don't ask for full energy after a while. */
  hurts?: boolean;
}

/** Walks right through a hatch, shooting it open. */
const through = (i: number, dir = Key.Right) => dir | (i % 16 < 2 ? Key.B : 0) | (i % 60 > 36 ? Key.A : 0);
const ride = (w: Watch) => (i: number) => {
  const g = w.p.b.game, x = pos(g).x, at = 9 * 16 + 8;
  if (poseOf(g) === G.SPOSE_USING_AN_ELEVATOR) return 0;
  return Math.abs(x - at) > 3 ? (x < at ? Key.Right : Key.Left) : i % 20 < 10 ? Key.Down : 0;
};
const doorCase = (t: number): Case => ({
  name: `B goes through a door ${t} frames after A falls`,
  before: (w) => { inRoom(w, "b", 0, 4); w.run(6, ...B(Key.Left)); return fall(w) ? undefined : "A didn't fall"; },
  keys: (i, w) => (i < t || room(w.p.b.game) !== "0:4" ? 0 : through(i - t)),
});
const secondFall = (t: number): Case => ({
  name: `B falls ${t} frames after A`,
  before: (w) => { inRoom(w, "b", 1, 5); gear(w.p.b.game, { energy: 299, missiles: 20 }); return fall(w) ? undefined : "A didn't fall"; },
  instead: (w) => {
    const bad: string[] = [], a = w.p.a.game, b = w.p.b.game;
    w.run(t);
    intoAcid(w, "b", 22);
    if (w.until(() => dying(b), 300) < 0) return [`SCRIPT: B didn't fall (${room(b)} ${mode(b)} energy ${energy(b)})`];
    // Either someone stands and both end up playing, or both see the Game Over and may continue.
    const r = w.until(() => (playing(a) && playing(b) && !dying(a) && !dying(b)) || (over(a) && over(b)), 2400);
    if (r < 0) return [`stuck: A ${mode(a)} pose ${poseOf(a)}, B ${mode(b)} pose ${poseOf(b)}`];
    if (over(a)) {
      const c = w.until(() => playing(a) && playing(b) && !over(a), 6000, (i) => (i > 200 && i % 30 < 3 ? Key.A : 0), (i) => (i > 200 && i % 30 < 3 ? Key.A : 0));
      if (c < 0) bad.push(`no Continue from both down: A ${mode(a)} B ${mode(b)}`);
      log(`   both down: Game Over in both, continued after ${c} frames (A ${room(a)}, B ${room(b)})`);
    } else log(`   both up after ${r} frames (A ${room(a)} ${revives(a)} revives, B ${room(b)} ${revives(b)})`);
    w.run(200);
    if (!playing(a) || !playing(b)) bad.push(`not both playing after: A ${mode(a)} B ${mode(b)}`);
    return bad;
  },
});
/** The first ball tunnel in the room: a cell with a floor and a ceiling and open cells beside it. */
function tunnel(g: Game): { x: number; y: number } | null {
  const T = (x: number, y: number) => !isSolid(g, x, y) && isSolid(g, x, y + 1) && isSolid(g, x, y - 1);
  for (let y = 4; y < 60; y++) for (let x = 4; x < 100; x++) if (T(x, y) && T(x + 1, y) && T(x + 2, y) && T(x + 3, y)) return { x: x + 1, y };
  return null;
}
const ball = (w: Watch) => { for (let i = 0; i < 3 && ![POSE.MORPH_BALL, POSE.ROLLING].includes(poseOf(w.p.b.game) as 17); i++) { w.run(4, ...B(Key.Down)); w.run(8); } };

/** B opens 0:4's right door standing, curls up and rolls through it. */
function rollThrough(w: Watch, a = 0, r = 4, door = 0xff, to = "0:3"): string | void {
  const b = w.p.b.game;
  warp(b, a, r, door, () => w.step());
  w.run(20);
  const x0 = pos(b).x;
  w.until(() => pos(b).x < x0 - 30, 200, 0, Key.Left);
  w.run(6, ...B(Key.Right)); w.run(4, ...B(Key.B)); w.run(20);
  ball(w);
  if (w.until(() => room(b) === to && playing(b), 500, 0, Key.Right) < 0) return `B never rolled through (${room(b)} ${pos(b).x | 0} pose ${poseOf(b)})`;
  w.run(20);
}

const CASES: Case[] = [
  { name: "B on dry ground in the same room", before: (w) => { inRoom(w, "b", 1, 5); return fall(w) ? undefined : "A didn't fall"; } },
  { name: "A falls as a ball in the acid", before: (w) => {
    inRoom(w, "b", 1, 5);
    intoAcid(w, "a");
    w.p.a.game.write16(G.gEquipment + G.EQ_CUR_ENERGY, 12); // enough to curl up in
    w.run(4, Key.Down); w.run(6); w.run(4, Key.Down);
    return w.until(() => dying(w.p.a.game), 400) >= 0 ? undefined : "A didn't fall";
  } },
  { name: "B under water", before: (w) => { inRoom(w, "b", 5, 7, 38, 28); return fall(w) ? undefined : "A didn't fall"; } },
  { name: "B standing in the acid", hurts: true, before: (w) => { inRoom(w, "b", 1, 5, 22, 19); return fall(w) ? undefined : "A didn't fall"; } },
  { name: "B jumping as A gets up", before: (w) => { inRoom(w, "b", 0, 4); return fall(w) ? undefined : "A didn't fall"; }, keys: (i) => (i % 50 < 30 ? Key.A : 0) },
  { name: "B in a ball tunnel they crawled into", tunnel: true, before: (w) => {
    inRoom(w, "b", 3, 10);
    const t = tunnel(w.p.b.game);
    if (!t) return "no tunnel";
    ball(w); placeAt(w.p.b.game, t.x * 16 + 8, (t.y + 1) * 16 - 0.25); w.run(30);
    log(`   B at ${pos(w.p.b.game).x | 0},${pos(w.p.b.game).y | 0} pose ${poseOf(w.p.b.game)} (tunnel ${t.x},${t.y})`);
    return fall(w) ? undefined : "A didn't fall";
  } },
  { name: "B rolled through a door as a ball, never stood up since", before: (w) => {
    const why = rollThrough(w);
    if (why) return why;
    log(`   B in ${room(w.p.b.game)} pose ${poseOf(w.p.b.game)}`);
    return fall(w) ? undefined : "A didn't fall";
  } },
  { name: "B in a tunnel, a ball since the door", before: (w) => {
    const why = rollThrough(w, 3, 9, 25, "3:10"), b = w.p.b.game;
    if (why) return why;
    const t = tunnel(b); // set-up: straight into the room's tunnel, a ball all the way
    if (!t) return `no tunnel in ${room(b)}`;
    placeAt(b, t.x * 16 + 8, (t.y + 1) * 16 - 0.25); w.run(30);
    log(`   B in ${room(b)} at ${pos(b).x | 0},${pos(b).y | 0} pose ${poseOf(b)}`);
    return fall(w) ? undefined : "A didn't fall";
  } },
  ...[0, 40, 80, 120, 160].map((t): Case => ({ name: `B sets off on an elevator ${t} frames after A falls`, within: 2400, before: (w) => {
    inRoom(w, "b", 0, 8, 9, 9);
    return fall(w) ? undefined : "A didn't fall";
  }, keys: (i, w) => (i < t || room(w.p.b.game) !== "0:8" ? 0 : ride(w)(i)) })),
  { name: "B on the pause map for 15 s", within: 1800, before: (w) => { inRoom(w, "b", 0, 4); return fall(w) ? undefined : "A didn't fall"; },
    keys: (i) => ((i >= 30 && i < 33) || (i >= 930 && i < 933) ? Key.Start : 0) },
  { name: "B answering a save station", before: (w) => {
    inRoom(w, "b", 0, 34, 10, 8);
    return fall(w) ? undefined : "A didn't fall";
  }, station: true, keys: (i) => (i > 60 && i % 40 < 3 && i < 700 ? Key.A : 0), within: 1200 },
  { name: "B taking a tank", before: (w) => {
    inRoom(w, "b", 0, 1);
    if (!fall(w)) return "A didn't fall";
    w.run(100);
    placeAt(w.p.b.game, 13 * 16 + 8, 8 * 16 - 0.25);
  }, keys: (i) => (i > 300 && i % 30 < 3 && i < 900 ? Key.A : 0), within: 1800 },
  ...[0, 40, 80, 110, 125, 140, 170, 200].map(doorCase),
  ...[0, 60, 130, 160, 220, 300].map(secondFall),
];

const results: { ok: boolean; line: string }[] = [];
for (const [n, c] of CASES.entries()) {
  if (n % part[1] !== part[0] || (only.length && !only.some((o) => c.name.includes(o)))) continue;
  const w = await watchedPair({}, undefined, log);
  w.label = c.name;
  const a = w.p.a.game, b = w.p.b.game, bad: string[] = [];
  gear(b, LATE);
  w.equipment = false; // (set-up gives them different things)
  const clipA = new Clip(1600), clipB = new Clip(1600);
  let note = "";
  try {
    const setup = c.before(w);
    w.clipA = clipA; w.clipB = clipB;
    if (setup) bad.push(`SCRIPT: ${setup}`);
    else if (c.instead) bad.push(...c.instead(w));
    else {
      const r0 = revives(a);
      let sawOver = false, i = 0;
      const max = c.within ?? 900;
      for (; i < max && !(revives(a) > r0 && playing(a) && !dying(a)); i++) {
        w.step(0, c.keys?.(i, w) ?? 0);
        sawOver ||= over(a);
      }
      if (i >= max) bad.push(`A never got up (${mode(a)} pose ${poseOf(a)}; B ${room(b)} ${mode(b)} pose ${poseOf(b)})`);
      else {
        const at = pos(a), from = pos(b), e = energy(a);
        const dx = at.x - from.x, dy = at.y - from.y;
        note = `up after ${i} frames in ${room(a)} (B ${room(b)} pose ${poseOf(b)}), off by ${dx | 0},${dy | 0}, energy ${e}/${maxE(a)}${sawOver ? ", past the Game Over screen" : ""}`;
        // B may have moved on or gone on through the door: then only sane, not beside.
        if (!c.keys && (room(a) !== room(b) || (!c.tunnel && Math.abs(dx) > 40) || (!c.tunnel && Math.abs(dy) > 40))) bad.push("not beside B");
        if (e !== maxE(a) && !c.hurts) bad.push("not full");
        if (inWall(a)) bad.push(`in a wall at ${at.x | 0},${at.y | 0}`);
        for (let k = 0; k < 90; k++) w.step(0, c.keys?.(i + k, w) ?? 0);
        if (c.station) w.until(() => poseOf(a) !== G.SPOSE_SAVING_LOADING_GAME && i > 0, 900, (k) => (k % 40 < 3 ? Key.A : 0));
        const p0 = pos(a);
        let span = 0;
        for (const dir of [Key.Left, Key.Right]) for (let k = 0; k < 60; k++) { w.step(dir | (k > 30 ? Key.A : 0), 0); span = Math.max(span, Math.abs(pos(a).x - p0.x), Math.abs(pos(a).y - p0.y)); }
        if (span < 12 && playing(a)) bad.push(`A can't move after (${span | 0} px)`);
        w.run(120);
        if (!playing(a) && a.read16(G.gMainGameMode) !== G.GM_INGAME) bad.push(`A not in play after (${mode(a)})`);
        if (revives(a) > r0 + 1) bad.push(`A fell ${revives(a) - r0} times`);
      }
    }
  } catch (e) { bad.push(`SCRIPT: ${(e as Error).message}`); }
  for (const f of w.failures) bad.push(`watch: ${f.key.split("|")[1]} ${f.what}`);
  const tag = c.name.replace(/[^a-zA-Z0-9]+/g, "_").slice(0, 40);
  clipA.sheet(`sys_revive_${tag}_A`, every, from, from + every * 48); clipB.sheet(`sys_revive_${tag}_B`, every, from, from + every * 48);
  const line = `${bad.length ? "FAIL" : "ok  "} ${c.name}: ${note}${bad.length ? " " + bad.join(" | ") : ""}`;
  log(line);
  results.push({ ok: !bad.length, line });
  w.p.done();
}
log(`\n== ${results.filter((r) => r.ok).length} of ${results.length} ok (part ${part.join("/")})`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
