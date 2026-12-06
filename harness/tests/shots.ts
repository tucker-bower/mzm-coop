// Seeing the partner's shots: their projectiles drawn in your game, as their own game
// draws them, and only drawn (what they hit comes from their game: enemies.ts).
import assert from "node:assert/strict";
import { join } from "node:path";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, screenshot, OUT, G, Key, Region, type Game } from "../lib.ts";
import { bankObjects, EXT_BASE, EXT_PALETTE, EXT_VRAM } from "../ext.ts";
import { defaults } from "../../web/src/settings.ts";

const EXT_A3_GAME = 0x200;

/** OAM entry `i` in hardware OAM, as "attr0,attr1,attr2". */
function entry(g: Game, i: number): string {
  const o = g.region(Region.OAM);
  return [0, 2, 4].map((k) => o[i * 8 + k] | (o[i * 8 + k + 1] << 8)).join(",");
}
const oam = (g: Game) => Array.from({ length: 128 }, (_, i) => entry(g, i));

/** The objects B's module drew for A's shots, in the extension bank (D49): after the partner's
 * Samus, from the game's own tiles. */
function partnerShots(b: { game: Game; mailbox: { partnerShotOam: number; partnerOamCount: number } }): string[] {
  const objs = bankObjects(b.game).slice(b.mailbox.partnerOamCount, b.mailbox.partnerOamCount + b.mailbox.partnerShotOam);
  for (const o of objs) assert.equal(o[3], EXT_A3_GAME, "drawn from the game's own tiles");
  return objs.map((o) => o.slice(0, 3).join(","));
}

/** Frames from A's presence to B's screen over localPair: sent after A's frame, drawn in B's next vblank. */
const LAG = 2;

const projectiles = (g: Game) => {
  let n = 0;
  for (let i = 0; i < 16; i++) if (g.read8(G.gProjectileData + i * G.PROJECTILE_SIZE) & 1) n++;
  return n;
};

export const tests: Test[] = [
  {
    name: "the partner's shots are drawn in your game as their game draws them",
    async run() {
      needRom();
      // Both start on the same spot and B stays, so the cameras agree and a shot's OAM is the same.
      const { a, b, step, done } = await linkedPair();
      const history: string[][] = [];
      const flips = new Set<boolean>();
      let seen = 0;
      // Fire facing one way, turn round, fire the other way: both of ProjectileDraw's x paths.
      for (let i = 0; i < 70; i++) {
        const turn = i >= 30 && i < 34 ? Key.Right : 0;
        const fire = i % 12 < 2 && !turn ? Key.B : 0;
        step(turn | fire, 0);
        history.push(oam(a.game));
        const shots = partnerShots(b);
        if (!shots.length || i < LAG) continue;
        seen++;
        for (const e of shots) flips.add(!!(Number(e.split(",")[1]) & 0x1000));
        const then = history[i - LAG];
        assert.ok(shots.every((e) => then.includes(e)), `frame ${i}: B drew ${shots.join(" ")}, not in A's own OAM ${LAG} frames before`);
      }
      assert.ok(seen >= 20, `B drew A's shots on ${seen} frames`);
      assert.equal(flips.size, 2, "shots both ways, flipped and not");
      // The beam's tiles are where A's are: the same picture.
      const at = 0x11000;
      assert.deepEqual(b.game.region(Region.VRAM).subarray(at, at + 0x1000), a.game.region(Region.VRAM).subarray(at, at + 0x1000), "beam tiles");
      // Drawn only: B's game has no projectiles of its own, so nothing is hit twice.
      assert.equal(projectiles(b.game), 0, "no projectiles in B's game");
      screenshot(b.game, join(OUT, "test-partner-shots.png"));
      done();
    },
  },
  {
    name: "the partner's shots in their own beam: plasma in their game, so plasma in yours, from the bank, yours untouched",
    async run() {
      needRom();
      const { a, b, step, run, done } = await linkedPair({ ...defaults(), shareAbilities: 0 });
      const A = a.game, B = b.game;
      A.write8(G.gEquipment + G.EQ_BEAMS, A.read8(G.gEquipment + G.EQ_BEAMS) | G.BBF_PLASMA_BEAM);
      A.write8(G.gEquipment + G.EQ_BEAMS_ON, A.read8(G.gEquipment + G.EQ_BEAMS_ON) | G.BBF_PLASMA_BEAM);
      // A room load is where the game loads beam graphics: both into this room by the same door.
      const area = A.read8(G.gCurrentArea), room = A.read8(G.gCurrentRoom);
      warp(A, area, room, 0xff, () => step());
      warp(B, area, room, 0xff, () => step());
      run(20);
      const plasma = A.readBytes(G.sPlasmaBeamGfx_Top, 512);
      assert.deepEqual(A.readBytes(0x06011000, 512), plasma, "A's game has plasma loaded");
      assert.notDeepEqual(B.readBytes(0x06011000, 512), plasma, "B's hasn't");
      const B_VRAM = B.region(Region.VRAM).slice(), B_PAL = B.region(Region.PALETTE).slice();
      let seen = 0;
      for (let i = 0; i < 40; i++) {
        step(i % 12 < 2 ? Key.B : 0, 0);
        const objs = bankObjects(B).slice(b.mailbox.partnerOamCount, b.mailbox.partnerOamCount + b.mailbox.partnerShotOam);
        for (const o of objs) {
          assert.equal(o[3] & EXT_A3_GAME, 0, "from the bank's copy");
          const tile = (o[2] & 0x3ff) | ((o[3] & 3) << 10), palette = (o[2] >> 12) | (((o[3] >> 4) & 3) << 4);
          assert.ok(tile >= 512 && tile < 640, `a tile of the bank's beam rows (${tile})`);
          assert.equal(palette, 18, "the bank's copy of the beam palette");
        }
        if (objs.length && ++seen === 6) screenshot(B, join(OUT, "test-partner-plasma.png"));
      }
      assert.ok(seen >= 10, `B drew A's shots on ${seen} frames`);
      assert.deepEqual(B.readBytes(EXT_BASE + EXT_VRAM + 16 * 32 * 32, 512), plasma, "the bank's beam rows: plasma");
      assert.deepEqual(B.readBytes(EXT_BASE + EXT_PALETTE + 18 * 32, 12), A.readBytes(G.sBeamPal + 4 * 32, 12), "plasma's colours");
      assert.deepEqual(B.region(Region.VRAM).subarray(0x11000, 0x12000), B_VRAM.subarray(0x11000, 0x12000), "B's own beam tiles untouched");
      assert.deepEqual(B.region(Region.PALETTE).subarray(0x240, 0x24c), B_PAL.subarray(0x240, 0x24c), "and its beam colours");
      done();
    },
  },
  {
    name: "the partner's shots aren't drawn from another room",
    async run() {
      needRom();
      const { a, b, step, run, done } = await linkedPair();
      warp(b.game, 0, 4, 0xff, () => step());
      run(30);
      for (let i = 0; i < 20; i++) {
        step(i % 8 < 2 ? Key.B : 0, 0);
        assert.equal(b.mailbox.partnerShotOam, 0, `frame ${i}`);
      }
      assert.ok(a.mailbox.shotCount > 0, "A fired");
      done();
    },
  },
];
