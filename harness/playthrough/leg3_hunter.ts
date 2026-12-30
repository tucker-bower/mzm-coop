// Metroid hunting by buttons: freeze with the Ice Beam, then missiles; bomb one off when it
// latches on. One Hunter per Samus; it reads its own game and presses keys, never writes.
import { G, K, playing, samus, pose, vy, metroids, awake, grabbed, heldBy, missiles, supers, cam, freezeOf, sprites, type Metroid } from "./leg3_kit.ts";
import { terrain, romSym } from "./room.ts";
import type { Game } from "../lib.ts";

/** Super missiles selected (gSamusWeaponInfo.weaponHighlighted, after diagonalAim and newProjectile). */
export const superOn = (g: Game) => (g.read8(romSym("gSamusWeaponInfo") + 2) & 2) !== 0;
const BALL = new Set([16, 17, 18, 20, 43, 49, 50]);
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 2 ** 32);
}

/** Whether a missile from (x0,y0) gets to (x1,y1) (pixels) with no wall between. */
export function clearShot(g: Game, x0: number, y0: number, x1: number, y1: number): boolean {
  const t = terrain(g), d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 6);
  for (let i = 0; i < n; i++) {
    const x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * i) / n;
    if (d - Math.hypot(x - x0, y - y0) < 18) break;
    if (t.solid(Math.floor(x / 16), Math.floor(y / 16))) return false;
  }
  return true;
}
/** Drops on the floor or in the air (energy, missiles, supers, power bombs). */
export const drops = (g: Game) => sprites(g).filter((s) => !s.secondary && ((s.id >= G.PSPRITE_LARGE_ENERGY_DROP && s.id <= G.PSPRITE_LARGE_ENERGY_DROP + 5)));

export class Hunter {
  g: Game; r: () => number;
  t = 0; cool = 0; ball = 0; hop = 0; hopDir = 0; stand = 0;
  latches = 0; helps = 0; wasGrabbed = false;
  /** Where the partner is, so two hunters don't stand on one spot; their target. */
  stats = { shots: 0, missiles: 0, bombs: 0 };
  /** While set, she lets a Metroid hold on (the co-op rescue case). */
  letHold = false;
  /** Only freeze, never fire missiles (repros). */
  noMissiles = false;
  private sel = 0;
  private dropFor = 0;
  private out = 0;
  private outDir = 0;
  constructor(g: Game, seed: number) { this.g = g; this.r = rng(seed); }

