// The partner on the pause screen's map (D44, docs/design/go-to-partner.md), in real games: on
// the tile their own game marks them on, as Samus's head tinted blue, shown while yours blinks
// off, and by its own count on another area's map (#68); and not on a map they aren't on, nor on
// the status screen.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, G, Key, type Game } from "../lib.ts";

type Pair = Awaited<ReturnType<typeof linkedPair>>;
interface Sprite { slot: number; x: number; y: number; tile: number; palette: number }

const pauseState = (g: Game) => g.read8(G.gNonGameplayRam + G.PAUSE_STATE);
const onMap = (g: Game) =>
  g.read16(G.gMainGameMode) === G.GM_MAP_SCREEN && g.read8(G.gSubGameModeStage) === G.PAUSE_RUNNING && pauseState(g) === G.PAUSE_STATE_MAP;
const icons = (g: Game) => g.read16(G.COOP_STATE + G.COOP_STATE_MAP_ICONS);
const tileOf = (g: Game) => [g.read8(G.gMinimapX), g.read8(G.gMinimapY)];
const partnerTile = (g: Game) => [g.read8(G.COOP_STATE + G.COOP_STATE_PARTNER_MAP_X), g.read8(G.COOP_STATE + G.COOP_STATE_PARTNER_MAP_Y)];

/** The hardware's sprites that are shown. */
function sprites(g: Game): Sprite[] {
  const out: Sprite[] = [];
  for (let slot = 0; slot < 128; slot++) {
    const a0 = g.read16(0x07000000 + slot * 8), a1 = g.read16(0x07000002 + slot * 8), a2 = g.read16(0x07000004 + slot * 8);
    if ((a0 & 0x300) === 0x200) continue; // hidden
    out.push({ slot, x: a1 & 0x1ff, y: a0 & 0xff, tile: a2 & 0x3ff, palette: a2 >> 12 });
  }
  return out;
}
const theirs = (g: Game) => sprites(g).find((s) => s.slot === G.MAP_ICON_SLOT && s.palette === G.MAP_PARTNER_PALETTE);
/** Yours, facing any way (the game's frames 0-2: Samus's head turning, all placed alike). */
const yours = (g: Game) => sprites(g).find((s) => s.slot !== G.MAP_ICON_SLOT && [0, 2, 4].includes(s.tile - G.MAP_ICON_TILE) && s.palette === G.MAP_ICON_PALETTE);

/** Steps until your icon blinks off (its frame 4): ours would then show, but for the screen. */
function whileYoursIsOff(p: Pair): void {
  for (let i = 0; i < 100 && p.a.game.read8(G.gNonGameplayRam + G.PAUSE_SAMUS_ICON_FRAME) !== 4; i++) p.step();
}

function openMap(p: Pair): void {
  p.run(4, Key.Start);
  for (let i = 0; i < 300 && !onMap(p.a.game); i++) p.step();
  assert.ok(onMap(p.a.game), "A's map is open");
  p.run(10);
}

