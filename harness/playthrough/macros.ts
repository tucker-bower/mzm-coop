// Samus's moves, as short button programs the pilot (pilot.ts) tries in a scratch game and
// then plays for real: run, jump (held for a time, steered), morph, roll, bomb, unmorph,
// shoot, and a fire-at-what's-ahead reflex layered on top while standing.
import { G, Key, type Game } from "../lib.ts";
import { terrain, hatches, samus, pose, onGround, breaker, CLIP } from "./room.ts";
import { HATCH_MISSILE } from "../../web/src/generated/game.ts";

const BALL_POSES = new Set([16, 17, 18, 20, 43, 49, 50]);
export const inBall = (g: Game) => BALL_POSES.has(pose(g));
/** +1 facing right, -1 left. */
export const facing = (g: Game) => (g.read16(G.gSamusData + G.SD_LAST_WALL_MID_AIR + 2) & Key.Right ? 1 : -1);
export const dirKey = (d: number) => (d > 0 ? Key.Right : d < 0 ? Key.Left : 0);

/** A move: per-frame keys from the frame index and the game, and when it's over. */
export interface Macro {
  name: string;
  max: number;
  /** Keys for frame i (the game as it is before the frame). */
  keys(i: number, g: Game): number;
  /** Over early (checked after each frame, from frame `min` on). */
  done?(i: number, g: Game): boolean;
  /** No reflex fire layered on (the move uses B itself, or must not shoot). */
  noFire?: boolean;
}

const landed = (i: number, g: Game) => i > 3 && onGround(g);

export const run = (d: number, n: number): Macro => ({ name: `run${d > 0 ? "R" : "L"}${n}`, max: n, keys: () => dirKey(d) });
export const wait = (n: number): Macro => ({ name: `wait${n}`, max: n, keys: () => 0 });
/** Jump: A held `hold` frames; steer `d` from frame `from` until landing. */
export const jump = (d: number, hold: number, from = 0, max = 100): Macro => ({
  name: `jump${d > 0 ? "R" : d < 0 ? "L" : "U"}${hold}${from ? "@" + from : ""}`, max,
  keys: (i) => (i < hold ? Key.A : 0) | (i >= from ? dirKey(d) : 0),
  done: landed,
});
/** Drifting while in the air, until landing. */
export const drift = (d: number): Macro => ({ name: `drift${d}`, max: 90, keys: () => dirKey(d), done: landed });
/** Down twice: crouch, then the ball. */
export const morph = (): Macro => ({ name: "morph", max: 22, noFire: true,
  keys: (i) => (i < 3 || (i >= 7 && i < 10) ? Key.Down : 0), done: (i, g) => i > 10 && pose(g) === 17 });
export const unmorph = (): Macro => ({ name: "unmorph", max: 20, noFire: true,
  keys: (i) => (i < 3 || (i >= 8 && i < 11) ? Key.Up : 0), done: (i, g) => i > 12 && !inBall(g) });
export const roll = (d: number, n: number): Macro => ({ name: `roll${d > 0 ? "R" : "L"}${n}`, max: n, noFire: true, keys: () => dirKey(d) });
/** A bomb, then wait for it (a bomb jump, or a block broken). Steer `d` after the blast. */
export const bomb = (d = 0, n = 50): Macro => ({ name: `bomb${d || ""}`, max: n, noFire: true,
  keys: (i) => (i < 2 ? Key.B : 0) | (i > 22 ? dirKey(d) : 0) });
