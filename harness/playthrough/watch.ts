// Invariants checked on every frame of a playthrough (issue #63): shared state agrees, each game
// draws the partner when (and only when) they share a room, nothing soft-locks or freezes,
// energy and ammo stay sane, and no garbage flashes through a room load. `Watch.step()` after
// each frame of both games; `failures` collects what broke, with frame numbers and context.
import { createHash } from "node:crypto";
import { G, playing, brightness, Region, type Game } from "../lib.ts";
import type { CoopHost } from "../../web/src/link/host.ts";

export interface Failure { frame: number; check: string; who: string; detail: string }

const words = (g: Game, base: number, n: number) => Array.from({ length: n }, (_, i) => g.read32(base + 4 * i) >>> 0);
const eq = (g: Game) => {
  const E = G.gEquipment;
  return {
    maxEnergy: g.read16(E + G.EQ_MAX_ENERGY), maxMissiles: g.read16(E + G.EQ_MAX_MISSILES),
    maxSupers: g.read8(E + G.EQ_MAX_SUPERS), maxPbs: g.read8(E + G.EQ_MAX_PBS),
    beams: g.read8(E + G.EQ_BEAMS), misc: g.read8(E + G.EQ_SUIT),
    energy: g.read16(E + G.EQ_CUR_ENERGY), missiles: g.read16(E + G.EQ_CUR_MISSILES),
    supers: g.read8(E + 10), pbs: g.read8(E + G.EQ_CUR_PBS),
  };
};
/** Story events both files should share (not the file's difficulty, not Deorem's place: D43). */
const PER_FILE = new Set([G.EVENT_EASY, G.EVENT_HARD, G.EVENT_DEOREM_FIRST, G.EVENT_DEOREM_SECOND]);
function sharedEvents(g: Game): number[] {
  const w = words(g, G.gEventsTriggered, 8);
  for (const e of PER_FILE) w[e >> 5] &= ~(1 << (e & 31));
  return w.map((x) => x >>> 0);
}
const room = (g: Game) => `${g.read8(G.gCurrentArea)}:${g.read8(G.gCurrentRoom)}`;
const pos = (g: Game) => ({ x: g.read16(G.gSamusData + G.SD_X) / 4, y: g.read16(G.gSamusData + G.SD_Y) / 4 });
const cam = (g: Game) => ({ x: g.read16(G.gBg1XPosition) / 4, y: g.read16(G.gBg1YPosition) / 4 });

/** OAM entries (of 128) drawn within `r` px of a screen point. */
function oamNear(g: Game, sx: number, sy: number, r: number): number {
  const oam = g.region(Region.OAM);
  let n = 0;
  for (let i = 0; i < 128; i++) {
    const a0 = oam[i * 8] | (oam[i * 8 + 1] << 8), a1 = oam[i * 8 + 2] | (oam[i * 8 + 3] << 8);
    if ((a0 & 0x300) === 0x200) continue; // hidden
    let y = a0 & 0xff, x = a1 & 0x1ff;
    if (y >= 160) y -= 256;
    if (x >= 240) x -= 512;
    if (Math.abs(x + 8 - sx) < r && Math.abs(y + 8 - sy) < r) n++;
  }
  return n;
}

export interface WatchOpts {
  /** Frames a shared value may disagree before it's a failure. */
  agreeWithin?: number;
  /** Frames without moving while pressing buttons before it's a soft-lock. */
  stuckFrames?: number;
  /** Frames of one identical picture during play before it's a freeze. */
  frozenFrames?: number;
  /** Brightness (0-255) a room load must stay under. */
  loadBright?: number;
  /** Equipment shared (the default rules). */
  shareEquipment?: boolean;
}

export class Watch {
  readonly a: CoopHost;
  readonly b: CoopHost;
  readonly o: Required<WatchOpts>;
  failures: Failure[] = [];
  frame = 0;
  /** Keys pressed this frame (the leg sets them), for the soft-lock check. */
  keys: [number, number] = [0, 0];
  private since = new Map<string, number>();
  private reported = new Set<string>();
  private lastMove = [0, 0];
  private lastPos: { x: number; y: number; r: string }[] = [{ x: -1, y: -1, r: "" }, { x: -1, y: -1, r: "" }];
  private lastHash = ["", ""];
  private sameFrames = [0, 0];
  private partnerSeen: boolean[][] = [[], []];
  /** Counts for the log. */
  stats = { framesTogether: 0, partnerDrawn: 0, flickers: 0, loads: 0, maxLoadBright: 0 };
  enabled = true;
  /** Checks to skip for a while (a leg that knows a screen is meant to be still): name -> until frame. */
  quiet = new Map<string, number>();

