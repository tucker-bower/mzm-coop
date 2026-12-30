// The enemies shared since D57: Tourian's Metroids, cannons and Rinkas, Chozodia's waiting
// pirates (and the black ones, D64), the Imago larvae and tangle vines
// (whose parts follow gSubSpriteData, D58), and the eye doors (Gadoras). For each kind, in a room
// it lives in: the guest's game shows the authority's, where the authority's is, and one
// the authority kills is gone from the guest's too.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, G, sprites, type Game } from "../lib.ts";
import { kill, setEvent } from "../fight.ts";

interface Kind { name: string; id: number; area: number; room: number; respawns?: boolean; subSprites?: boolean; events?: number[] }

const KINDS: Kind[] = [
  { name: "a Metroid", id: G.PSPRITE_METROID, area: 3, room: 34 },
  { name: "a waiting Space Pirate", id: G.PSPRITE_SPACE_PIRATE_WAITING1, area: 4, room: 45 },
  { name: "a waiting Space Pirate (2), after Mecha Ridley", id: G.PSPRITE_SPACE_PIRATE_WAITING2, area: 6, room: 91, events: [G.EVENT_MECHA_RIDLEY_KILLED] },
  { name: "a waiting Space Pirate (3)", id: G.PSPRITE_SPACE_PIRATE_WAITING3, area: 6, room: 79 },
  { name: "an Imago larva", id: G.PSPRITE_IMAGO_LARVA_RIGHT, area: 2, room: 42, subSprites: true },
  { name: "a tangle vine", id: G.PSPRITE_TANGLE_VINE_TALL, area: 2, room: 24, subSprites: true },
  { name: "a tangle vine's Geruta", id: G.PSPRITE_TANGLE_VINE_GERUTA, area: 2, room: 24, subSprites: true },
  { name: "a tangle vine's larva", id: G.PSPRITE_TANGLE_VINE_LARVA_RIGHT, area: 2, room: 33, subSprites: true },
  { name: "an Imago larva (side)", id: G.PSPRITE_IMAGO_LARVA_RIGHT_SIDE, area: 2, room: 46 },
  { name: "Kraid's eye door", id: G.PSPRITE_GADORA_KRAID, area: 1, room: 29 },
  { name: "Ridley's eye door", id: G.PSPRITE_GADORA_RIDLEY, area: 3, room: 11 },
  { name: "a Tourian cannon", id: G.PSPRITE_CANNON, area: 3, room: 37, respawns: true },
  { name: "a Rinka spawner", id: G.PSPRITE_RINKA_MOTHER_BRAIN, area: 3, room: 37, respawns: true },
  // D64: they come to Chozodia's rooms 13 and 22 once Samus has the Fully Powered Suit.
  { name: "a black Space Pirate, after the Ruins Test", id: G.PSPRITE_BLACK_SPACE_PIRATE, area: 6, room: 13, events: [G.EVENT_FULLY_POWERED_SUIT_OBTAINED] },
];

const of = (g: Game, k: Kind) => sprites(g).filter((s) => s.id === k.id && !s.secondary);

