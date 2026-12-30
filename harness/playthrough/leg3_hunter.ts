// Metroid hunting by buttons: freeze with the Ice Beam, then missiles; bomb one off when it
// latches on. One Hunter per Samus; it reads its own game and presses keys, never writes.
import { G, K, playing, samus, pose, vy, metroids, awake, grabbed, missiles, supers, cam, freezeOf, sprites, type Metroid } from "./leg3_kit.ts";
import { terrain } from "./room.ts";
import type { Game } from "../lib.ts";

const BALL = new Set([16, 17, 18, 20, 43, 49, 50]);
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 2 ** 32);
}

export class Hunter {
  g: Game; r: () => number;
  t = 0; cool = 0; ball = 0; hop = 0; hopDir = 0; stand = 0;
  latches = 0; wasGrabbed = false;
  /** Where the partner is, so two hunters don't stand on one spot; their target. */
  stats = { shots: 0, missiles: 0, bombs: 0 };
  /** While set, she lets a Metroid hold on (the co-op rescue case). */
  letHold = false;
  /** Only freeze, never fire missiles (repros). */
  noMissiles = false;
  constructor(g: Game, seed: number) { this.g = g; this.r = rng(seed); }

  near(max = 220): Metroid[] {
    const me = samus(this.g), c = cam(this.g);
    return metroids(this.g).filter((m) => awake(m) && m.px > c.x - 8 && m.px < c.x + 248 && m.py > c.y - 8 && m.py < c.y + 168)
      .sort((a, b) => Math.hypot(a.px - me.x, a.py - me.y + 24) - Math.hypot(b.px - me.x, b.py - me.y + 24))
      .filter((m) => Math.hypot(m.px - me.x, m.py - me.y) < max);
  }
  /** Keys, or null when there's nothing here to fight (and she's on her feet). */
  keys(): number | null {
    const g = this.g;
    this.t++;
    if (!playing(g) || pose(g) === G.SPOSE_DYING) return 0;
    const inBall = BALL.has(pose(g));
    const hold = grabbed(g);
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
    if (inBall) { this.stand++; return this.stand % 12 < 3 ? K.Up : 0; }
    this.stand = 0;
    const ms = this.near();
    if (!ms.length) return null;
    const me = samus(g), gunY = me.y - 24;
    // A frozen one first (missiles), else the nearest.
    const fz = ms.filter((m) => m.frozen > 20);
    const m = fz[0] ?? ms[0];
    const dx = m.px - me.x, dy = (m.py - 4) - gunY, ax = Math.abs(dx);
    const face = dx < 0 ? K.Left : K.Right;
    const grounded = g.read8(G.gSamusData + G.SD_STANDING) === G.STANDING_GROUND;
    let aim = -1;
    if (Math.abs(dy) < 14) aim = 0;
    else if (dy < 0 && ax < 12) aim = K.Up;
    else if (dy < 0 && Math.abs(ax + dy) < 16) aim = K.L;
    else if (dy > 0 && Math.abs(ax - dy) < 16) aim = K.L | K.Down;
    else if (dy > 0 && ax < 12 && !grounded) aim = K.Down;
    let k = 0;
    const isF = m.frozen > 20;
    if (isF && this.noMissiles) return 0;
    if (aim >= 0) {
      k |= aim | (aim === K.Up || aim === K.Down ? 0 : face);
      // Holding the direction walks; only press it to turn, most frames.
      const facingRight = (g.read16(G.gSamusData + G.SD_LAST_WALL_MID_AIR + 2) & K.Right) !== 0;
      if (aim !== K.Up && aim !== K.Down && facingRight === dx > 0 && ax < 110) k &= ~(K.Left | K.Right);
      if (isF) k |= K.R;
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
  private wall(dir: number): boolean {
    const t = terrain(this.g), p = samus(this.g);
    const x = Math.floor((p.x + (dir === K.Left ? -14 : 14)) / 16), y = Math.floor((p.y - 12) / 16);
    return t.solid(x, y);
  }
}
void vy; void missiles; void supers; void freezeOf; void sprites;
