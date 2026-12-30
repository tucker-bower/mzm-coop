// Leg 3's Mother Brain (4:4), by real shots from both players: through the Zebetites, her glass,
// her eye, until both games have her death and the escape's timer. Buttons only.
import { G, K, playing, sprites, samus, roomKey, energy, missiles, supers, pose, hasEvent, EV, statusOf } from "./leg3_kit.ts";
import { onGround } from "./room.ts";
import type { Leg } from "./leg.ts";
import type { Game } from "../lib.ts";
import { readEscape } from "../../web/src/link/escape.ts";

const ZEB = [G.PSPRITE_ZEBETITE_ONE_AND_THREE, G.PSPRITE_ZEBETITE_TWO_AND_FOUR];
const BALL = new Set([16, 17, 18, 20, 43, 49, 50]);
/** SPOSE_HANGING_ON_LEDGE to ..PULLING_YOURSELF_FORWARD (constants/samus.h). */
const HANG = new Set([21, 22, 23, 24, 25, 26, 27]);
const part = (g: Game, r: number) => sprites(g).find((x) => x.secondary && x.id === G.SSPRITE_MOTHER_BRAIN_PART && g.read8(G.gSpriteData + x.slot * G.SPRITE_SIZE + G.SP_ROOM_SLOT) === r);
/** Zebetites still up (drawn), as the game has them. */
const zebetites = (g: Game) => sprites(g).filter((s) => !s.secondary && ZEB.includes(s.id) && s.health > 0 && !(statusOf(g, s.slot) & 4));

/** Block columns she can stand on, from the door to Mother Brain (gaps, acid pits, between).
 *  19 is the ball tunnel over the wall round her chamber: her glass can't be hurt until a Samus is past it. */
const STAND = [59, 54, 49, 47, 44, 40, 38, 36, 34, 30, 28, 22, 19, 17, 14];
const top = (x: number) => (x === 59 ? 288 : x === 19 ? 192 : 272);

/** One player's way through the room: hops left along the blocks, shooting what stands in it. */
export class Gunner {
  g: Game; goal: number; t = 0; cool = 0; hop = 0; to = 0; rest = 0; superOn = false; shots = 0; falls = 0; inPit = false; far = false;
  /** `goal`: the column she fights Mother Brain from. */
  constructor(g: Game, goal: number) { this.g = g; this.goal = goal; }
  private fire(): number {
    const g = this.g;
    if (this.cool > 0) return this.superOn ? 0 : K.R;
    if (missiles(g) === 0 && supers(g) > 0 && !this.superOn) { this.superOn = true; this.cool = 12; return K.R | K.Select; }
    if (missiles(g) === 0 && supers(g) === 0) return this.t % 6 < 2 ? K.B : 0;
    this.cool = this.superOn ? 20 : 9; this.shots++;
    return K.R | K.B;
  }
  keys(): number {
    const g = this.g;
    this.t++;
    if (this.cool > 0) this.cool--;
    if (!playing(g) || pose(g) === G.SPOSE_DYING) { this.hop = 0; return 0; }
    // Over her wall is a ball tunnel (row 11): the grip pulls her into it, and she rolls on through.
    if (BALL.has(pose(g))) return samus(g).y < 200 && samus(g).x > 281 ? K.Left : this.t % 12 < 3 ? K.Up : 0;
    const me = samus(g), ground = onGround(g);
    // Hanging by the Power Grip: A towards the block pulls her up.
    if (HANG.has(pose(g))) {
      this.hop = 0; this.rest = 4;
      return (g.read16(G.gSamusData + G.SD_LAST_WALL_MID_AIR + 2) & (K.Left | K.Right)) | (this.t % 12 < 3 ? K.A : 0);
    }
    // In a hop: straight up beside a wall, across once her feet clear the block, then let go over it.
    if (this.hop > 0) {
      this.hop++;
      const tx = this.to * 16 + 8, dx = tx - me.x, clear = me.y < top(this.to) - 2 || Math.abs(dx) > 26 || (this.inPit && me.y < 310) || this.to === 19;
      if ((this.hop > 8 && ground) || this.hop > (this.inPit ? 170 : 110)) { this.hop = 0; this.rest = 4; return 0; }
      return (this.hop < (this.inPit ? 120 : this.to === 19 ? 45 : this.far ? 26 : 14) ? K.A : 0) | (clear && Math.abs(dx) > 3 ? (dx < 0 ? K.Left : K.Right) : 0);
    }
    // Hanging by the Power Grip: pull up.
    if (!ground) return 0;
    if (this.rest > 0) { this.rest--; return 0; }
    const pit = me.y > 292;
    if (pit && !this.inPit) this.falls++;
    this.inPit = pit;
    const z = zebetites(g).filter((s) => s.x * 16 < me.x + 8).sort((a, b) => b.x - a.x)[0];
    const dz = z ? me.x - z.x * 16 : 999;
    const col = me.x / 16 - 0.5;
    const jumpTo = (c: number) => { this.to = c; this.hop = 1; this.far = Math.abs(c * 16 + 8 - me.x) > 50; return K.A; };
    if (pit) {
      // Out of the pit: on along the way, or back if a Zebetite holds that block.
      const next = STAND.find((c) => c < col - 0.6), back = [...STAND].reverse().find((c) => c > col + 0.6);
      const blocked = next === undefined || next === 19 || (!!z && Math.abs(next * 16 + 8 - z.x * 16) < 28) || next * 16 < this.goal * 16 - 8;
      const c = blocked ? back ?? 59 : next!, off = me.x - (c * 16 + 8);
      // Under the block she'd only bump her head: out to its open side first, then up to the edge.
      if (Math.abs(off) < 15) return c === 22 || off < 0 ? K.Left : K.Right;
      return jumpTo(c);
    }
    const eye = part(g, 2), glass = part(g, 3);
    const facingRight = (g.read16(G.gSamusData + G.SD_LAST_WALL_MID_AIR + 2) & K.Right) !== 0;
    const shootAt = z && dz < 115 ? z : col <= this.goal + 0.8 && (eye || glass) ? eye ?? glass : null;
    if (shootAt) return facingRight ? (this.t % 8 < 1 ? K.Left : 0) : this.fire();
    const next = STAND.find((c) => c < col - 0.8);
    // Over the wall is a jump with 3 px to spare: take off from the block's very edge.
    if (next === 19 && me.x > 351) return K.Left;
    return next === undefined || next < this.goal ? 0 : jumpTo(next);
  }
}

