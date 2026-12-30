// Boss sweep: a fight bot that fires only when a line lines up (straight, 45 degrees, up), and
// moves or jumps to make one. Buttons only: it reads the game, never writes.
import { K, G, pos, playing, dying, spose, vy, AIR, missiles, supers, rng } from "./boss_ai.ts";
import type { Game } from "../lib.ts";

export interface Mark { x: number; y: number; /** half height/width that a shot has to hit (px) */ r: number }
export type Weapon = "missile" | "super" | "charge" | "beam" | "hold";
export interface SniperOpts {
  /** What to shoot now, or null: then it goes to `rest`. */
  mark: (g: Game) => Mark | null;
  weapon: (g: Game) => Weapon;
  minX: number; maxX: number;
  /** Where to stand while there's nothing to shoot. */
  rest?: (g: Game) => number;
  /** Closest to the mark, horizontally. */
  near?: number;
  far?: number;
  /** Things to jump over or step away from. */
  hazards?: (g: Game) => { x: number; y: number }[];
  /** Horizontal places to keep out of: [from, to]. */
  avoid?: (g: Game) => [number, number] | null;
  /** Frames between shots. */
  gap?: number;
  /** Which lines it may use (default all). */
  lines?: ("straight" | "up45" | "up" | "down45")[];
  jump?: boolean;
}
// Muzzles, measured (px from her feet): level 27 up; 45 degrees up from (13, 39); up (4, 44).
const TAP = 2;
const SD_DIRECTION = 14; // struct SamusData.direction (u16, KEY_LEFT/RIGHT)
export class Sniper {
  g: Game; o: SniperOpts; r: () => number;
  t = 0; cool = 0; superOn = false; sel = 0; hold = 0; charged = 0; stuck = 0; lx = 0; ly = 0; mash = 0; blocked = 0; shots = 0; log: string[] = []; tap = 0; why = "";
  constructor(g: Game, seed: number, o: SniperOpts) { this.g = g; this.o = o; this.r = rng(seed); }
  keys(): number {
    const g = this.g, o = this.o;
    this.t++;
    if (dying(g) || !playing(g)) { this.charged = 0; return 0; }
    const me = pos(g), air = AIR.has(spose(g)), v = vy(g);
    // Held by something in the air: mash free.
    if (Math.abs(me.x - this.lx) < 0.1 && Math.abs(me.y - this.ly) < 0.1 && air) this.stuck++; else this.stuck = 0;
    const moved = Math.abs(me.x - this.lx);
    this.lx = me.x; this.ly = me.y;
    if (this.stuck > 12) { this.mash++; return [K.A, K.B, K.Left, K.Right, K.Up, 0][Math.floor(this.r() * 6)] | (this.mash % 2 ? K.A : 0); }
    if (this.sel > 0) { this.sel--; return this.sel === 2 ? K.Select : 0; }
    const M = o.mark(g);
    let w = o.weapon(g);
    if (w === "super" && supers(g) === 0) w = "missile";
    if (w === "missile" && missiles(g) === 0) w = supers(g) > 0 ? "super" : "charge";
    if ((w === "super") !== this.superOn && (w === "super" || w === "missile")) { this.superOn = w === "super"; this.sel = 5; return 0; }
    let k = 0, want = me.x;
    const lines = o.lines ?? ["straight", "up45", "up", "down45"];
    let aim: string | null = null, bestErr = 1e9;
    if (M) {
      const dx = M.x - me.x, ax = Math.abs(dx);
      const errs: Record<string, number> = {
        straight: Math.abs(me.y - 27 - M.y),
        up45: ax < 18 ? 1e9 : Math.abs(me.y - 39 - M.y - (ax - 13)),
        up: ax,
        down45: ax < 18 || !air ? 1e9 : Math.abs(M.y - (me.y - 17) - (ax - 12)),
      };
      if (me.y - 44 < M.y) errs.up = 1e9;
      for (const l of ["straight", "up45", "up", "down45"]) if (!lines.includes(l as "up")) errs[l] = 1e9;
      for (const l of lines) if (errs[l] / (l === "up" ? 1 : 1.2) < bestErr) { bestErr = errs[l]; aim = l; }
      // Where to be: for a mark above, the 45 line's column; for a level one, anywhere in range.
      const side = dx > 0 ? -1 : 1, up = me.y - 39 - M.y;
      const near = o.near ?? 48, far = o.far ?? 130;
      if (up > M.r + 6 && !lines.includes("up45") && lines.includes("up")) want = M.x;
      else if (up > M.r + 6 && lines.includes("up45")) want = M.x + side * Math.max(near, Math.min(far, up + 13));
      else want = ax < near ? M.x + side * near : ax > far ? M.x + side * far : me.x;
      if (want < o.minX || want > o.maxX) { const other = M.x - (want - M.x); if (other >= o.minX && other <= o.maxX) want = other; }
      if (dx !== 0 && this.t % 2 === 0 && Math.abs(want - me.x) < 8) k |= 0;
    } else want = o.rest?.(g) ?? me.x;
    const av = o.avoid?.(g);
    if (av && want > av[0] && want < av[1]) want = Math.abs(want - av[0]) < Math.abs(want - av[1]) ? av[0] : av[1];
    want = Math.max(o.minX, Math.min(o.maxX, want));
    if (Math.abs(want - me.x) > (M && want === M.x ? 3 : 6)) k |= want < me.x ? K.Left : K.Right;
    const facing = (g.read8(G.gSamusData + SD_DIRECTION) & K.Right) ? 1 : -1;
    const need = M ? (M.x > me.x ? 1 : -1) : facing;
    const turning = M && facing !== need && aim !== "up";
    const onLine = M && bestErr <= M.r;
    if (M && (onLine || Math.abs(want - me.x) <= 6) && turning && aim !== "up") k = (k & ~(K.Left | K.Right)) | (need > 0 ? K.Right : K.Left);
    else if (onLine && !turning && !air) k &= ~(K.Left | K.Right); // stand and shoot
    // Aim keys.
    if (M && aim === "up45") k |= K.L;
    if (M && aim === "up" && onLine) k = (k & ~(K.Left | K.Right)) | K.Up;
    if (M && aim === "down45") k |= K.L | K.Down;
    // Hazards: jump.
    if (this.hold > 0) { this.hold--; k |= K.A; }
    else if (!air) {
      const hz = o.hazards?.(g).some((h) => Math.abs(h.x - me.x) < 44 && h.y > me.y - 44 && h.y < me.y + 12);
      if (hz) this.hold = 16;
      else if (k & (K.Left | K.Right) && moved < 0.1) { if (++this.blocked > 6) { this.hold = 18; this.blocked = 0; } }
      else this.blocked = 0;
      // A mark above a level shot but in reach of a jump.
      if (o.jump !== false && M && !onLine && w !== "hold" && me.y - 27 - M.y > M.r && me.y - 27 - M.y < 70 && lines.includes("straight") && this.t % 20 === 0) this.hold = Math.min(22, 8 + Math.floor((me.y - 27 - M.y) / 4));
    }
    // Fire.
    if (this.tap > 0) { this.tap--; k |= K.B; if (w === "missile" || w === "super") k |= K.R; return k; }
    if (this.cool > 0) this.cool--;
    if (w === "charge") {
      if (this.charged < 66 || !onLine || turning) { k |= K.B; this.charged++; }
      else { this.charged = 0; this.shots++; }
    } else if (w !== "hold") {
      this.charged = 0;
      if (w === "missile" || w === "super") k |= K.R;
      if (M && onLine && !turning && this.cool === 0) { k |= K.B; this.tap = TAP - 1; this.cool = (o.gap ?? 9) + Math.floor(this.r() * 5); this.shots++; this.log.push(`t${this.t} ${aim} me ${me.x.toFixed(0)},${me.y.toFixed(0)}${air ? "a" : ""} mark ${M.x.toFixed(0)},${M.y.toFixed(0)} err ${bestErr.toFixed(0)}`); }
    } else if (w === "hold") this.charged = 0;
    void v;
    return k;
  }
}
