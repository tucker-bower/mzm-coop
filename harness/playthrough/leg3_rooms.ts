// Leg 3's rooms: both players sweep one by its waypoints (leg3_walk.ts), freeze and missile the
// Metroids that wake (leg3_hunter.ts), and leave by the next door. Buttons only.
import { G, K, playing, samus, roomKey, hasEvent, locked, metroids, energy, missiles, supers, pose, grabbed, cam } from "./leg3_kit.ts";
import { Hunter } from "./leg3_hunter.ts";
import { Walker, WAYS } from "./leg3_walk.ts";
import { bankObjects } from "../ext.ts";
import { doorTo } from "./pilot.ts";
import { OUTDIR, type Leg } from "./leg.ts";
import { writePng, type Game } from "../lib.ts";

const say = (g: Game) => `${roomKey(g)} ${samus(g).x | 0},${samus(g).y | 0} e${energy(g)} m${missiles(g)} s${supers(g)} left ${metroids(g).map((m) => `${m.px | 0},${m.py | 0}:hp${m.health}${m.frozen ? "F" : ""}`).join(" ") || "none"}`;

/** Through a room to the next one, both; `event` set: it's a Metroid room and must be cleared first. */
export function cross(leg: Leg, to: number, event: number | null, seed = 1, max = 60 * 120): boolean {
  const gs = [leg.A, leg.B], from = roomKey(leg.A), room = +from.split(":")[1], next = `4:${to}`;
  const door = doorTo(leg.A, to)!.id;
  const walk = gs.map((g) => new Walker(g, WAYS[`${room}>${to}`] ?? [], door, `${room}>${to}`));
  const hunt = [new Hunter(leg.A, seed), new Hunter(leg.B, seed + 50)];
  const clear = (g: Game) => event === null || (hasEvent(g, event) && !locked(g));
  const start = leg.frame, deaths = [0, 0], fought = [false, false];
  const shots: Uint8Array[] = [];
  let done = false;
  const key = (i: number): number => {
    const g = gs[i];
    if (roomKey(g) !== from) return 0;
    if (pose(g) === G.SPOSE_DYING) deaths[i]++;
    if (!playing(g)) return 0;
    const k = event === null ? null : hunt[i].keys();
    if (k !== null) { fought[i] = true; return k; }
    if (fought[i]) { fought[i] = false; walk[i].locate(); }
    return walk[i].keys(clear(g));
  };
  while (leg.frame - start < max && !done) {
    const ks = [key(0), key(1)];
    leg.step(ks[0], ks[1]);
    if (process.env.SHOT && leg.frame >= +process.env.SHOT && leg.frame < +process.env.SHOT + 48 && leg.frame % 4 === 0) shots.push(leg.A.video().slice(), leg.B.video().slice());
    if (process.env.OBJ && leg.frame >= +process.env.OBJ && leg.frame < +process.env.OBJ + 90 && leg.frame % 3 === 0) {
      const c = cam(leg.A), b = samus(leg.B), pr = leg.p.a.partnerPresence as unknown as Record<string, unknown> | null, n = leg.p.a.mailbox.partnerOamCount;
      console.log(`OBJ ${leg.frame} B at screen ${(b.x - c.x) | 0},${(b.y - c.y) | 0} pose ${pose(leg.B)}; ${n} objects ${bankObjects(leg.A).slice(0, n).map((o) => `${o[1] & 511},${o[0] & 255}`).join(" ")} ${pr ? Object.keys(pr).slice(0, 0) : "no presence"}`);
    }
    if (process.env.T && leg.frame - start > +process.env.T && leg.frame - start < +process.env.T + 160 && leg.frame % 4 === 0) console.log(leg.frame, gs.map((g, i) => `${"AB"[i]} ${samus(g).x | 0},${samus(g).y | 0} p${pose(g)} k${ks[i].toString(16)} grab${grabbed(g)} ${metroids(g).filter((m) => Math.abs(m.py - samus(g).y) < 60).map((m) => `${m.px | 0},${m.py | 0} p${m.pose.toString(16)} f${m.frozen}`)}`).join(" | "));
    done = gs.every((g) => roomKey(g) === next && playing(g));
    if (process.env.V && (leg.frame - start) % 600 === 0) leg.note(`  A w${walk[0].i} ${say(leg.A)} | B w${walk[1].i} ${say(leg.B)}`);
  }
  if (shots.length) {
    const W = 960, H = 160 * Math.ceil(shots.length / 4), im = new Uint8Array(W * H * 4);
    shots.forEach((f, q) => { for (let y = 0; y < 160; y++) im.set(f.subarray(y * 960, y * 960 + 960), ((Math.floor(q / 4) * 160 + y) * W + (q % 4) * 240) * 4); });
    writePng(`${OUTDIR}/leg3/shot.png`, im, W, H);
  }
  const extra = event === null ? "" : `; latches A ${hunt[0].latches} B ${hunt[1].latches}`;
  leg.note(`${from}>${to} ${done ? "ok" : "FAILED"} in ${leg.frame - start} f${extra}; deaths ${deaths.map((d) => (d ? 1 : 0))}; walker stuck ${JSON.stringify(walk.flatMap((q) => q.stuckAt))}; A ${say(leg.A)} | B ${say(leg.B)}`);
  if (done) leg.run(20);
  return done;
}
