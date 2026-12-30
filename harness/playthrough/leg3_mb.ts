// Leg 3's Mother Brain (4:4), by real shots from both players: through the Zebetites, her glass,
// her eye, until both games have her death and the escape's timer. Buttons only.
import { G, K, playing, sprites, samus, roomKey, energy, missiles, supers, pose, hasEvent, EV, statusOf } from "./leg3_kit.ts";
import { onGround, romSym, terrain } from "./room.ts";
import type { Leg } from "./leg.ts";
import type { Game } from "../lib.ts";
import { readEscape } from "../../web/src/link/escape.ts";

const ZEB = [G.PSPRITE_ZEBETITE_ONE_AND_THREE, G.PSPRITE_ZEBETITE_TWO_AND_FOUR];
const BALL = new Set([16, 17, 18, 20, 43, 49, 50]);
/** SPOSE_HANGING_ON_LEDGE to ..PULLING_YOURSELF_FORWARD (constants/samus.h). */
const HANG = new Set([21, 22, 23, 24, 25, 26, 27]);
const MB_BEAM = G.SSPRITE_MOTHER_BRAIN_PART + 42; // SSPRITE_MOTHER_BRAIN_BEAM, by the enum (constants/sprite.h)
const part = (g: Game, r: number) => sprites(g).find((x) => x.secondary && x.id === G.SSPRITE_MOTHER_BRAIN_PART && g.read8(G.gSpriteData + x.slot * G.SPRITE_SIZE + G.SP_ROOM_SLOT) === r);
const eyeOpen = (g: Game, slot: number) => (g.read8(G.gSpriteData + slot * G.SPRITE_SIZE + G.SP_PROPERTIES) & 0x40) === 0; // SP_IMMUNE_TO_PROJECTILES
const onMap = (g: Game) => g.read16(G.gMainGameMode) === G.GM_MAP_SCREEN && g.read8(G.gSubGameModeStage) === G.PAUSE_RUNNING &&
  g.read8(G.gNonGameplayRam + G.PAUSE_STATE) === G.PAUSE_STATE_MAP;
/** Zebetites still up (drawn), as the game has them. */
const zebetites = (g: Game) => sprites(g).filter((s) => !s.secondary && ZEB.includes(s.id) && s.health > 0 && !(statusOf(g, s.slot) & 4));

/** Block columns she can stand on, from the door to Mother Brain (gaps, acid pits, between).
 *  19 is the ball tunnel over the wall round her chamber: her glass can't be hurt until a Samus is past it. */
const STAND = [59, 54, 49, 47, 44, 40, 38, 36, 34, 30, 28, 22, 19, 17, 14];
const top = (x: number) => (x === 59 ? 288 : x === 19 ? 192 : 272);

/** One player's way through the room: hops left along the blocks, shooting what stands in it. */
export class Gunner {
  g: Game; goal: number; t = 0; cool = 0; hop = 0; to = 0; rest = 0; shots = 0; falls = 0; inPit = false; far = false; dodge = 0;
  /** `goal`: the column she fights Mother Brain from. */
  constructor(g: Game, goal: number) { this.g = g; this.goal = goal; }
  private fire(eye = false, hold = false): number {
    const g = this.g;
    if (this.cool > 0) return K.R;
    if (missiles(g) === 0 && supers(g) === 0) return this.t % 6 < 2 ? K.B : 0;
    // Missiles for the Zebetites and the glass; supers for her eye (it shuts after 100 damage: one super).
    const want = eye ? supers(g) > 0 : missiles(g) === 0;
    const armed = g.read8(romSym("gSamusWeaponInfo") + 2); // weaponHighlighted: 1 missiles, 2 supers, only with R held
    if ((armed & 3) === 0) return K.R;
    if (want !== ((armed & 2) !== 0)) { this.cool = 12; return K.R | K.Select; }
    if (hold) return K.R; // armed and ready, waiting for her eye
    this.cool = want ? 14 : 9; this.shots++;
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
    if (this.dodge > 0) { this.dodge--; return this.dodge > 2 ? K.A : 0; }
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
    const shootAt = z && dz < 115 ? z : col <= this.goal + 0.8 && (eye || glass) ? (eye && eye.health > 0 ? eye : glass) ?? null : null;
    if (shootAt && shootAt === eye && eye!.health > 0) {
      // Her beam comes out as the eye opens, and stops shots: jump it, then shoot; the eye stays open.
      const beam = sprites(g).find((q) => q.secondary && q.id === MB_BEAM && q.x * 16 < me.x + 12);
      if (beam) {
        if (me.x - beam.x * 16 < 45) { this.dodge = 14; return 0; }
        return K.R;
      }
      // Her eye is lower than a standing shot: crouch, and fire while it's open.
      const crouched = [4, 5, 6].includes(pose(g)); // SPOSE_CROUCHING..
      if (facingRight) return this.t % 8 < 1 ? K.Left : 0;
      if (!crouched) return K.R | (this.t % 8 < 2 ? K.Down : 0);
      return this.fire(true, !eyeOpen(g, eye!.slot));
    }
    if (shootAt) return facingRight ? (this.t % 8 < 1 ? K.Left : 0) : this.fire();
    const next = STAND.find((c) => c < col - 0.8);
    // Over the wall is a jump with 3 px to spare: take off from the block's very edge.
    if (next === 19 && me.x > 351) return K.Left;
    return next === undefined || next < this.goal ? 0 : jumpTo(next);
  }
}

