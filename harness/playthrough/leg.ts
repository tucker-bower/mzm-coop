// The shared runner for playthrough legs (issue #63): two linked games, set-up helpers (the
// only memory writes a leg may make, at its start), a pilot per Samus and a Duo to move them
// together, the invariant Watch on every frame, a log of what happened (rooms, pickups and who
// took them, bosses, co-op features used, assists, failures), clips of co-op moments, and the
// exit code.
//
//   const leg = await Leg.start("leg1", { seed: 1 });
//   await leg.go({ goal: (g) => doorGoal(g, 1) });      // both, together
//   leg.feature("warp to partner");  leg.assist("0:3", "why");  leg.clip("name")
//   leg.finish({ room: ..., equipment: ..., events: ... })  // prints the log, exits
import { mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { linkedPair, ready, G, ROOT, playing, sprites, type Game } from "../lib.ts";
import { Mailbox } from "../../web/src/link/mailbox.ts";
import { defaults, type Values } from "../../web/src/settings.ts";
import { Pilot, initPilots, abilities, type Goal } from "./pilot.ts";
import { Duo, type DuoGoal } from "./pair.ts";
import { Watch } from "./watch.ts";
import { roomKey, samus, areaDoors, doorTarget, area, roomNo } from "./room.ts";

export const OUTDIR = join(ROOT, "harness", "playthrough", "out");
export const FFMPEG = join(process.env.HOME ?? "", "trailer-tools", "ffmpeg");

export const BEAM = { LONG: 1, ICE: 2, WAVE: 4, PLASMA: 8, CHARGE: 16, BOMBS: 128 };
export const MISC = { HIJUMP: 1, SPEED: 2, SPACE: 4, SCREW: 8, VARIA: 16, GRAVITY: 32, MORPH: 64, GRIP: 128 };
export interface Gear { energy?: number; missiles?: number; supers?: number; pbs?: number; beams?: number; misc?: number }

/** Set-up only: equipment, owned and switched on. */
export function gear(g: Game, q: Gear): void {
  const E = G.gEquipment;
  if (q.energy !== undefined) { g.write16(E + G.EQ_MAX_ENERGY, q.energy); g.write16(E + G.EQ_CUR_ENERGY, q.energy); }
  if (q.missiles !== undefined) { g.write16(E + G.EQ_MAX_MISSILES, q.missiles); g.write16(E + G.EQ_CUR_MISSILES, q.missiles); }
  if (q.supers !== undefined) { g.write8(E + G.EQ_MAX_SUPERS, q.supers); g.write8(E + 10, q.supers); }
  if (q.pbs !== undefined) { g.write8(E + G.EQ_MAX_PBS, q.pbs); g.write8(E + G.EQ_CUR_PBS, q.pbs); }
  if (q.beams !== undefined) { g.write8(E + G.EQ_BEAMS, q.beams); g.write8(E + G.EQ_BEAMS_ON, q.beams); }
  if (q.misc !== undefined) { g.write8(E + G.EQ_SUIT, q.misc); g.write8(E + G.EQ_SUIT_ON, q.misc); }
}
/** Set-up only: a story event in a file. */
export const setEvent = (g: Game, e: number) => g.write32(G.gEventsTriggered + (e >> 5) * 4, g.read32(G.gEventsTriggered + (e >> 5) * 4) | (1 << (e & 31)));
export const hasEvent = (g: Game, e: number) => ((g.read32(G.gEventsTriggered + (e >> 5) * 4) >>> (e & 31)) & 1) === 1;

export function gearOf(g: Game) {
  const E = G.gEquipment;
  return {
    energy: g.read16(E + G.EQ_MAX_ENERGY), missiles: g.read16(E + G.EQ_MAX_MISSILES), supers: g.read8(E + G.EQ_MAX_SUPERS),
    pbs: g.read8(E + G.EQ_MAX_PBS), beams: g.read8(E + G.EQ_BEAMS), misc: g.read8(E + G.EQ_SUIT),
  };
}

/** A rolling window of the picture, saved as a clip and contact sheet when a moment happens. */
class Clips {
  private buf: Uint8Array[][] = [[], []];
  private pending: { name: string; who: number; frames: Uint8Array[]; left: number }[] = [];
  saved: string[] = [];
  readonly keep: number;
  enabled: boolean;
  constructor(keep = 180) {
    this.keep = keep;
    this.enabled = process.env.CLIPS !== "0" && spawnSync(FFMPEG, ["-version"]).status === 0;
  }
  grab(games: Game[]): void {
    if (!this.enabled) return;
    for (const [i, g] of games.entries()) {
      const v = g.video();
      const rgb = new Uint8Array(240 * 160 * 3);
      for (let s = 0, d = 0; s < v.length; s += 4) { rgb[d++] = v[s]; rgb[d++] = v[s + 1]; rgb[d++] = v[s + 2]; }
      this.buf[i].push(rgb);
      if (this.buf[i].length > this.keep) this.buf[i].shift();
      for (const p of this.pending) if (p.who === i && p.left > 0) { p.frames.push(rgb); p.left--; }
    }
    for (const p of this.pending.filter((q) => q.left === 0)) this.write(p.name, p.frames);
    this.pending = this.pending.filter((q) => q.left > 0);
  }
  /** Saves the last `before` frames and the next `after` of a player's view. */
  mark(name: string, who: number, after = 120): void {
    if (!this.enabled) return;
    this.pending.push({ name, who, frames: [...this.buf[who]], left: after });
  }
  flush(): void {
    for (const p of this.pending) this.write(p.name, p.frames);
    this.pending = [];
  }
  private write(name: string, frames: Uint8Array[]): void {
    const dir = join(OUTDIR, "clips");
    mkdirSync(dir, { recursive: true });
    const out = join(dir, `${name}.mp4`);
    const raw = Buffer.concat(frames.map((f) => Buffer.from(f.buffer, f.byteOffset, f.byteLength)));
    spawnSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "240x160",
      "-framerate", "59.7275", "-i", "pipe:0", "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", "-vf", "scale=480:320:flags=neighbor", out], { input: raw, maxBuffer: 1 << 30 });
    spawnSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", out, "-vf",
      "drawtext=text='%{n}':x=4:y=4:fontcolor=yellow:fontsize=20,select='not(mod(n\\,10))',scale=240:160,tile=6x5", "-frames:v", "1", "-q:v", "3", join(dir, `${name}.jpg`)]);
    this.saved.push(out);
  }
}

