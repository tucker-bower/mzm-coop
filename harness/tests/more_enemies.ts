// The enemies shared since D57: Tourian's Metroids, cannons and Rinkas, Chozodia's waiting
// pirates (the second kind is the same AI as the tested two), an Imago larva, and the eye doors (Gadoras). For each kind, in a room
// it lives in: the guest's game shows the authority's, where the authority's is, and one
// the authority kills is gone from the guest's too.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, G, sprites, type Game } from "../lib.ts";
import { kill } from "../fight.ts";

interface Kind { name: string; id: number; area: number; room: number; respawns?: boolean }

const KINDS: Kind[] = [
  { name: "a Metroid", id: G.PSPRITE_METROID, area: 3, room: 34 },
  { name: "a waiting Space Pirate", id: G.PSPRITE_SPACE_PIRATE_WAITING1, area: 4, room: 45 },
  { name: "a waiting Space Pirate (3)", id: G.PSPRITE_SPACE_PIRATE_WAITING3, area: 6, room: 79 },
  { name: "an Imago larva (side)", id: G.PSPRITE_IMAGO_LARVA_RIGHT_SIDE, area: 2, room: 46 },
  { name: "Kraid's eye door", id: G.PSPRITE_GADORA_KRAID, area: 1, room: 29 },
  { name: "Ridley's eye door", id: G.PSPRITE_GADORA_RIDLEY, area: 3, room: 11 },
  { name: "a Tourian cannon", id: G.PSPRITE_CANNON, area: 3, room: 37, respawns: true },
  { name: "a Rinka spawner", id: G.PSPRITE_RINKA_MOTHER_BRAIN, area: 3, room: 37, respawns: true },
];

const of = (g: Game, k: Kind) => sprites(g).filter((s) => s.id === k.id && !s.secondary);

function kindTest(k: Kind): Test {
  return {
    name: `${k.name} (${k.area}:${k.room}) is the authority's in both games`,
    async run() {
      needRom();
      const p = await linkedPair();
      p.run(5);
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
      if (!k.respawns) {
        kill(auth.game, it.slot);
        p.run(90);
        const after = sprites(guest.game).find((s) => s.slot === it.slot && s.id === k.id && !s.secondary);
        assert.ok(!after || after.health === 0, "killed in the authority's game: gone from the guest's");
      }
      p.done();
    },
  };
}

export const tests: Test[] = KINDS.map(kindTest);
