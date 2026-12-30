// Leg 4's runner: the two games on leg.ts's Leg (watch, log, clips), moved by leg4_nav.ts along a
// route of doors. Either leads (they take turns), whoever is ahead waits unless pirates are after
// them, and a revive beside the partner picks the route up from that room. For development, the
// states at each room can be kept in out/ (git-ignored) to start again from there: SAVE=1.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { G, Key, playing, screenshot, sprites, type Game } from "../lib.ts";
import { Leg, OUTDIR, roomKey, samus } from "./leg.ts";
import { doorGoal, pointGoal, type Goal } from "./pilot.ts";
import { areaDoors, doorTarget, roomNo, area, energy, pose, onGround } from "./room.ts";
import { Nav, initNav, alarm, pirates } from "./leg4_nav.ts";
import { psprite } from "./leg4_ids.ts";

export const dying = (g: Game) => pose(g) === G.SPOSE_DYING || g.read16(G.gSubGameMode1) === G.SUB_GAME_MODE_DYING;

export interface TravelOpts {
  /** Frames before a room counts as stuck, for the pair. */
  max?: number;
  /** Apart: neither waits for the other. */
  apart?: boolean;
  /** Called every frame; true ends the travel early. */
  until?: () => boolean;
}

export class Run4 {
  readonly leg: Leg;
  readonly na: Nav;
  readonly nb: Nav;
  deaths = [0, 0];
  private wasDying = [false, false];
  private alarmOn = false;
  alarms = 0;
  constructor(leg: Leg, seed: number) {
    this.leg = leg;
    const o = { stealth: 12, frames: 12000, shoot: false };
    this.na = new Nav(leg.A, { ...o, name: "A", seed: seed * 2 + 1 });
    this.nb = new Nav(leg.B, { ...o, name: "B", seed: seed * 2 + 2 });
  }
  static async start(name: string, seed: number): Promise<Run4> {
    await initNav();
    return new Run4(await Leg.start(name, { seed }), seed);
  }
  games(): [Game, Game] { return [this.leg.A, this.leg.B]; }

  /** One frame, with the leg's bookkeeping (deaths, alarms). */
  step(ka = 0, kb = 0): void {
    const L = this.leg;
    L.step(ka, kb);
    this.games().forEach((g, i) => {
      const d = dying(g);
      if (d && !this.wasDying[i]) { this.deaths[i]++; L.note(`${"AB"[i]} died in ${roomKey(g)}`); L.clip(`death${this.deaths[0] + this.deaths[1]}`, i ? "b" : "a", 400); }
      if (!d && this.wasDying[i] && playing(g)) L.note(`${"AB"[i]} is up again in ${roomKey(g)} at ${JSON.stringify(samus(g))}, energy ${energy(g)}; partner at ${roomKey(this.games()[1 - i])} ${JSON.stringify(samus(this.games()[1 - i]))}`);
      if (d || playing(g)) this.wasDying[i] = d;
    });
    const on = alarm(L.A) > 0 || alarm(L.B) > 0;
    if (on && !this.alarmOn) { this.alarms++; L.note(`alarm (A in ${roomKey(L.A)} ${alarm(L.A)}, B in ${roomKey(L.B)} ${alarm(L.B)})`); }
    this.alarmOn = on;
  }
  run(n: number, ka = 0, kb = 0): void { for (let i = 0; i < n; i++) this.step(ka, kb); }

  save(tag: string): void {
    if (process.env.SAVE !== "1") return;
    mkdirSync(join(OUTDIR, "leg4"), { recursive: true });
    this.games().forEach((g, i) => { writeFileSync(join(OUTDIR, "leg4", `${tag}_${"ab"[i]}.st`), g.saveState()); writeFileSync(join(OUTDIR, "leg4", `${tag}_${"ab"[i]}.sav`), g.saveData()); });
  }
  load(tag: string): boolean {
    const f = (i: number, e: string) => join(OUTDIR, "leg4", `${tag}_${"ab"[i]}.${e}`);
    if (!existsSync(f(0, "st"))) return false;
    this.games().forEach((g, i) => { g.loadState(readFileSync(f(i, "st"))); g.restoreSaveData(readFileSync(f(i, "sav"))); });
    this.run(20);
    this.leg.note(`resumed at ${tag}: A ${roomKey(this.leg.A)} B ${roomKey(this.leg.B)} (development only)`);
    return true;
  }

