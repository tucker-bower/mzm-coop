// Enemies that wait to be on screen (#74): the authority's game runs them, so with only the guest
// near one, the guest's screen has to count. Each kind in a room it lives in, the guest held
// beside it and the authority left at the door with it off screen, and the other way round.
// (Metroids: metroid_hold.ts.)
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, G, sprites, playing, type Game } from "../lib.ts";
import { setEvent } from "../fight.ts";

interface Kind { name: string; id: number; area: number; room: number; x: number; dx: number; dy: number; events?: number[]; acts: (g: Game, slot: number) => boolean }
const pose = (g: Game, slot: number) => g.read8(G.gSpriteData + slot * G.SPRITE_SIZE + G.SP_POSE);
/** A bullet that wasn't there the frame before, at the cannon (another's may fly past). */
function fires() {
  let before = new Set<number>();
  return (g: Game, slot: number) => {
    const all = sprites(g), it = all.find((s) => s.slot === slot)!, bullets = all.filter((s) => s.secondary);
    const shot = bullets.some((s) => !before.has(s.slot) && Math.abs(s.x - it.x) < 1 && Math.abs(s.y - it.y) < 1);
    before = new Set(bullets.map((s) => s.slot));
    return shot;
  };
}
const KINDS: Kind[] = [
  { name: "a Skree dives", id: G.PSPRITE_SKREE_GREEN, area: 0, room: 4, x: 10, dx: 0.5, dy: 5, acts: (g, n) => pose(g, n) >= 0x22 },
  { name: "the Long Beam's Dessgeega breaks out", id: G.PSPRITE_DESSGEEGA_AFTER_LONG_BEAM, area: 0, room: 9, x: 70, dx: 2, dy: 3, events: [G.EVENT_VIEWED_STATUE_ROOM], acts: (g, n) => pose(g, n) !== 0x11 },
  { name: "a Polyp spits", id: G.PSPRITE_POLYP, area: 2, room: 4, x: 55, dx: 3, dy: -1, acts: (g, n) => pose(g, n) >= 0x23 },
  { name: "a cannon fires", id: G.PSPRITE_CANNON, area: 4, room: 4, x: 45, dx: -5, dy: 3, acts: fires() },
  { name: "a black Space Pirate stirs", id: G.PSPRITE_BLACK_SPACE_PIRATE, area: 6, room: 13, x: 10, dx: 4, dy: 0, events: [G.EVENT_FULLY_POWERED_SUIT_OBTAINED], acts: (g, n) => pose(g, n) !== 1 },
];

const test = (k: Kind, who: "authority" | "guest"): Test => ({
  name: `${k.name} for the ${who} alone, off the other's screen`,
  async run() {
    needRom();
    const p = await linkedPair();
    p.run(5);
    const [a, b] = [p.a.game, p.b.game];
    const me = who === "guest" ? b : a, them = who === "guest" ? a : b;
    for (const g of [a, b]) for (const e of k.events ?? []) setEvent(g, e);
    const here = (g: Game) => playing(g) && g.read8(G.gCurrentArea) === k.area && g.read8(G.gCurrentRoom) === k.room;
    for (const g of [a, b]) if (!here(g)) warp(g, k.area, k.room, 0xff, () => p.step());
    assert.equal(p.a.enemies.role, G.COOP_ROLE_AUTHORITY);
    const find = () => sprites(a).filter((s) => s.id === k.id && !s.secondary).sort((s, t) => Math.abs(s.x - k.x) - Math.abs(t.x - k.x))[0];
    const it = find();
    assert.ok(it && Math.abs(it.x - k.x) < 2, "it's there");
    const seen = (g: Game) => (g.read16(G.gSpriteData + it.slot * G.SPRITE_SIZE + G.SP_STATUS) & G.SP_STATUS_ONSCREEN) !== 0;
    assert.ok(!k.acts(a, it.slot), "waiting");
    let n = -1, theirs = 0, mine = 0;
    for (let i = 0; i < 1200 && n < 0; i++) {
      me.write16(G.gSamusData + G.SD_X, Math.round((it.x + k.dx) * 64));
      me.write16(G.gSamusData + G.SD_Y, Math.round((it.y + k.dy) * 64));
      for (const g of [a, b]) g.write16(G.gEquipment + G.EQ_CUR_ENERGY, 99);
      p.step();
      if (seen(them)) theirs++;
      if (seen(me)) mine++;
      if (k.acts(a, it.slot)) n = i;
    }
    assert.ok(mine > 0, "on this player's screen");
    assert.equal(theirs, 0, "never on the other's");
    assert.ok(n >= 0, `it acts (pose ${pose(a, it.slot)})`);
    p.done();
  },
});

export const tests: Test[] = KINDS.flatMap((k) => [test(k, "authority"), test(k, "guest")]);
