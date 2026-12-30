// Repro: on another area's pause map (Select), the partner who is in that area doesn't blink: the
// game stops your icon's animation there, and theirs is timed by it (module/map_partner.c), so it's
// either solid or missing, by the blink's frame when Select was pressed.
//   node harness/playthrough/repro_mapicon.ts     exits 1 while the bug is there
import { linkedPair, warp, G, Key } from "../lib.ts";
const shown: Record<string, number> = {};
for (const when of ["yours on (frame 0)", "yours off (frame 4)", "control: own area's map"]) {
  const p = await linkedPair();
  const A = p.a.game;
  const own = when.startsWith("control");
  for (const g of [A, p.b.game]) g.write8(G.gEquipment + G.EQ_MAP_STATUS, 0x7f); // set-up: every map
  warp(p.b.game, own ? 0 : 1, own ? 12 : 20, 0xff, () => p.step());
  warp(A, 0, 4, 0xff, () => p.step());
  p.run(40);
  p.run(4, Key.Start);
  p.run(150);
  const frame = () => A.read8(G.gNonGameplayRam + G.PAUSE_SAMUS_ICON_FRAME);
  const want = when.includes("frame 4") ? 4 : 0;
  for (let i = 0; i < 200 && frame() !== want; i++) p.step();
  if (!own) p.run(3, Key.Select); // Brinstar's map to Kraid's
  p.run(60);
  const icons = () => A.read16(G.COOP_STATE + G.COOP_STATE_MAP_ICONS);
  const i0 = icons();
  p.run(240);
  shown[when] = icons() - i0;
  console.log(`${when}: B's icon drawn ${shown[when]} of 240 frames${own ? "" : " on Kraid's map, where B is"}`);
  p.done();
}
const bad = Object.values(shown).some((n) => n === 0 || n === 240);
console.log(bad ? "BUG: want some of the 240 in every case (it blinks)" : "ok");
process.exit(bad ? 1 : 0);