export type Pair = Awaited<ReturnType<typeof linkedPair>>;

export class Leg {
  readonly name: string;
  readonly seed: number;
  readonly p: Pair;
  readonly A: Game;
  readonly B: Game;
  readonly pa: Pilot;
  readonly pb: Pilot;
  readonly duo: Duo;
  readonly watch: Watch;
  readonly clips = new Clips();
  frame = 0;
  readonly t0 = Date.now();
  log: string[] = [];
  rooms: string[][] = [[], []];
  pickups: string[] = [];
  bosses: string[] = [];
  features = new Map<string, string>();
  assists: string[] = [];
  bugs: string[] = [];
  private lastGear: ReturnType<typeof gearOf>[];
  private lastRoom = ["", ""];
  /** Who touched the last pickup: the game whose own banner/status screen showed it. */
  private bannerSince = [-1, -1];

  private constructor(name: string, p: Pair, seed: number) {
    this.name = name;
    this.seed = seed;
    this.p = p;
    this.A = p.a.game;
    this.B = p.b.game;
    this.pa = new Pilot(this.A, { name: "A", seed: seed * 2 + 1 });
    this.pb = new Pilot(this.B, { name: "B", seed: seed * 2 + 2 });
    this.duo = new Duo(this.pa, this.pb, seed + 11);
    this.watch = new Watch(p.a, p.b);
    this.lastGear = [gearOf(this.A), gearOf(this.B)];
  }