  near(max = 220): Metroid[] {
    const me = samus(this.g), c = cam(this.g);
    return metroids(this.g).filter((m) => awake(m) && m.pose !== 0x43 && m.px > c.x - 8 && m.px < c.x + 248 && m.py > c.y - 8 && m.py < c.y + 168)
      .sort((a, b) => Math.hypot(a.px - me.x, a.py - me.y + 24) - Math.hypot(b.px - me.x, b.py - me.y + 24))
      .filter((m) => Math.hypot(m.px - me.x, m.py - me.y) < max && clearShot(this.g, me.x, me.y - 24, m.px, m.py - 4));
  }
  /** Keys, or null when there's nothing here to fight (and she's on her feet). */
  keys(): number | null {
    const g = this.g;
    this.t++;
    if (!playing(g) || pose(g) === G.SPOSE_DYING) return 0;
    const inBall = BALL.has(pose(g));
    // Held, or beside a held partner: bomb. (A guest's own bombs don't free her: the partner's do.)
    const hold = grabbed(g) || heldBy(g);
    const near43 = metroids(g).find((q) => q.pose === 0x43);
    const help = !hold && !!near43 && Math.hypot(near43.px - samus(g).x, near43.py + 20 - samus(g).y) < 140;
    if (hold && !this.wasGrabbed) { this.latches++; this.ball = 0; }
    this.wasGrabbed = hold;
    if (hold) {
      if (this.letHold) return this.t % 60 < 30 ? K.Left : K.Right;
      this.ball++;
      if (!inBall) return this.ball % 12 < 3 ? K.Down : 0;
      if (this.ball % 14 === 0) { this.stats.bombs++; return K.B; }
      return 0;
    }
    this.ball = 0;
    const armed = missiles(g) > 0 || supers(g) > 0;
    const ms = armed ? this.near() : [];
    if (inBall && !ms.length) return null; // bombing her way: not our business
    if (inBall) { this.stand++; return this.stand % 12 < 3 ? K.Up : 0; }
    this.stand = 0;
    if (!ms.length) return this.pickUp();
    const me = samus(g), gunY = me.y - 24;
    // A frozen one first (missiles), else the nearest.
    const fz = ms.filter((m) => m.frozen > 0);
    const m = fz[0] ?? ms[0];
    const dx = m.px - me.x, dy = (m.py - 4) - gunY, ax = Math.abs(dx);
    const face = dx < 0 ? K.Left : K.Right;
    const grounded = g.read8(G.gSamusData + G.SD_STANDING) === G.STANDING_GROUND;
    let aim = -1;
    if (Math.abs(dy) < 11) aim = 0;
    else if (dy < 0 && ax < 12) aim = K.Up;
    else if (dy < 0 && Math.abs(ax + dy) < 11) aim = K.L;
    else if (dy > 0 && Math.abs(ax - dy) < 11) aim = K.L | K.Down;
    else if (dy > 0 && ax < 12 && !grounded) aim = K.Down;
    let k = 0;
    // Refrozen well before it thaws: a thaw doubles its health (#64).
    const isF = m.frozen > 50;
    if (isF && this.noMissiles) return 0;
    // Right on top of her (or she's under a frozen one): step out to where she can shoot it.
    if (ax < 16 && Math.abs(dy) < 20) { if (this.out <= 0) { this.outDir = this.wall(K.Right) || this.r() < 0.5 ? K.Left : K.Right; this.out = 24; } }
    if (this.out > 0) { this.out--; return this.outDir | (this.out > 20 && grounded ? K.A : 0); }
    const crouched = [4, 5, 6 /* SPOSE_CROUCHING.. (constants/samus.h) */].includes(pose(g));
    const right0 = (g.read16(G.gSamusData + G.SD_LAST_WALL_MID_AIR + 2) & K.Right) !== 0;
    if (m.frozen > 0 && Math.abs(dy) < 14) aim = 0;
    // A frozen one just below her gun: crouch to it.
    else if (m.frozen > 0 && grounded && dy >= 14 && dy < 30 && ax > 16 && !crouched) return right0 !== dx > 0 ? face : this.t % 8 < 2 ? K.Down : 0;
    if (aim >= 0) {
      k |= aim | (aim === K.Up || aim === K.Down ? 0 : face);
      // Holding the direction walks; only press it to turn, most frames.
      const facingRight = (g.read16(G.gSamusData + G.SD_LAST_WALL_MID_AIR + 2) & K.Right) !== 0;
      if (aim !== K.Up && aim !== K.Down && facingRight === dx > 0 && ax < 110) k &= ~(K.Left | K.Right);
      if (isF) {
        // Supers while they last (Select swaps, with missiles armed), then missiles.
        const wantSuper = supers(g) > 0, isSuper = superOn(g);
        if (this.sel > 0) { this.sel--; return K.R; }
        if (wantSuper !== isSuper && (wantSuper || missiles(g) > 0)) { this.sel = 6; return K.R | K.Select; }
        if (!wantSuper && missiles(g) === 0) return 0;
        k |= K.R;
      }
      if (this.cool > 0) this.cool--;
      else { k |= K.B; this.cool = isF ? 9 : 7; if (isF) this.stats.missiles++; else this.stats.shots++; }
      if (this.hop > 0) { this.hop--; k |= K.A; }
      return k;
    }
    if (this.cool > 0) this.cool--;
    // Not lined up: jump to it if it's above, back off if it's on top of her, else step in.
    if (this.hop > 0) { this.hop--; return K.A | this.hopDir; }
    if (grounded && dy < -20 && this.r() < 0.12) { this.hop = 6 + Math.floor(this.r() * 16); this.hopDir = ax > 60 ? face : 0; return K.A | this.hopDir; }
    const back = face === K.Left ? K.Right : K.Left;
    const want = Math.abs(dy); // the diagonal's distance
    if (ax < want - 8) return this.wall(back) ? face : back;
    if (ax > want + 8) return face;
    return 0;
  }
  /** Nothing to fight: walk to a drop close by, on her level (null: none). */
  private pickUp(): number | null {
    const me = samus(this.g);
    const d = drops(this.g).map((s) => ({ dx: s.x * 16 - me.x, dy: s.y * 16 - (me.y - 16) }))
      .filter((q) => Math.abs(q.dx) < 110 && Math.abs(q.dy) < 60).sort((a, b) => Math.abs(a.dx) - Math.abs(b.dx))[0];
    if (!d || this.dropFor > 150) { if (!d) this.dropFor = 0; return null; }
    this.dropFor++;
    return (Math.abs(d.dx) < 4 ? 0 : d.dx < 0 ? K.Left : K.Right) | (d.dy < -24 && this.t % 50 < 20 ? K.A : 0);
  }
  private wall(dir: number): boolean {
    const t = terrain(this.g), p = samus(this.g);
    const x = Math.floor((p.x + (dir === K.Left ? -14 : 14)) / 16), y = Math.floor((p.y - 12) / 16);
    return t.solid(x, y);
  }
}
void vy; void freezeOf;