export const tests: Test[] = [
  {
    name: "your partner is on your map: on your tile, where you are, tinted, while yours blinks off",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      const A = p.a.game, B = p.b.game;
      // Both start on the file's first spot.
      p.run(30);
      assert.deepEqual(tileOf(A), tileOf(B), "the same tile");
      openMap(p);
      assert.deepEqual(partnerTile(A), tileOf(B), "A has B's tile as B's game has it");
      let theirsOnly = 0, yoursOnly = 0;
      let at: number[] | null = null;
      const seen: number[][] = [];
      for (let i = 0; i < 132; i++) {
        // (Ours is drawn before the pause screen's frame: as yours was at the last one.)
        const frame = A.read8(G.gNonGameplayRam + G.PAUSE_SAMUS_ICON_FRAME);
        p.step();
        const t = theirs(A), y = yours(A);
        if (t) {
          assert.equal(t.tile, G.MAP_ICON_TILE, "Samus's head");
          assert.ok(frame >= 3, `only while yours turns or blinks off (${frame})`);
        }
        if (y) {
          at = [y.x, y.y];
          yoursOnly++;
        }
        if (t) {
          seen.push([t.x, t.y]);
          if (!y) theirsOnly++;
        }
      }
      assert.ok(theirsOnly >= 20 && yoursOnly >= 30, `they take turns (${theirsOnly} B alone, ${yoursOnly} A)`);
      assert.ok(at && seen.every((s) => s[0] === at![0] && s[1] === at![1]), `B's icon where the game puts A's, the same tile: ${JSON.stringify(seen[0])} ${JSON.stringify(at)}`);
      // B's colours: A's icon's, red and blue swapped.
      for (let c = 1; c < 16; c++) {
        const mine = A.read16(0x05000200 + G.MAP_ICON_PALETTE * 32 + c * 2), b = A.read16(0x05000200 + G.MAP_PARTNER_PALETTE * 32 + c * 2);
        assert.equal(b, ((mine & 0x1f) << 10) | (mine & 0x3e0) | ((mine >> 10) & 0x1f), `colour ${c}`);
      }
      // The world map (A): the areas, not their rooms; not there.
      whileYoursIsOff(p);
      p.step(Key.A);
      p.run(30);
      assert.ok(A.read8(G.gNonGameplayRam + G.PAUSE_ON_WORLD_MAP), "the world map");
      const world = icons(A);
      p.run(70);
      assert.equal(icons(A), world, "none on the world map");
      p.done();
    },
  },
  {
    name: "your partner elsewhere: on their tile; not on another area's map, nor on the status screen",
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      const A = p.a.game, B = p.b.game;
      warp(B, 0, 2, 0xff, () => p.step());
      // Just past a screen's width into the room: a tile on, as the minimap counts (from 2 blocks in).
      const x = () => B.read16(G.gSamusData + G.SD_X);
      for (let i = 0; i < 300 && x() < 15 * 64 + 8; i++) p.step(0, Key.Right);
      p.run(30);
      assert.ok(x() >= 15 * 64 && x() < 17 * 64, `B where the 2 blocks count (${x()})`);
      assert.notDeepEqual(tileOf(B), tileOf(A), "B is elsewhere in Brinstar");
      openMap(p);
      assert.deepEqual(partnerTile(A), tileOf(B), "B's tile, as B's game has it");
      const shown = icons(A);
      p.run(70);
      assert.ok(icons(A) > shown, "shown");
      assert.ok(sprites(A).every((s) => s.palette !== G.MAP_PARTNER_PALETTE || s.slot === G.MAP_ICON_SLOT), "no map sprite of the game's own uses B's palette row");
      // The status screen: not there.
      whileYoursIsOff(p);
      p.step(Key.R);
      for (let i = 0; i < 120 && pauseState(A) !== G.PAUSE_STATE_STATUS; i++) p.step();
      assert.equal(pauseState(A), G.PAUSE_STATE_STATUS, "the status screen");
      const status = icons(A);
      p.run(70);
      assert.equal(icons(A), status, "none on the status screen");
      assert.equal(theirs(A), undefined);
      // Back to the map: there again.
      p.step(Key.L);
      for (let i = 0; i < 120 && !onMap(A); i++) p.step();
      p.run(70);
      assert.ok(icons(A) > status, "back on the map: shown again");
      // B in Kraid's area: A's map is Brinstar's, so B isn't on it.
      p.run(4, Key.Start);
      for (let i = 0; i < 300 && A.read16(G.gMainGameMode) !== G.GM_INGAME; i++) p.step();
      warp(B, 1, 4, 0xff, () => p.step());
      p.run(30);
      openMap(p);
      const other = icons(A);
      p.run(70);
      assert.equal(icons(A), other, "none on another area's map");
      p.done();
    },
  },
  {
    name: "on another area's map, where your icon isn't, your partner's blinks too, whenever you switched to it (#68)",
    async run() {
      needRom();
      const p = await linkedPair();
      const A = p.a.game, B = p.b.game;
      const frameOf = () => A.read8(G.gNonGameplayRam + G.PAUSE_SAMUS_ICON_FRAME);
      for (const g of [A, B]) g.write8(G.gEquipment + G.EQ_MAP_STATUS, 0x7f); // set-up: every area's map
      warp(B, 1, 20, 0xff, () => p.step());
      p.run(40);
      for (const want of [0, 4]) {
        const how = `switched with your icon ${want ? "off" : "on"}`;
        openMap(p);
        for (let i = 0; i < 200 && frameOf() !== want; i++) p.step();
        p.run(3, Key.Select); // Brinstar's map to Kraid's, where B is
        const seen: boolean[] = [];
        const places = new Set<string>();
        for (let i = 0; i < 240; i++) {
          p.step();
          const t = theirs(A);
          seen.push(!!t);
          if (t) places.add(`${t.x},${t.y}`);
          assert.equal(yours(A), undefined, "yours isn't on this map");
        }
        assert.ok(seen.indexOf(true) >= 0 && seen.indexOf(true) < 12, `${how}: shown at once (frame ${seen.indexOf(true)})`);
        const runs = seen.map(Number).join("").match(/0+|1+/g)!.slice(1, -1);
        const shown = seen.filter(Boolean).length;
        assert.ok(shown >= 90 && shown <= 130, `${how}: shown ${shown} of 240 frames`);
        assert.ok(runs.length >= 5 && runs.every((r) => r.length === (r[0] === "1" ? 30 : 36)), `${how}: 30 on, 36 off (${runs.map((r) => r[0] + "x" + r.length)})`);
        assert.equal(places.size, 1, `${how}: in one place (${[...places].join(" ")})`);
        p.run(4, Key.Start);
        for (let i = 0; i < 300 && A.read16(G.gMainGameMode) !== G.GM_INGAME; i++) p.step();
        p.run(30);
      }
      p.done();
    },
  },
];