  /** Both along `doors` (Chozodia's door ids, in order), together. */
  travel(doors: number[], o: TravelOpts = {}): boolean {
    const L = this.leg, gs = this.games(), navs = [this.na, this.nb];
    const all = areaDoors(L.A, 6);
    const rooms = [...doors.map((d) => all[d].room), doorTarget(L.A, 6, all[doors[doors.length - 1]])!.room];
    const idx = [-1, -1], delay = [0, 0], waited = [0, 0], since = [L.frame, L.frame];
    const last = rooms.length - 1;
    while (true) {
      const keys = [0, 0];
      gs.forEach((g, i) => {
        if (!playing(g) || area(g) !== 6) return;
        const at = rooms.indexOf(roomNo(g));
        if (at < 0 || at === idx[i]) return;
        if (idx[i] >= 0) L.note(`${"AB"[i]} ${rooms[idx[i]]} -> ${rooms[at]} (${L.frame - since[i]} f, energy ${energy(g)}, plans ${navs[i].plans})`);
        idx[i] = at;
        since[i] = L.frame;
        waited[i] = 0;
        delay[i] = at % 2 === i ? 0 : 35;
        navs[i].setGoal(at < last ? doorGoal(g, doors[at]) : null);
        if (idx[0] === idx[1]) this.save(`r${rooms[at]}`);
      });
      if (o.until?.()) return true;
      if (idx[0] === last && idx[1] === last) return true;
      const v = navs.map((n) => (n.goal ? n.value() : 0));
      gs.forEach((g, i) => {
        const n = navs[i], j = 1 - i;
        if (idx[i] < 0 || idx[i] === last || !n.goal) { keys[i] = n.hold(); return; }
        if (delay[i] > 0) { delay[i]--; keys[i] = n.hold(); return; }
        const ahead = idx[i] > idx[j] || (idx[i] === idx[j] && v[i] < v[j] - 9 && v[j] < Infinity);
        const chased = alarm(g) > 0 && pirates(g).length > 0;
        if (!o.apart && ahead && !chased && n.between && onGround(g) && waited[i] < 60 * 40) { waited[i]++; keys[i] = n.hold(); return; }
        keys[i] = n.keys();
      });
      // The scenes on the way want a button now and then.
      this.step(...(keys.map((k, i) => (gs[i].read16(G.gMainGameMode) === G.GM_CUTSCENE && L.frame % 60 < 3 ? Key.A : k)) as [number, number]));
      for (const i of [0, 1]) if (L.frame - since[i] > (o.max ?? 60 * 90) && idx[i] !== last && idx[i] <= idx[1 - i]) {
        L.note(`STUCK ${"AB"[i]} in ${roomKey(gs[i])} at ${JSON.stringify(samus(gs[i]))} pose ${pose(gs[i])} value ${v[i].toFixed(1)} mode ${gs[i].read16(G.gMainGameMode)}; ${navs[i].moves.slice(-10).join(" ")}`);
        screenshot(gs[i], join(OUTDIR, `leg4_stuck_${"ab"[i]}.png`));
        return false;
      }
      if (gs.some((g) => g.read16(G.gMainGameMode) === G.GM_GAMEOVER)) { L.note("GAME OVER"); return false; }
    }
  }
  /** One of them to a goal while the other gets `other`'s keys. */
  solo(i: number, goal: Goal, other: () => number = () => 0, max = 60 * 60): boolean {
    const n = [this.na, this.nb][i];
    n.setGoal(goal);
    for (let f = 0; f < max; f++) {
      const k = n.keys(), q = other();
      if (n.reached) return true;
      this.step(i ? q : k, i ? k : q);
    }
    return false;
  }
  /** `i` stands on this room's save platform and says yes; the partner's file is saved too. */
  savePlatform(i: number): boolean {
    const L = this.leg, g = this.games()[i], other = this.games()[1 - i];
    const at = sprites(g).find((s) => !s.secondary && s.id === psprite("SAVE_PLATFORM_CHOZODIA"));
    if (!at) { L.note(`no save platform in ${roomKey(g)}`); return false; }
    const joint = () => other.read16(G.COOP_STATE + G.COOP_STATE_JOINT_SAVES);
    const cursor = () => sprites(g).find((s) => s.secondary && s.id === G.SSPRITE_SAVE_YES_NO_CURSOR);
    const e0 = this.games().map(energy), j0 = joint();
    if (!L.until(() => alarm(g) === 0, 1200)) L.note("the alarm never ended");
    if (!this.solo(i, pointGoal(at.x * 16, (at.y - 1) * 16, 3, "platform"))) { L.note(`${"AB"[i]} couldn't get to the platform`); return false; }
    // The platform fills her energy, says so in a banner (A), then asks.
    if (!L.until(() => !!cursor(), 900, () => [this.na.hold(), this.nb.hold()])) { L.note(`no save prompt (samus ${JSON.stringify(samus(g))}, platform ${at.x},${at.y})`); return false; }
    this.run(40);
    L.clip(`save_${roomNo(g)}`, "a", 300); L.clip(`save_${roomNo(g)}`, "b", 300);
    this.run(3, i ? 0 : Key.A, i ? Key.A : 0);
    const ok = L.until(() => joint() > j0 && !cursor(), 400);
    L.until(() => this.games().every((q) => onGround(q) && pose(q) !== G.SPOSE_SAVING_LOADING_GAME) && !sprites(g).some((s) => s.id === psprite("MESSAGE_BANNER")), 600, () => [this.na.hold(), this.nb.hold()]);
    L.note(`${"AB"[i]} saved in ${roomKey(g)}; the partner's file ${ok ? "too" : "NOT saved"}; energy ${e0} -> ${this.games().map(energy)}`);
    return ok;
  }
}