  /** Both players in game on a new file (the `ready` checkpoint), linked as on the couch. */
  static async start(name: string, o: { seed?: number; rules?: Partial<Values> } = {}): Promise<Leg> {
    await initPilots();
    const p = await linkedPair({ ...defaults(), ...(o.rules ?? {}) }, await ready());
    p.run(10);
    const leg = new Leg(name, p, o.seed ?? 1);
    leg.note(`start: both in ${roomKey(leg.A)}; rules ${JSON.stringify(o.rules ?? {})}`);
    return leg;
  }

  note(s: string): void {
    const line = `[${String(this.frame).padStart(6)}] ${s}`;
    this.log.push(line);
    console.log(line);
  }
  feature(name: string, detail = ""): void {
    if (!this.features.has(name)) this.note(`co-op feature: ${name}${detail ? " (" + detail + ")" : ""}`);
    this.features.set(name, detail || this.features.get(name) || `frame ${this.frame}`);
  }
  assist(room: string, why: string): void {
    this.assists.push(`${room}: ${why}`);
    this.note(`ASSIST ${room}: ${why}`);
  }
  bug(s: string): void {
    this.bugs.push(s);
    this.note(`BUG ${s}`);
  }
  clip(name: string, who: "a" | "b" = "a", after = 120): void {
    this.clips.mark(`${this.name}_${name}_${who}`, who === "a" ? 0 : 1, after);
  }

  /** One frame of both games with keys; everything per frame (watch, log, clips) happens here. */
  step(ka = 0, kb = 0): void {
    this.p.step(ka, kb);
    this.frame++;
    this.watch.keys = [ka, kb];
    this.watch.step();
    const games = [this.A, this.B];
    this.clips.grab(games);
    for (const [i, g] of games.entries()) {
      const who = i ? "B" : "A";
      if (playing(g)) {
        const r = roomKey(g);
        if (r !== this.lastRoom[i]) {
          this.lastRoom[i] = r;
          this.rooms[i].push(r);
        }
      }
      const banner = g.read16(G.gMainGameMode) === G.GM_INGAME && g.read8(G.gPreventMovementTimer) > 0 && sprites(g).some((s) => s.id === G.PSPRITE_MESSAGE_BANNER);
      if (banner && this.bannerSince[i] < 0) this.bannerSince[i] = this.frame;
      if (!banner && g.read16(G.gMainGameMode) === G.GM_INGAME && playing(g)) this.bannerSince[i] = -1;
      const now = gearOf(g), was = this.lastGear[i];
      const diff = (Object.keys(now) as (keyof typeof now)[]).filter((k) => now[k] !== was[k]).map((k) => `${k} ${was[k]}->${now[k]}`);
      if (diff.length) {
        const taker = this.bannerSince[i] >= 0 ? who : this.bannerSince[1 - i] >= 0 ? (i ? "A" : "B") : "?";
        this.note(`${who} gear: ${diff.join(", ")} (taken by ${taker}) in ${roomKey(g)}`);
        if (taker === who) this.pickups.push(`${diff.join(", ")} in ${roomKey(g)} by ${who}`);
        this.lastGear[i] = now;
      }
    }
    while (this.reportedFailures < this.watch.failures.length) {
      const f = this.watch.failures[this.reportedFailures++];
      this.note(`INVARIANT ${f.check} [${f.who}] ${f.detail}`);
      for (const w of ["a", "b"] as const) this.clip(`inv_${f.frame}_${f.check.replace(/\W/g, "_")}`, w, 60); // look at it
    }
  }
  private reportedFailures = 0;

  run(n: number, ka = 0, kb = 0): void { for (let i = 0; i < n; i++) this.step(ka, kb); }