  constructor(a: CoopHost, b: CoopHost, o: WatchOpts = {}) {
    this.a = a;
    this.b = b;
    this.o = { agreeWithin: 900, stuckFrames: 60 * 40, frozenFrames: 60 * 20, loadBright: 40, shareEquipment: true, ...o };
  }

  private fail(check: string, who: string, detail: string, key = check + who): void {
    if (this.quiet.has(check) && this.quiet.get(check)! > this.frame) return;
    if (this.reported.has(key)) return;
    this.reported.add(key);
    this.failures.push({ frame: this.frame, check, who, detail });
  }
  /** A condition that may be false for at most `within` frames in a row. */
  private hold(name: string, ok: boolean, within: number, detail: () => string): void {
    if (ok) { this.since.delete(name); this.reported.delete(name); return; }
    const s = this.since.get(name) ?? this.frame;
    this.since.set(name, s);
    if (this.frame - s >= within) this.fail(name, "both", `${detail()} (for ${this.frame - s} frames)`, name);
  }

  step(): void {
    this.frame++;
    if (!this.enabled) return;
    const A = this.a.game, B = this.b.game;
    const games = [A, B];
    const inGame = games.map((g) => g.read16(G.gMainGameMode) === G.GM_INGAME);
    const play = games.map(playing);
    // Shared state agrees (checked only while both are in play: a status screen delays some).
    if (play[0] && play[1]) {
      const ea = eq(A), eb = eq(B);
      if (this.o.shareEquipment) {
        for (const k of ["maxEnergy", "maxMissiles", "maxSupers", "maxPbs", "beams", "misc"] as const)
          this.hold(`equipment.${k}`, ea[k] === eb[k], this.o.agreeWithin, () => `A ${ea[k]} B ${eb[k]}`);
      }
      const ma = words(A, G.VISITED_MINIMAP_TILES, G.WORLD_AREAS * G.MINIMAP_SIZE).join(), mb = words(B, G.VISITED_MINIMAP_TILES, G.WORLD_AREAS * G.MINIMAP_SIZE).join();
      this.hold("map", ma === mb, this.o.agreeWithin, () => "visited map tiles differ");
      const ha = words(A, G.HATCHES_OPENED, G.WORLD_AREAS * G.HATCH_WORDS).join(), hb = words(B, G.HATCHES_OPENED, G.WORLD_AREAS * G.HATCH_WORDS).join();
      this.hold("doors", ha === hb, this.o.agreeWithin, () => "opened hatches differ");
      const va = sharedEvents(A), vb = sharedEvents(B);
      this.hold("events", va.join() === vb.join(), this.o.agreeWithin, () => `events A ${va.map((x) => x.toString(16)).join(",")} B ${vb.map((x) => x.toString(16)).join(",")}`);
    }
    // Energy and ammo sane.
    for (const [i, g] of games.entries()) {
      if (!inGame[i]) continue;
      const e = eq(g), who = i ? "B" : "A";
      if (e.energy > e.maxEnergy) this.fail("energy", who, `energy ${e.energy} over max ${e.maxEnergy}`);
      if (e.missiles > e.maxMissiles) this.fail("ammo", who, `missiles ${e.missiles} over max ${e.maxMissiles}`);
      if (e.supers > e.maxSupers) this.fail("ammo", who, `supers ${e.supers} over max ${e.maxSupers}`);
      if (e.pbs > e.maxPbs) this.fail("ammo", who, `pbs ${e.pbs} over max ${e.maxPbs}`);
      if (e.maxEnergy > 1500 || e.maxMissiles > 300) this.fail("ammo", who, `max ${e.maxEnergy}/${e.maxMissiles}`);
    }
    // Game mode sane.
    for (const [i, g] of games.entries()) {
      const m = g.read16(G.gMainGameMode);
      const okModes: number[] = [G.GM_INGAME, G.GM_MAP_SCREEN, G.GM_CUTSCENE, G.GM_GAMEOVER, G.GM_TOURIAN_ESCAPE, G.GM_CHOZODIA_ESCAPE, G.GM_FILE_SELECT, G.GM_TITLE];
      if (!okModes.includes(m)) this.fail("mode", i ? "B" : "A", `game mode ${m}`);
    }
    // The partner drawn when in the same room (and on screen), and not when apart.
    const same = play[0] && play[1] && room(A) === room(B);
    if (same) this.stats.framesTogether++;
    for (const [i, me] of [this.a, this.b].entries()) {
      const g = me.game, other = games[1 - i];
      if (!play[i]) { this.partnerSeen[i] = []; continue; }
      const drawn = me.mailbox.partnerOamCount > 0;
      const who = i ? "B" : "A";
      if (!play[1 - i]) continue;
      if (room(g) !== room(other)) {
        this.hold(`partner-drawn-apart.${who}`, !drawn, 30, () => `${who} draws the partner from another room (${room(g)} vs ${room(other)})`);
        this.partnerSeen[i] = [];
        continue;
      }
      const c = cam(g), p = pos(other);
      const sx = p.x - c.x, sy = p.y - c.y;
      const onScreen = sx > 8 && sx < 232 && sy > 24 && sy < 160;
      if (onScreen) {
        this.stats.partnerDrawn += drawn ? 1 : 0;
        this.hold(`partner-drawn.${who}`, drawn || me.partnerPresence === null, 45, () => `${who} doesn't draw the partner at screen ${sx.toFixed(0)},${sy.toFixed(0)}`);
        if (drawn) this.hold(`partner-place.${who}`, oamNear(g, sx, sy - 16, 40) > 0, 20, () => `${who} draws the partner but nothing is near ${sx.toFixed(0)},${sy.toFixed(0)}`);
        const h = this.partnerSeen[i];
        h.push(drawn);
        if (h.length > 3) h.shift();
        if (h.length === 3 && h[0] && !h[1] && h[2]) this.stats.flickers++;
      }
    }
    // No soft-lock: with buttons pressed, a Samus moves (or changes room) within the time.
    for (const [i, g] of games.entries()) {
      const who = i ? "B" : "A";
      const p = pos(g), r = room(g), L = this.lastPos[i];
      if (Math.abs(p.x - L.x) > 1 || Math.abs(p.y - L.y) > 1 || r !== L.r || !this.keys[i] || !play[i]) { this.lastMove[i] = this.frame; this.lastPos[i] = { x: p.x, y: p.y, r }; }
      if (this.frame - this.lastMove[i] > this.o.stuckFrames) this.fail("softlock", who, `no movement for ${this.frame - this.lastMove[i]} frames with input, at ${r} ${p.x},${p.y}`);
    }
    // No frozen picture during play.
    for (const [i, g] of games.entries()) {
      if (this.frame % 4) break;
      const h = createHash("sha1").update(g.video()).digest("hex");
      this.sameFrames[i] = h === this.lastHash[i] && play[i] && this.keys[i] ? this.sameFrames[i] + 4 : 0;
      this.lastHash[i] = h;
      if (this.sameFrames[i] > this.o.frozenFrames) this.fail("frozen", i ? "B" : "A", `the same picture for ${this.sameFrames[i]} frames in play at ${room(g)}`);
    }
    // A room's load stays dark (the game blanks it; garbage would be bright).
    for (const [i, g] of games.entries()) {
      if (g.read16(G.gMainGameMode) !== G.GM_INGAME || g.read16(G.gSubGameMode1) !== 0) continue;
      const br = brightness(g);
      this.stats.maxLoadBright = Math.max(this.stats.maxLoadBright, br);
      if (br > this.o.loadBright) this.fail("load-flash", i ? "B" : "A", `brightness ${br.toFixed(0)} during a room load at ${room(g)}`, `load-flash${i}${room(g)}`);
    }
  }

  /** A summary line per failure. */
  report(): string[] {
    return this.failures.map((f) => `frame ${f.frame} ${f.check} [${f.who}]: ${f.detail}`);
  }
}