/** Bomb jumps up a shaft: bombs on the rise's top until it lands (infinite bomb jump). */
export const ibj = (d = 0, n = 240): Macro => ({ name: `ibj${d || ""}`, max: n, noFire: true,
  keys: (i, g) => {
    const vy = g.readS16(G.gSamusData + G.SD_Y_VELOCITY);
    const bombNow = i < 2 || (i > 20 && i % 2 === 0 && vy <= 0 && vy > -24 && !onGround(g));
    return (bombNow ? Key.B : 0) | (i > 40 ? dirKey(d) : 0);
  },
  done: (i, g) => i > 30 && onGround(g),
});
/** Turn to `d`, then shoot (aim: 0 ahead, -1 up). With `missile`, R held (missiles armed). */
export const shoot = (d: number, aim = 0, missile = false, n = 3): Macro => ({ name: `shoot${d > 0 ? "R" : "L"}${aim < 0 ? "up" : ""}${missile ? "M" : ""}`,
  max: 4 + n * 10, noFire: true,
  keys: (i) => {
    const turn = i < 2 ? dirKey(d) : 0;
    const k = i >= 4 && (i - 4) % 10 < 2 ? Key.B : 0;
    return turn | k | (aim < 0 && i >= 2 ? Key.Up : 0) | (missile ? Key.R : 0);
  },
});
/** Jump and shoot down while in the air (blocks under). */
export const jumpShootDown = (): Macro => ({ name: "jumpShootDown", max: 60, noFire: true,
  keys: (i) => (i < 10 ? Key.A : 0) | (i > 6 ? Key.Down : 0) | (i > 8 && i % 6 === 0 ? Key.B : 0), done: landed });

/** Poses 21-28: hanging from a ledge (Power Grip) and pulling herself up. */
export const HANG_FIRST = 21, HANG_LAST = 25;
/** Up from a ledge she hangs from. */
export const climb = (): Macro => ({ name: "climb", max: 70, noFire: true,
  keys: (i) => (i < 4 ? Key.Up : i % 12 === 6 ? Key.A : 0), done: (i, g) => i > 8 && (pose(g) < HANG_FIRST || pose(g) > 28) && onGround(g) });
export const letGo = (): Macro => ({ name: "letGo", max: 90, noFire: true, keys: (i) => (i < 4 ? Key.Down : 0), done: landed });
/** On an elevator's platform: Down or Up, until it takes her out of the room. */
export const lift = (up: boolean): Macro => ({ name: up ? "liftUp" : "liftDown", max: 700, noFire: true, keys: (i) => (i >= 4 && i < 8 ? (up ? Key.Up : Key.Down) : 0),
  done: (i, g) => i > 40 && pose(g) !== G.SPOSE_USING_AN_ELEVATOR && pose(g) !== 31 && pose(g) !== 30 });
/** Down twice in the air, then steer: a ball before she lands (into a tunnel's mouth). */
export const airMorph = (d: number): Macro => ({ name: `airMorph${d || ""}`, max: 80, noFire: true,
  keys: (i) => (i < 2 || (i >= 4 && i < 6) ? Key.Down : 0) | (i >= 7 ? dirKey(d) : 0), done: landed });
/** A jump that turns into a ball at frame `at`. */
export const jumpMorph = (d: number, hold: number, at: number): Macro => ({ name: `jumpMorph${d > 0 ? "R" : "L"}${hold}@${at}`, max: 100, noFire: true,
  keys: (i) => (i < hold ? Key.A : 0) | ((i >= at && i < at + 2) || (i >= at + 4 && i < at + 6) ? Key.Down : 0) | (i < at || i > at + 7 ? dirKey(d) : 0), done: landed });
/** A run-up, then a long jump. */
export const runJump = (d: number, n: number): Macro => ({ name: `runJump${d > 0 ? "R" : "L"}${n}`, max: n + 100,
  keys: (i) => dirKey(d) | (i >= n && i < n + 26 ? Key.A : 0), done: (i, g) => i > n + 4 && onGround(g) });
/** Space Jump: A again each time she starts to fall. */
export const spaceJump = (d: number, n = 90): Macro => ({ name: `space${d > 0 ? "R" : "L"}`, max: n,
  keys: (i, g) => dirKey(d) | (i < 14 || (g.readS16(G.gSamusData + G.SD_Y_VELOCITY) < -40 && i % 2 === 0) ? Key.A : 0), done: (i, g) => i > 20 && onGround(g) });
