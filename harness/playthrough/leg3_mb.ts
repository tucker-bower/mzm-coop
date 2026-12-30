// Leg 3's Mother Brain (4:4), by real shots from both players: through the Zebetites, her glass,
// her eye, until both games have her death and the escape's timer. Buttons only.
import { G, K, playing, sprites, samus, roomKey, energy, missiles, supers, pose, vx, hasEvent, EV, statusOf } from "./leg3_kit.ts";
import { onGround } from "./room.ts";
import type { Leg } from "./leg.ts";
import type { Game } from "../lib.ts";
import { readEscape } from "../../web/src/link/escape.ts";

const ZEB = [G.PSPRITE_ZEBETITE_ONE_AND_THREE, G.PSPRITE_ZEBETITE_TWO_AND_FOUR];
const BALL = new Set([16, 17, 18, 20, 43, 49, 50]);
const part = (g: Game, r: number) => sprites(g).find((x) => x.secondary && x.id === G.SSPRITE_MOTHER_BRAIN_PART && g.read8(G.gSpriteData + x.slot * G.SPRITE_SIZE + G.SP_ROOM_SLOT) === r);
/** Zebetites still up (drawn), as the game has them. */
const zebetites = (g: Game) => sprites(g).filter((s) => !s.secondary && ZEB.includes(s.id) && s.health > 0 && !(statusOf(g, s.slot) & 4));

/** One player's way through the room: left along the blocks, shooting what stands in it. */
export class Gunner {
  g: Game; standX: number; t = 0; cool = 0; jump = 0; still = 0; lastX = 0; superOn = false; sel = 0; shots = 0;
  constructor(g: Game, standX: number) { this.g = g; this.standX = standX; }
  keys(): number {
    const g = this.g;
    this.t++;
    if (!playing(g) || pose(g) === G.SPOSE_DYING) return 0;
    if (BALL.has(pose(g))) return this.t % 12 < 3 ? K.Up : 0;
    const me = samus(g);
    if (this.jump > 0) { this.jump--; return K.A | (me.x > this.standX ? K.Left : me.x < this.standX - 6 ? K.Right : 0); }
    const z = zebetites(g).filter((s) => s.x * 16 < me.x).sort((a, b) => b.x - a.x)[0];
    const dz = z ? me.x - z.x * 16 : 999;
    const moving = Math.abs(me.x - this.lastX) > 0.1;
    this.lastX = me.x;
    this.still = moving ? 0 : this.still + 1;
    if (this.cool > 0) this.cool--;
    const fire = (): number => { if (this.cool > 0 || missiles(g) === 0) return K.R; this.cool = 9; this.shots++; return K.R | K.B; };
    // A Zebetite in the way: stop short of it and fire missiles.
    if (z && dz < 90) return dz < 30 ? K.Right : fire();
    const eye = part(g, 2), glass = part(g, 3);
    const inPlace = Math.abs(me.x - this.standX) < 8 && onGround(g) && me.y < 280;
    if (inPlace && (eye || glass)) {
      const facingRight = (g.read16(G.gSamusData + G.SD_LAST_WALL_MID_AIR + 2) & K.Right) !== 0;
      return facingRight ? K.Left : fire();
    }
    // On the way: run; hop the gaps and out of the pits.
    const dir = me.x > this.standX ? K.Left : K.Right;
    if (onGround(g) && (this.still > 6 || me.y > 280 || this.t % 45 === 0)) { this.jump = me.y > 280 ? 26 : 16; return K.A | dir; }
    return dir | (this.t % 8 < 2 ? K.B : 0);
  }
}

/** The fight, from both inside 4:4, to both games' escapes running. */
export function motherBrain(leg: Leg, max = 60 * 240): boolean {
  const a = new Gunner(leg.A, 14 * 16 + 8), b = new Gunner(leg.B, 17 * 16 + 8);
  const start = leg.frame;
  const dead = () => hasEvent(leg.A, EV.MB) && hasEvent(leg.B, EV.MB);
  while (leg.frame - start < max && !dead()) {
    leg.step(a.keys(), b.keys());
    if ((leg.frame - start) % 600 === 0) {
      const f = (g: Game) => `${roomKey(g)} ${samus(g).x | 0},${samus(g).y | 0} e${energy(g)} m${missiles(g)} s${supers(g)} zeb ${zebetites(g).map((s) => `${s.x | 0}:${s.health}`).join(" ") || "-"} glass ${part(g, 3)?.health ?? "-"} eye ${part(g, 2)?.health ?? "-"}`;
      leg.note(`  A ${f(leg.A)} | B ${f(leg.B)}`);
    }
  }
  if (!dead()) return false;
  leg.bosses.push(`Mother Brain, by shots, ${leg.frame - start} f`);
  leg.clip("mb_death", "a", 240); leg.clip("mb_death", "b", 240);
  const running = (g: Game) => (readEscape(g).bits & G.COOP_ESCAPE_RUNNING) !== 0;
  const t = () => (leg.frame % 30 < 3 ? K.A : 0);
  return leg.until(() => running(leg.A) && running(leg.B), 1800, () => [t(), t()]);
}
void vx;