  /** Steps until `done` (at most n frames), with keys from `keys()`. Returns whether it happened. */
  until(done: () => boolean, n: number, keys: () => [number, number] = () => [0, 0]): boolean {
    for (let i = 0; i < n; i++) {
      if (done()) return true;
      const [a, b] = keys();
      this.step(a, b);
    }
    return done();
  }

  /** Both players to a goal, together (Duo). On a stuck pilot, assists by moving that Samus to the
   *  goal's door if it is one (logged), else returns false. */
  go(dg: DuoGoal, label = ""): boolean {
    const L = (dg.lead ?? "a") === "a" ? this.A : this.B;
    const goal = dg.goal(L);
    const from = roomKey(L);
    const r = this.duo.run({ ...dg, goal: () => goal }, (ka, kb) => this.step(ka, kb));
    if (r.ok) { this.note(`${label || goal.name}: ok (${r.frames} f) lead ${dg.lead ?? "a"}`); return true; }
    this.note(`${label || goal.name}: STUCK ${r.stuck} after ${r.frames} f in ${roomKey(r.stuck === "b" ? this.B : this.A)} at ${JSON.stringify(samus(r.stuck === "b" ? this.B : this.A))}; moves ${(r.stuck === "b" ? this.pb : this.pa).moves.slice(-10).join(" ")}`);
    return false;
  }

  /** The assist: moves one Samus through a door (the module's warp into the room it leads to). */
  assistDoor(who: "a" | "b", doorId: number, why: string): void {
    const g = who === "a" ? this.A : this.B;
    const d = areaDoors(g, area(g))[doorId];
    const to = doorTarget(g, area(g), d)!;
    this.assist(`${roomKey(g)}`, `${who.toUpperCase()} moved through door ${doorId} to ${to.area}:${to.room}: ${why}`);
    const mb = Mailbox.of(g);
    mb.command(G.COOP_CMD_WARP, to.area, to.room, to.door.id);
    this.until(() => playing(g) && roomKey(g) === `${to.area}:${to.room}`, 900);
  }

  /** The end: prints the log summary and the end state, writes it to out/, exits. */
  finish(o: { reached: boolean; endState?: string }): never {
    this.clips.flush();
    const wf = this.watch.report();
    const lines = [
      `== ${this.name}: ${o.reached ? "REACHED THE END" : "DID NOT REACH THE END"} in ${this.frame} frames (${((Date.now() - this.t0) / 1000).toFixed(0)} s wall)`,
      `rooms A: ${this.rooms[0].join(" ")}`,
      `rooms B: ${this.rooms[1].join(" ")}`,
      `pickups:`, ...this.pickups.map((s) => "  " + s),
      `bosses:`, ...this.bosses.map((s) => "  " + s),
      `co-op features:`, ...[...this.features].map(([k, v]) => `  ${k}: ${v}`),
      `assists (${this.assists.length}):`, ...this.assists.map((s) => "  " + s),
      `invariant failures (${wf.length}):`, ...wf.map((s) => "  " + s),
      `bugs noted:`, ...this.bugs.map((s) => "  " + s),
      `watch stats: ${JSON.stringify(this.watch.stats)}`,
      `clips: ${this.clips.saved.length} in harness/playthrough/out/clips`,
      `end state: ${o.endState ?? ""}`,
      `A ${roomKey(this.A)} ${JSON.stringify(gearOf(this.A))} B ${roomKey(this.B)} ${JSON.stringify(gearOf(this.B))}`,
    ];
    console.log(lines.join("\n"));
    mkdirSync(OUTDIR, { recursive: true });
    writeFileSync(join(OUTDIR, `${this.name}.log`), [...this.log, "", ...lines].join("\n") + "\n");
    process.exit(o.reached && wf.length === 0 ? 0 : 1);
  }
}

export { abilities, roomKey, samus, area, roomNo, type Goal };
