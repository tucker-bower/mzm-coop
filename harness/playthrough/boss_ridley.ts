// Boss sweep: Ridley (3:12), from the eye door's room (3:11) by its door 28. The pilot is the
// trailer's (local/trailer/ridley_ai.ts): it spin-jumps about, and fires charged shots, missiles
// and supers at him. B goes in with little energy, dies, and must stay down until the kill.
//   node harness/playthrough/boss_ridley.ts [seed] [nodie]
import { runBoss, KITS, EV, K, G, sprites, pos, spose, AIR, rng, supers, playing, dying, event, table, type BossSpec, type Ctx } from "./boss_ai.ts";
import type { Game } from "../lib.ts";

export const ridleyOf = (g: Game) => sprites(g).find((x) => x.id === G.PSPRITE_RIDLEY && !x.secondary);
export interface Style { missileP: number; superP: number; chargeP: number; jumpP: number; minX: number; maxX: number; react: number }
export const STYLE_A: Style = { missileP: 0.75, superP: 1, chargeP: 0.5, jumpP: 0.7, minX: 200, maxX: 344, react: 6 };
export const STYLE_B: Style = { missileP: 0.75, superP: 1, chargeP: 0.45, jumpP: 0.75, minX: 200, maxX: 344, react: 8 };

export class Pilot {
  g: Game; r: () => number; st: Style;
  mode = "idle"; t = 0; dur = 0; dir = 0; holdA = 0; jumps = 0; charge = 0; shots = 0; gap = 0; armed = 0;
  wantSuper = false; superOn = false; selT = 0; aim = 0; mash = 0; lastPose = 0; stuck = 0; lastY = 0;
  constructor(g: Game, seed: number, st: Style) { this.g = g; this.r = rng(seed); this.st = st; }
  rid() { const x = ridleyOf(this.g); return x ? { x: x.x * 16, y: x.y * 16, pose: x.pose } : null; }
  ri(a: number, b: number) { return a + Math.floor(this.r() * (b - a + 1)); }
  /** Keys this frame. */
  keys(): number {
    const g = this.g, me = pos(g), p = spose(g), R = this.rid();
    const air = AIR.has(p);
    const face = R ? (R.x < me.x ? K.Left : K.Right) : K.Left;
    let k = 0;
    this.t++;
    // grabbed by the claw / stuck in the air: mash out
    if (Math.abs(me.y - this.lastY) < 0.3 && air) this.stuck++; else this.stuck = 0;
    this.lastY = me.y;
    if (this.stuck > 10) { this.mash++; return [K.A, K.B, K.Left, K.Right, K.Up, 0][this.ri(0, 5)] | (this.mash % 2 ? 0 : K.A); }
    // switch missile type (Select toggles missiles/supers) when not armed
    if (this.selT > 0) { this.selT--; return this.selT === 1 ? K.Select : 0; }
    if (this.mode === "idle" || this.t >= this.dur) this.next(me, R, air);
    // aim relative to Ridley
    const dx = R ? R.x - me.x : 0, dy = R ? R.y - (me.y - 24) : 0;
    let aimK = 0;
    if (R) {
      if (Math.abs(dx) < 28 && dy < -20) aimK = K.Up;
      else if (dy < -Math.abs(dx) * 0.45) aimK = K.L; // diagonal up
      else if (dy > Math.abs(dx) * 0.6 && air) aimK = K.L | K.Down;
    }
    if (this.charge > 0) { k |= K.B; if (this.charge > 1) this.charge--; else if (this.mode !== "shoot") { this.mode = "shoot"; this.t = 0; this.dur = 30; this.dir = 0; } }
    switch (this.mode) {
      case "jump": {
        // spin jump toward a spot, re-jump (space jump) while falling, fire at the top
        k |= this.dir;
        if (this.holdA > 0) { k |= K.A; this.holdA--; }
        else if (air && this.jumps > 0 && this.vy() < 0 && this.r() < 0.25) { this.jumps--; this.holdA = this.ri(10, 22); }
        else if (!air && this.t > 6) this.mode = "shoot", this.t = 0, this.dur = this.ri(20, 50), this.dir = 0;
        if (me.x < this.st.minX) this.dir = K.Right; if (me.x > this.st.maxX) this.dir = K.Left;
        if (this.jumps === 0 && air && this.vy() < 40 && this.r() < 0.4) { this.mode = "shoot"; this.t = 0; this.dur = this.ri(14, 30); this.dir = 0; }
        break;
      }
      case "shoot": {
        k |= aimK;
        if (this.t < 3) k |= face;
        if (this.armed) k |= K.R;
        if (this.t < this.st.react) break; // turn and aim first
        if (this.gap > 0) this.gap--;
        else if (this.shots > 0) {
          this.shots--; this.gap = this.ri(8, 22);
          if (this.charge > 0) { this.charge = 0; k &= ~K.B; } // release: the charged shot
          else k |= K.B;
        }
        if (this.shots === 0 && this.gap === 0) this.dur = Math.min(this.dur, this.t + 2);
        break;
      }
      case "run": {
        k |= this.dir;
        if (me.x < this.st.minX + 8) this.dir = K.Right; if (me.x > this.st.maxX - 8) this.dir = K.Left;
        break;
      }
    }
    return k;
  }
  vy() { return (this.g.read16(G.gSamusData + G.SD_Y_VELOCITY) << 16) >> 16; }
  next(me: { x: number; y: number }, R: any, air: boolean) {
    const r = this.r();
    this.t = 0; this.armed = 0;
    const towardMid = me.x < 272 ? K.Right : K.Left;
    // what to shoot next time
    const m = this.r();
    if (m < this.st.missileP) { this.armed = 1; this.shots = this.ri(1, 3); this.charge = 0; this.wantSuper = supers(this.g) > 0 && this.r() < this.st.superP; }
    else if (m < this.st.missileP + this.st.chargeP) { this.charge = this.ri(58, 66); this.shots = 1; }
    else { this.shots = this.ri(2, 4); this.charge = 0; }
    if (this.armed && this.wantSuper !== this.superOn) { this.superOn = this.wantSuper; this.selT = 3; }
    if (!air && R && Math.abs(R.x - me.x) < 60 && this.r() < 0.8) {
      // too close to his body: get away (or over him when cornered)
      let away = R.x < me.x ? K.Right : K.Left;
      if ((away === K.Right && me.x > this.st.maxX - 30) || (away === K.Left && me.x < this.st.minX + 30)) away = away === K.Right ? K.Left : K.Right;
      this.mode = "jump"; this.dur = 200; this.holdA = this.ri(16, 30); this.jumps = this.ri(1, 2); this.dir = away;
      return;
    }
    if (!air && r < this.st.jumpP) {
      this.mode = "jump"; this.dur = 200; this.holdA = this.ri(14, 30); this.jumps = this.ri(0, 2);
      this.dir = this.r() < 0.7 ? (this.r() < 0.5 ? K.Left : K.Right) : towardMid;
      if (this.r() < 0.25) this.dir = 0;
    } else if (!air && r < 0.9) { this.mode = "run"; this.dur = this.ri(8, 24); this.dir = this.r() < 0.5 ? K.Left : K.Right;  }
    else { this.mode = "shoot"; this.dur = this.ri(15, 40); }
  }
}

export function ridley(seed = 1, die = true): BossSpec {
  let pa: Pilot | null = null, pb: Pilot | null = null;
  return {
    name: "Ridley", area: 3, ante: 11, room: 12, startDoor: 28, exitDoor: 30, kit: KITS.ridley,
    events: [EV.CHARGE, EV.HIJUMP_OBT, EV.IMAGO, EV.COCOON, EV.RIDLEY_GADORA, EV.GRAVITY], watchEvents: [EV.RIDLEY],
    dier: die ? "b" : undefined, dierEnergy: 299,
    fight: (c: Ctx) => {
      const { a, b } = c.p;
      pa ??= new Pilot(a.game, seed * 31 + 5, STYLE_A); pb ??= new Pilot(b.game, seed * 57 + 3, STYLE_B);
      const f = (h: Pilot) => (playing(h.g) && !dying(h.g) && ridleyOf(h.g) ? h.keys() : 0);
      return [f(pa), f(pb)];
    },
    beaten: (g) => event(g, EV.RIDLEY),
    present: (g) => !!ridleyOf(g),
  };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await runBoss(ridley(Number(process.argv[2] ?? 1), process.argv[3] !== "nodie"));
  console.log(table([r]));
  process.exit(r.fails.length ? 1 : 0);
}
