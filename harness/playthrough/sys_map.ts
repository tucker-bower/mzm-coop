// Sweep: the partner on the pause map (D44) in every area. Same area: their marker on their
// tile, placed where the game would put yours on it. Other area: not on your area's map; and
// with Select (changing areas) onto their area's map, what shows. A sheet per area.
//   node harness/playthrough/sys_map.ts
import { G, Key, warp, playing, AREA, gear, LATE, room, watchedPair, logger, Clip, type Watch } from "./sys_lib.ts";
import type { Game } from "../lib.ts";

const { log } = logger("sys_map");
/** Two rooms per area, apart on the map. */
const ROOMS: [number, number, number][] = [[0, 4, 12], [1, 4, 20], [2, 3, 36], [3, 3, 20], [4, 3, 11], [5, 1, 4], [6, 10, 21]];

const pauseState = (g: Game) => g.read8(G.gNonGameplayRam + G.PAUSE_STATE);
const onMap = (g: Game) => g.read16(G.gMainGameMode) === G.GM_MAP_SCREEN && g.read8(G.gSubGameModeStage) === G.PAUSE_RUNNING && pauseState(g) === G.PAUSE_STATE_MAP;
const tileOf = (g: Game) => [g.read8(G.gMinimapX), g.read8(G.gMinimapY)];
const partnerTile = (g: Game) => [g.read8(G.COOP_STATE + G.COOP_STATE_PARTNER_MAP_X), g.read8(G.COOP_STATE + G.COOP_STATE_PARTNER_MAP_Y)];
interface Obj { slot: number; x: number; y: number; tile: number; palette: number }
function oam(g: Game): Obj[] {
  const out: Obj[] = [];
  for (let slot = 0; slot < 128; slot++) {
    const a0 = g.read16(0x07000000 + slot * 8), a1 = g.read16(0x07000002 + slot * 8), a2 = g.read16(0x07000004 + slot * 8);
    if ((a0 & 0x300) === 0x200) continue;
    out.push({ slot, x: a1 & 0x1ff, y: a0 & 0xff, tile: a2 & 0x3ff, palette: a2 >> 12 });
  }
  return out;
}
const theirs = (g: Game) => oam(g).find((s) => s.slot === G.MAP_ICON_SLOT && s.palette === G.MAP_PARTNER_PALETTE);
const yours = (g: Game) => oam(g).find((s) => s.slot !== G.MAP_ICON_SLOT && [0, 2, 4].includes(s.tile - G.MAP_ICON_TILE) && s.palette === G.MAP_ICON_PALETTE);

const results: string[] = [];
const fail = (s: string) => { results.push("FAIL " + s); log("FAIL " + s); };
const ok = (s: string) => { results.push("ok   " + s); log("ok   " + s); };

function openMap(w: Watch): boolean {
  w.run(3, Key.Start);
  if (w.until(() => onMap(w.p.a.game), 300) < 0) return false;
  w.run(10);
  return true;
}
function closeMap(w: Watch): void {
  w.run(3, Key.Start);
  w.until(() => playing(w.p.a.game), 400);
  w.run(10);
}
/** Watches the map for 140 frames: where theirs and yours were. */
function observe(w: Watch, clip?: Clip) {
  const A = w.p.a.game;
  const seen: number[][] = [], mine: number[][] = [];
  if (clip) w.clipA = clip;
  for (let i = 0; i < 140; i++) {
    w.step();
    const t = theirs(A), y = yours(A);
    if (t) seen.push([t.x, t.y]);
    if (y) mine.push([y.x, y.y]);
  }
  w.clipA = null;
  return { seen, mine };
}

const w = await watchedPair({}, undefined, log);
for (const g of [w.p.a.game, w.p.b.game]) { gear(g, LATE); g.write8(G.gEquipment + G.EQ_MAP_STATUS, 0x7f); }
w.run(30);
for (const [area, ra, rb] of ROOMS) {
  w.label = `map ${AREA[area]}`;
  warp(w.p.b.game, area, rb, 0xff, () => w.step());
  w.run(60, 0, Key.Left);
  warp(w.p.a.game, area, ra, 0xff, () => w.step());
  w.run(60, Key.Left);
  const tA = tileOf(w.p.a.game), tB = tileOf(w.p.b.game);
  if (!openMap(w)) { fail(`${w.label}: map never opened`); continue; }
  const pt = partnerTile(w.p.a.game);
  const clip = new Clip(200);
  const o = observe(w, clip);
  clip.sheet(`sys_map_${area}`, 12, 0, 140);
  const at = o.seen[0], me = o.mine[0];
  const want = me ? [me[0] + 8 * (tB[0] - tA[0]), me[1] + 8 * (tB[1] - tA[1])] : null;
  const where = `A ${room(w.p.a.game)} tile ${tA}, B ${room(w.p.b.game)} tile ${tB}; A's game has B at ${pt}; drawn at ${at ?? "-"}, yours at ${me ?? "-"}, want ${want ?? "?"}`;
  if (pt[0] !== tB[0] || pt[1] !== tB[1]) fail(`${w.label}: partner tile wrong: ${where}`);
  else if (!o.seen.length) fail(`${w.label}: partner never drawn: ${where}`);
  else if (!want || o.seen.some((s) => s[0] !== want[0] || s[1] !== want[1])) fail(`${w.label}: partner drawn off their tile: ${where}`);
  else ok(`${w.label}: ${where} (${o.seen.length} frames shown)`);
  closeMap(w);
}
// Different areas: not on A's map; then Select (change areas) through the maps.
for (const [ai, bi] of [[0, 1], [2, 3], [5, 6], [6, 4]] as const) {
  w.label = `map ${AREA[ai]} vs ${AREA[bi]}`;
  warp(w.p.b.game, bi, ROOMS[bi][2], 0xff, () => w.step());
  w.run(40, 0, Key.Left);
  warp(w.p.a.game, ai, ROOMS[ai][1], 0xff, () => w.step());
  w.run(40);
  if (!openMap(w)) { fail(`${w.label}: map never opened`); continue; }
  const o = observe(w);
  if (o.seen.length) fail(`${w.label}: B drawn on A's own area's map (${AREA[ai]}) at ${o.seen[0]}`);
  else ok(`${w.label}: not on ${AREA[ai]}'s map`);
  // Select through the other areas' maps: their icon blinks on their area's, and on no other.
  // (Which map is which: the sheet.)
  const clip = new Clip(1600), shown: { n: number; at?: number[] }[] = [];
  for (let k = 0; k < 7; k++) {
    w.step(Key.Select);
    w.clipA = clip;
    w.run(50);
    const o2 = observe(w, clip);
    shown.push({ n: o2.seen.length, at: o2.seen[0] });
  }
  clip.sheet(`sys_map_select_${ai}_${bi}`, 48);
  const on = shown.filter((s) => s.n > 0);
  const line = shown.map((s, k) => `${k}:${s.n ? `${s.n}/140@${s.at}` : "-"}`).join(" ");
  if (on.length !== 1) fail(`${w.label}: B shown on ${on.length} of the 7 maps Select goes through, want 1: ${line}`);
  else if (on[0].n > 130) fail(`${w.label}: B's icon doesn't blink: ${line}`);
  else ok(`${w.label}: B blinks on one map only: ${line}`);
  closeMap(w);
}
log("\n== summary");
for (const r of results) log(r);
log(`watch failures: ${w.failures.length}`);
for (const f of w.failures) log(`  ${f.key}: ${f.what}`);
process.exit(results.some((r) => r.startsWith("FAIL")) || w.failures.length ? 1 : 0);