function kindTest(k: Kind): Test {
  return {
    name: `${k.name} (${k.area}:${k.room}) is the authority's in both games`,
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
      for (const e of k.events ?? []) for (const g of [p.a.game, p.b.game]) setEvent(g, e);
      warp(p.a.game, k.area, k.room, 0xff, () => p.step());
      p.run(60);
      // B comes too (a boss room may already have brought them).
      if (p.b.game.read8(G.gCurrentRoom) !== k.room || p.b.game.read8(G.gCurrentArea) !== k.area) warp(p.b.game, k.area, k.room, 0xff, () => p.step());
      for (let i = 0; i < 1800 && (p.a.together.held || p.b.together.held); i++) p.step();
      p.run(30);
      const [auth, guest] = p.a.enemies.role === G.COOP_ROLE_AUTHORITY ? [p.a, p.b] : [p.b, p.a];
      assert.equal(auth.enemies.role, G.COOP_ROLE_AUTHORITY, "one runs the room");
      assert.equal(guest.enemies.role, G.COOP_ROLE_GUEST, "the other takes it");
      const mine = of(auth.game, k);
      assert.ok(mine.length > 0, `${k.name} in the authority's game`);
      const it = mine[0];
      const theirs = sprites(guest.game).find((s) => s.slot === it.slot);
      assert.equal(theirs?.id, k.id, "in the same slot of the guest's");
      assert.ok(Math.abs(theirs!.x - it.x) < 1.5 && Math.abs(theirs!.y - it.y) < 1.5, `where the authority's is (${it.x},${it.y} vs ${theirs!.x},${theirs!.y})`);
      assert.ok(guest.mailbox.sharedMask & (1 << it.slot), "taken from the authority's snapshot");
      if (k.subSprites) {
        // A while on, still where the authority's is: its parts follow sub-sprite state (D58).
        p.run(120);
        const now = sprites(auth.game).find((s) => s.slot === it.slot && s.id === k.id), there = sprites(guest.game).find((s) => s.slot === it.slot);
        assert.ok(now && there && Math.abs(there.x - now.x) < 1.5 && Math.abs(there.y - now.y) < 1.5, `still together (${now?.x},${now?.y} vs ${there?.x},${there?.y})`);
      }
      if (!k.respawns) {
        kill(auth.game, it.slot);
        p.run(90);
        const there = sprites(guest.game).find((s) => s.slot === it.slot && s.id === k.id && !s.secondary);
        const here = sprites(auth.game).find((s) => s.slot === it.slot && s.id === k.id && !s.secondary);
        // Gone in both, or (a larva shrugs off a kill this way) as it is in the authority's.
        assert.ok(!there || there.health === 0 || (here && here.pose === there.pose && here.health === there.health),
          `killed in the authority's game: the guest's is as the authority's (${here?.pose}/${here?.health} vs ${there?.pose}/${there?.health})`);
      }
      p.done();
    },
  };
}

/** Seeing Samus, it turns from WAITING2 to a plain Space Pirate: the same one, its health scaled once (#64). */
const joinsTheHunt: Test = {
  name: "a waiting Space Pirate that joins the hunt keeps its health",
  async run() {
    needRom();
    const p = await linkedPair();
    p.run(5);
    const [a, b] = [p.a.game, p.b.game];
    for (const g of [a, b]) setEvent(g, G.EVENT_MECHA_RIDLEY_KILLED);
    for (const g of [a, b]) if (g.read8(G.gCurrentRoom) !== 91 || g.read8(G.gCurrentArea) !== 6) warp(g, 6, 91, 0xff, () => p.step());
    const waiting = () => sprites(a).find((s) => s.id === G.PSPRITE_SPACE_PIRATE_WAITING2 && !s.secondary && s.health > 0);
    for (let i = 0; i < 300 && !waiting(); i++) p.step();
    const it = waiting()!;
    assert.ok(it, "one is waiting");
    p.run(5);
    const before = waiting()!.health;
    // Samus in front of it, on its floor.
    a.write16(G.gSamusData + G.SD_X, Math.round((it.x + 4) * 64));
    a.write16(G.gSamusData + G.SD_Y, Math.round(it.y * 64) - 1);
    const now = (g: Game) => sprites(g).find((s) => s.slot === it.slot);
    for (let i = 0; i < 300 && now(a)?.id !== G.PSPRITE_SPACE_PIRATE; i++) p.step();
    p.run(5);
    for (const g of [a, b]) {
      assert.equal(now(g)?.id, G.PSPRITE_SPACE_PIRATE, "it's after her");
      assert.equal(now(g)?.health, before, "with the health it had");
    }
    p.done();
  },
};

export const tests: Test[] = [...KINDS.map(kindTest), joinsTheHunt];