/** A power bomb laid as a ball (R armed), and time for it to spread. */
export const powerBomb = (): Macro => ({ name: "powerBomb", max: 200, noFire: true, keys: (i) => (i < 8 ? Key.R : 0) | (i >= 4 && i < 6 ? Key.B : 0) });
/** Standing, aiming diagonally (L; Down with it aims low). */
export const shootDiag = (d: number, up: boolean): Macro => ({ name: `diag${d > 0 ? "R" : "L"}${up ? "up" : "dn"}`, max: 26, noFire: true,
  keys: (i) => (i < 2 ? dirKey(d) : 0) | (i >= 2 ? Key.L : 0) | (i >= 4 && !up ? Key.Down : 0) | (i >= 8 && i % 8 < 2 ? Key.B : 0) });
/** Crouched, straight ahead (a block at her knees), then up again. */
export const crouchShoot = (d: number): Macro => ({ name: `crouch${d > 0 ? "R" : "L"}`, max: 40, noFire: true,
  keys: (i) => (i < 2 ? dirKey(d) : 0) | (i >= 4 && i < 6 ? Key.Down : 0) | (i >= 12 && i < 32 && i % 8 < 2 ? Key.B : 0) | (i >= 34 && i < 36 ? Key.Up : 0) });
/** Straight up in the air, shooting up (blocks overhead). */
export const jumpShootUp = (): Macro => ({ name: "jumpShootUp", max: 80, noFire: true,
  keys: (i) => (i < 20 ? Key.A : 0) | (i > 4 ? Key.Up : 0) | (i > 8 && i % 6 === 0 ? Key.B : 0), done: landed });

/** The things worth shooting straight ahead, from where she stands: enemies, closed hatches
 *  and shot blocks. Returns keys for this frame (a 1-frame B every 6 frames, R for a red hatch). */
export function reflexFire(g: Game, i: number, opts: { enemies?: boolean } = {}): number {
  if (inBall(g)) return 0;
  const p = samus(g), f = facing(g);
  const bx = Math.floor(p.x / 16), fy = Math.floor((p.y - 1) / 16);
  let fire = false, missile = false;
  for (const h of hatches(g)) {
    if (h.state !== 0) continue;
    const dx = (h.bx - bx) * f;
    if (dx >= 0 && dx <= 7 && h.by <= fy && h.by + 4 >= fy - 1) { fire = true; if (h.type === HATCH_MISSILE) missile = true; }
  }
  if (!fire) {
    const t = terrain(g);
    for (let k = 1; k <= 4 && !fire; k++) for (const dy of [0, 1]) {
      const x = bx + f * k, y = fy - dy;
      const b = breaker(t.behav(x, y));
      if (b === "shot") fire = true;
      if (b === "missile") { fire = true; missile = true; }
      if (t.solid(x, y) && t.type(x, y) !== CLIP.DOOR && !b) break;
    }
  }
  if (!fire && opts.enemies !== false) {
    const cy = p.y / 16 - 1.2;
    for (let s = 0; s < G.SPRITE_SLOTS; s++) {
      const a = G.gSpriteData + s * G.SPRITE_SIZE;
      if (!(g.read16(a + G.SP_STATUS) & 1) || g.read16(a + G.SP_HEALTH) === 0) continue;
      const col = g.read8(a + G.SP_SAMUS_COLLISION);
      const ball = (g.read8(a + G.SP_PROPERTIES) & G.SP_PROPS_SECONDARY) !== 0 && g.read8(a + G.SP_ID) === G.SSPRITE_CHOZO_BALL && col === 1; // a closed item ball
      if (col < 3 && !ball) continue;
      const ex = g.read16(a + G.SP_X) / 64, ey = g.read16(a + G.SP_Y) / 64;
      const dx = (ex - p.x / 16) * f;
      if (dx > 0.3 && dx < 8 && Math.abs(ey - cy) < 1.4) { fire = true; break; }
    }
  }
  if (!fire) return 0;
  return (i % 6 === 0 ? Key.B : 0) | (missile ? Key.R : 0);
}
