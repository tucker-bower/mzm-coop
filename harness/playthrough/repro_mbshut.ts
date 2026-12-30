// Repro: Mother Brain's chamber (4:4) is entered by a ball tunnel over its wall (row 11). When one
// Samus is through, the game shuts it behind her, in both games: the partner can't get in.
// Set-up: the Zebetites already destroyed, both by the room's door. Then buttons only.
//   node harness/playthrough/repro_mbshut.ts          B goes in, then A tries for 2400 frames
//   node harness/playthrough/repro_mbshut.ts first    control: B waits outside, A goes in the same way
//   node harness/playthrough/repro_mbshut.ts auth     A (the authority) goes in first, then B tries
//   node harness/playthrough/repro_mbshut.ts map      B goes in and stands on her block, then A tries L on the map
import { startAt, EV, G, K, playing, samus, energy } from "./leg3_kit.ts";
import { Gunner } from "./leg3_mb.ts";
import { terrain } from "./room.ts";
import type { Game } from "../lib.ts";
const mode = process.argv[2] ?? "second";
const leg = await startAt("repro_mbshut", 4, 4, 3, [EV.ZEB1, EV.ZEB1 + 1, EV.ZEB1 + 2, EV.ZEB1 + 3]);
const inside = (g: Game) => samus(g).x < 300;
const tunnel = (g: Game) => [18, 19, 20, 21].map((x) => (terrain(g).solid(x, 11) ? "#" : ".")).join("");
const say = (t: string) => console.log(`${t}: tunnel (cols 18-21, row 11) A ${tunnel(leg.A)} B ${tunnel(leg.B)}; A ${samus(leg.A).x | 0},${samus(leg.A).y | 0} e${energy(leg.A)}, B ${samus(leg.B).x | 0},${samus(leg.B).y | 0} e${energy(leg.B)}`);
console.log(`roles: A ${leg.p.a.enemies.role} B ${leg.p.b.enemies.role} (authority ${G.COOP_ROLE_AUTHORITY})`);
if (mode === "auth") {
  const x = new Gunner(leg.A, 17), y = new Gunner(leg.B, 22);
  if (!leg.until(() => inside(leg.A), 3000, () => [x.keys(), y.keys()])) { say("A never got in"); process.exit(2); }
  leg.run(30, 0, 0); say("A is in"); y.goal = 14;
  const t0 = leg.frame, got = leg.until(() => inside(leg.B), 2400, () => [x.keys(), y.keys()]);
  say(got ? `B GOT IN after ${leg.frame - t0} frames` : `B SHUT OUT for ${leg.frame - t0} frames`);
  process.exit(got ? 0 : 1);
}
const a = new Gunner(leg.A, 22), b = new Gunner(leg.B, mode === "first" ? 22 : 17);
say("start");
if (mode !== "first" && !leg.until(() => inside(leg.B), 3000, () => [a.keys(), b.keys()])) { say("B never got in"); process.exit(2); }
leg.run(30, 0, 0);
if (mode !== "first") say("B is in");
a.goal = 14;
const at = leg.frame;
let ok = false;
/** B is standing on her block inside (where L would put A). */
const bStands = () => inside(leg.B) && samus(leg.B).y < 280 && leg.B.read8(G.gSamusData + G.SD_STANDING) === G.STANDING_GROUND;
if (mode === "map") {
  const onMap = () => leg.A.read16(G.gMainGameMode) === G.GM_MAP_SCREEN && leg.A.read8(G.gSubGameModeStage) === G.PAUSE_RUNNING &&
    leg.A.read8(G.gNonGameplayRam + G.PAUSE_STATE) === G.PAUSE_STATE_MAP;
  console.log(`B stands inside: ${leg.until(bStands, 900, () => [0, b.keys()])} at ${samus(leg.B).x | 0},${samus(leg.B).y | 0}`);
  for (let t = 0; t < 1500 && !ok; t++) { leg.step(onMap() ? (t % 60 === 0 ? K.L : 0) : t % 400 < 3 && playing(leg.A) ? K.Start : 0, b.keys()); ok = playing(leg.A) && inside(leg.A); }
  console.log(`map: ${JSON.stringify(leg.p.a.go.stats)}`);
} else ok = leg.until(() => inside(leg.A), 2400, () => [a.keys(), b.keys()]);
say(ok ? `A GOT IN after ${leg.frame - at} frames` : `A SHUT OUT for ${leg.frame - at} frames`);
process.exit(ok ? 0 : 1);