let last = [0, 0], watchUntil = 0;
/** EYE=1: her eye in both games and every shot in the air, for 40 frames after each super. */
function traceShots(leg: Leg, a: Gunner, b: Gunner): void {
  const now = [supers(leg.A), supers(leg.B)];
  if ((now[0] < last[0] || now[1] < last[1]) && part(leg.A, 2)?.health) { watchUntil = leg.frame + 40; console.log(`SHOT ${leg.frame} by ${now[0] < last[0] ? "A" : ""}${now[1] < last[1] ? "B" : ""}`); }
  last = now;
  if (leg.frame > watchUntil || leg.frame % 4) return;
  const base = romSym("gProjectileData");
  const f = (q: Gunner) => {
    const g = q.g, e = part(g, 2);
    const ps = Array.from({ length: 16 }, (_, i) => base + i * 28).filter((o) => g.read8(o) & 1).map((o) => `t${g.read8(o + 15)}@${g.read16(o + 10) >> 2},${g.read16(o + 8) >> 2}`);
    return `${samus(g).x | 0},${samus(g).y | 0} p${pose(g)} eye ${e?.health} ${e && eyeOpen(g, e.slot) ? "open" : "shut"} y${e ? (e.y * 16) | 0 : ""} [${ps.join(" ")}]`;
  };
  console.log(`  ${leg.frame} A ${f(a)} | B ${f(b)}`);
}

/** The fight, from both inside 4:4, to both games' escapes running. */
export function motherBrain(leg: Leg, max = 60 * 240): boolean {
  const a = new Gunner(leg.A, 17), b = new Gunner(leg.B, 14);
  const start = leg.frame; let down = 0;
  // One of them is through and the tunnel has shut behind her (repro_mbshut.ts): the other goes to
  // her by the map (Start, L) once she stands on her block.
  const inside = (g: Game) => samus(g).x < 300;
  const wait = new Map<Gunner, number>();
  const way = (me: Gunner, o: Gunner): number => {
    const g = me.g, k = me.keys(), t = wait.get(me) ?? -1;
    if (g.read16(G.gMainGameMode) === G.GM_MAP_SCREEN) return onMap(g) && leg.frame % 60 === 0 ? K.L : 0;
    const shut = terrain(g).solid(19, 11) && !inside(g);
    if (!shut || !playing(g) || !inside(o.g) || !onGround(o.g) || samus(o.g).y > 280) { wait.set(me, -1); return k; }
    if (t < 0) leg.assist("4:4", `${g === leg.A ? "A" : "B"} is shut out of Mother Brain's chamber; goes to the partner by the map`);
    wait.set(me, t + 1);
    return (t + 1) % 120 < 3 ? K.Start : 0;
  };
  const dead = () => hasEvent(leg.A, EV.MB) && hasEvent(leg.B, EV.MB);
  while (leg.frame - start < max && !dead()) {
    leg.step(way(a, b), way(b, a));
    if (process.env.EYE) traceShots(leg, a, b);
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