/** The fight, from both inside 4:4, to both games' escapes running. */
export function motherBrain(leg: Leg, max = 60 * 240): boolean {
  const a = new Gunner(leg.A, 14), b = new Gunner(leg.B, 17);
  const start = leg.frame; let down = 0;
  const dead = () => hasEvent(leg.A, EV.MB) && hasEvent(leg.B, EV.MB);
  while (leg.frame - start < max && !dead()) {
    leg.step(a.keys(), b.keys());
    if (process.env.T && leg.frame % 6 === 0 && leg.frame > +process.env.T && leg.frame < +process.env.T + 400) console.log(leg.frame, [a, b].map((q) => `${samus(q.g).x | 0},${samus(q.g).y | 0} p${pose(q.g)} hop${q.hop} to${q.to} e${energy(q.g)} mode ${q.g.read16(G.gMainGameMode)}`).join(' | '));
    if (energy(leg.A) === 0 && energy(leg.B) === 0 && ++down > 900) { leg.note(`both down, 900 f on: A mode ${leg.A.read16(G.gMainGameMode)} sub ${leg.A.read16(G.gSubGameMode1)} pose ${pose(leg.A)}, B mode ${leg.B.read16(G.gMainGameMode)} sub ${leg.B.read16(G.gSubGameMode1)} pose ${pose(leg.B)}`); break; }
    if ((leg.frame - start) % 600 === 0) {
      const f = (g: Game) => `${roomKey(g)} ${samus(g).x | 0},${samus(g).y | 0} e${energy(g)} m${missiles(g)} s${supers(g)} zeb ${zebetites(g).map((s) => `${s.x | 0}:${s.health}`).join(" ") || "-"} glass ${part(g, 3)?.health ?? "-"} eye ${part(g, 2)?.health ?? "-"}`;
      leg.note(`  A ${f(leg.A)} falls ${a.falls} | B ${f(leg.B)} falls ${b.falls}`);
    }
  }
  if (!dead()) return false;
  leg.bosses.push(`Mother Brain, by shots, ${leg.frame - start} f`);
  leg.clip("mb_death", "a", 240); leg.clip("mb_death", "b", 240);
  const running = (g: Game) => (readEscape(g).bits & G.COOP_ESCAPE_RUNNING) !== 0;
  const t = () => (leg.frame % 30 < 3 ? K.A : 0);
  return leg.until(() => running(leg.A) && running(leg.B), 1800, () => [t(), t()]);
}
