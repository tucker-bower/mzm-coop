// Seeing the partner where they are now (D65, issue #3): online, their presence arrives a
// few frames after their game made it, and is drawn until the next. The game's own physics,
// run ahead from it, puts them where they are by now; when the next one arrives, the
// difference is eased out over a few frames instead of popping.
//
// Not a re-simulation of their game (rollback in the fighting-game sense): that needs the
// partner's whole game kept in step here, which two games fed different link events can't
// be. This runs Samus's movement only (samus.c SamusUpdateVelocityPosition): the x velocity,
// speeding up to its cap while it was speeding up, and in the air the y velocity with
// gravity and its caps. Walls aren't known, so the lead
// is capped. Pure: the host feeds it the partner record and draws what it returns.

/** What the partner's record says of their movement, in the game's units (sub-pixels). */
export interface Motion {
  x: number;
  y: number;
  /** Sub-pixels per frame, times 8 (the game's velocity units). */
  vx: number;
  vy: number;
  /** Speeding up: what's added to vx each frame (signed), until it's `xCap`; 0 when not. */
  xAccel: number;
  xCap: number;
  grounded: boolean;
  yAcceleration: number;
  /** The game's caps on y velocity, up and down. */
  capUp: number;
  capDown: number;
}

/** Frames ahead at most: about 130 ms, past which walls and turns make a guess worse than none. */
export const MAX_LEAD = 8;
/** Of the difference left at a new arrival, what's kept each frame after. */
export const EASE = 0.6;
/** A jump bigger than this (sub-pixels: two blocks) is a door or a warp: no easing. */
export const SNAP = 128;

const div8 = (v: number) => Math.floor(v / 8); // the game's DIV_SHIFT(v, 8): arithmetic shift

/** Where Samus is `frames` on, by the game's movement rules. */
export function advance(m: Motion, frames: number): { x: number; y: number } {
  let { x, y, vx, vy } = m;
  for (let i = 0; i < frames; i++) {
    x += div8(vx);
    if (m.xAccel) vx = m.xAccel > 0 ? Math.min(vx + m.xAccel, m.xCap) : Math.max(vx + m.xAccel, -m.xCap);
    if (!m.grounded) {
      const v = vy > m.capUp ? div8(m.capUp) : vy < -m.capDown ? div8(-m.capDown) : div8(vy);
      if (vy >= -231) vy -= m.yAcceleration;
      y -= v;
    }
  }
  return { x, y };
}

export class Prediction {
  /** The record last drawn from, and how far ahead of it. */
  private last: { m: Motion; lead: number } | null = null;
  private off = { x: 0, y: 0 };
  /** For tests: arrivals eased, and snapped. */
  stats = { eased: 0, snapped: 0 };

  /** A new record: where the last one would have them this frame, less where the new one
   *  does, is eased out (a right guess leaves nothing to ease). */
  arrive(m: Motion, lead: number): void {
    const now = advance(m, clampLead(lead));
    if (this.last) {
      const was = advance(this.last.m, clampLead(this.last.lead + 1));
      const dx = was.x + this.off.x - now.x, dy = was.y + this.off.y - now.y;
      if (Math.abs(dx) > SNAP || Math.abs(dy) > SNAP) {
        this.off = { x: 0, y: 0 };
        this.stats.snapped++;
      } else {
        this.off = { x: dx, y: dy };
        this.stats.eased++;
      }
    }
  }

  /** Where to draw them this frame, `lead` frames past their record. */
  frame(m: Motion, lead: number): { x: number; y: number } {
    const p = advance(m, clampLead(lead));
    const shown = { x: Math.round(p.x + this.off.x), y: Math.round(p.y + this.off.y) };
    this.off.x *= EASE;
    this.off.y *= EASE;
    if (Math.abs(this.off.x) < 1) this.off.x = 0;
    if (Math.abs(this.off.y) < 1) this.off.y = 0;
    this.last = { m, lead };
    return shown;
  }

  /** Gone, or in another room: start over. */
  reset(): void {
    this.last = null;
    this.off = { x: 0, y: 0 };
  }
}

const clampLead = (n: number) => Math.max(0, Math.min(MAX_LEAD, Math.round(n)));
