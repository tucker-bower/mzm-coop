// The randomizer (D66): seeds that can be finished, made the same everywhere; the ROM
// written as the seed says; and in the game, a tank that's become another kind, and an
// ability swapped by the module, with its banner and the status screen turning it on.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, haveRom, retailRom, coopPatch, core, ready, loadCheckpoint, warp, playing, G, Key, equip, linkedPair, type Game } from "../lib.ts";
import { generate, playthrough, spoiler, PLACES, PLACE_NAMES, isTank, ITEMS, type Item, type Seed, DEFAULT_SETTINGS, RANDO_VERSION } from "../../web/src/rando/fill.ts";
import { randomizeRom, RomError } from "../../web/src/rando/rom.ts";
import { LOGIC } from "../../web/src/rando/logic.ts";
import { applyPatch, ROM_BASE } from "../../web/src/patch.ts";

const vanilla = (): Item[] => PLACES.map((p) => p.item);
const handmade = (changes: Record<number, Item>): Seed => {
  const items = vanilla();
  for (const [n, item] of Object.entries(changes)) items[Number(n)] = item;
  return { seed: "handmade", version: RANDO_VERSION, settings: DEFAULT_SETTINGS, items, spheres: [] };
};
const count = (items: Item[]) => {
  const m = new Map<Item, number>();
  for (const i of items) m.set(i, (m.get(i) ?? 0) + 1);
  return m;
};

const randoRom = (seed: Seed) => applyPatch(randomizeRom(retailRom(), seed), coopPatch());

/** Puts Samus on the Morph Ball's sprite. */
function onMorphBall(g: Game): void {
  for (let i = 0; i < G.SPRITE_SLOTS; i++) {
    const s = G.gSpriteData + i * G.SPRITE_SIZE;
    if (g.read16(s + G.SP_STATUS) & 1 && g.read8(s + G.SP_ID) === G.PSPRITE_MORPH_BALL) {
      g.write16(G.gSamusData + G.SD_X, g.read16(s + G.SP_X));
      g.write16(G.gSamusData + G.SD_Y, g.read16(s + G.SP_Y));
    }
  }
}

/** A co-op game on the seed's ROM, at the `ready` checkpoint. */
async function randoGame(seed: Seed): Promise<Game> {
  const g = (await core()).newGame(randoRom(seed));
  loadCheckpoint(g, await ready());
  return g;
}

/** Plays on, dismissing banners and the status screen, until in play with `done` true. */
function playUntil(g: Game, done: () => boolean, frames = 1500): void {
  for (let i = 0; i < frames && !(i > 200 && playing(g) && done()); i++) {
    const banner = i > 200 && i % 30 < 3;
    g.runFrame(banner || (g.read16(G.gMainGameMode) === G.GM_MAP_SCREEN && i % 20 < 2) ? Key.A : 0);
  }
}

export const tests: Test[] = [
  {
    name: "rando: the game's own placement can be finished under the logic (the logic is right for this ROM)",
    run() {
      assert.equal(PLACES.length, 100);
      assert.equal(PLACE_NAMES.filter(Boolean).length, 100, "every place has its logic name");
      const p = playthrough(vanilla());
      assert.ok(p.beatable, "vanilla is beatable");
      // A missing connection fails it: the Zero Suit section is the game's way into Chozodia.
      const noCrash = { ...LOGIC, connections: LOGIC.connections.filter((c) => c.name !== "Tourian Escape -> Chozodia") };
      assert.ok(!playthrough(vanilla(), noCrash).beatable, "without the crash, vanilla needs Power Bombs first");
    },
  },
  {
    name: "rando: a seed is the same everywhere, can be finished, and moves items within their pools",
    run() {
      const a = generate("Zebes-Chozo-Kraid-Ridley"), b = generate("Zebes-Chozo-Kraid-Ridley"), c = generate("another");
      assert.deepEqual(a.items, b.items, "same seed, same items");
      assert.notDeepEqual(a.items, c.items, "another seed, others");
      for (const s of [a, c, generate("x"), generate("y"), generate("z")]) {
        assert.ok(playthrough(s.items).beatable, `seed ${s.seed} can be finished`);
        assert.deepEqual(count(s.items), count(vanilla()), "the same items as the game");
        for (const p of PLACES) assert.equal(isTank(s.items[p.n]), isTank(p.item), `place ${p.n} keeps its pool`);
      }
      assert.ok(PLACES.some((p) => !isTank(p.item) && a.items[p.n] !== p.item), "abilities moved");
      assert.ok(PLACES.some((p) => isTank(p.item) && a.items[p.n] !== p.item), "tanks moved");
      const log = spoiler(a);
      for (const p of PLACES) assert.ok(log.includes(PLACE_NAMES[p.n]), `spoiler names ${PLACE_NAMES[p.n]}`);
    },
  },
  {
    name: "rando: the ROM as the seed says: tank blocks, per-area counts, the abilities' table, the hints",
    run() {
      if (!haveRom) needRom();
      const retail = retailRom();
      const s = generate("bytes");
      const rom = randomizeRom(retail, s);
      const order = ["Energy", "Missile", "Super", "Power"];
      let changed = 0;
      for (const p of PLACES.filter((q) => isTank(q.item))) {
        const base = retail[p.clip] - order.indexOf(p.item);
        assert.equal(rom[p.clip], base + order.indexOf(s.items[p.n]), `place ${p.n}'s block`);
        if (rom[p.clip] !== retail[p.clip]) changed++;
      }
      assert.ok(changed > 30, `${changed} tanks changed kind`);
      const perArea = Array.from(rom.subarray(G.sNumberOfTanksPerArea - ROM_BASE, G.sNumberOfTanksPerArea - ROM_BASE + 28));
      assert.equal(perArea.reduce((x, y) => x + y, 0), 86, "per-area counts sum to the tanks");
      const t = G.COOP_RANDO_TABLE - ROM_BASE, v = new DataView(rom.buffer);
      assert.equal(v.getUint32(t, true), G.COOP_RANDO_MAGIC0);
      assert.equal(v.getUint16(t + 10, true), 14, "14 abilities in the table");
      const morph = PLACES.find((p) => p.item === "Morph")!;
      const row = Array.from({ length: 14 }, (_, i) => Array.from(rom.subarray(t + 12 + i * 4, t + 16 + i * 4)))
        .find((r) => r[0] === morph.area && r[1] === morph.room)!;
      assert.deepEqual(row.slice(2), [ITEMS.indexOf("Morph"), ITEMS.indexOf(s.items[morph.n])]);
      const long = PLACES.find((p) => s.items[p.n] === "Long")!;
      const hints = G.sChozoStatueTargets - ROM_BASE;
      assert.deepEqual(Array.from(rom.subarray(hints + 6, hints + 9)), [long.area, long.mapX, long.mapY], "the Long Beam hint");
      // Only the retail ROM: a tank not where it should be is refused.
      const odd = retail.slice();
      odd[PLACES[1].clip] = 0;
      assert.throws(() => randomizeRom(odd, s), RomError);
    },
  },
  {
    name: "rando: in the game, a missile tank made a Super Missile tank is collected as one",
    async run() {
      needRom();
      // Brinstar room 1's tanks become Super Missile tanks.
      const changes: Record<number, Item> = {};
      for (const p of PLACES) if (p.area === 0 && p.room === 1 && isTank(p.item)) changes[p.n] = "Super";
      assert.ok(Object.keys(changes).length > 0);
      const g = await randoGame(handmade(changes));
      warp(g, 0, 1);
      // The tank at block (13, 7) (progress.ts's): its clipdata is the Super Missile tank's now.
      g.write16(G.gSamusData + G.SD_X, 13 * 64 + 32);
      g.write16(G.gSamusData + G.SD_Y, 8 * 64 - 1);
      playUntil(g, () => g.read16(G.gEquipment + G.EQ_MAX_SUPERS) > 0);
      assert.ok(g.read16(G.gEquipment + G.EQ_MAX_SUPERS) > 0, "Super Missiles");
      assert.equal(equip(g).maxMissiles, 0, "not missiles");
      g.destroy();
    },
  },
  {
    name: "rando: in the game, the Morph Ball's place gives the Long Beam: swapped by the module, its banner too, and switched on",
    async run() {
      needRom();
      const morph = PLACES.find((p) => p.item === "Morph")!, long = PLACES.find((p) => p.item === "Long")!;
      const g = await randoGame(handmade({ [morph.n]: "Long", [long.n]: "Morph" }));
      const banners = new Set<number>();
      onMorphBall(g);
      const watch = () => {
        for (let i = 0; i < G.SPRITE_SLOTS; i++) {
          const s = G.gSpriteData + i * G.SPRITE_SIZE;
          if (g.read16(s + G.SP_STATUS) & 1 && g.read8(s + G.SP_ID) === G.PSPRITE_MESSAGE_BANNER) banners.add(g.read8(s + G.SP_ROOM_SLOT));
        }
        return (g.read8(G.gEquipment + G.EQ_BEAMS_ON) & G.BBF_LONG_BEAM) !== 0;
      };
      playUntil(g, watch);
      const e = equip(g);
      assert.ok(e.beams & G.BBF_LONG_BEAM, "the Long Beam");
      assert.ok(g.read8(G.gEquipment + G.EQ_BEAMS_ON) & G.BBF_LONG_BEAM, "switched on (the status screen, from the banner)");
      assert.equal(e.suit & G.SMF_MORPH_BALL, 0, "not the Morph Ball");
      assert.deepEqual([...banners], [G.MESSAGE_LONG_BEAM], "the banner said Long Beam");
      assert.equal(g.read16(G.COOP_STATE + G.COOP_STATE_RANDO_SWAPS), 1, "one swap");
      g.destroy();
    },
  },
  {
    name: "rando: shared progression on a seed (M2): the partner gets what was there, the Long Beam, not the Morph Ball",
    async run() {
      needRom();
      const morph = PLACES.find((p) => p.item === "Morph")!, long = PLACES.find((p) => p.item === "Long")!;
      const { a, b, step, done } = await linkedPair(undefined, undefined, 0, randoRom(handmade({ [morph.n]: "Long", [long.n]: "Morph" })));
      onMorphBall(a.game);
      for (let i = 0; i < 1500 && !(equip(b.game).beams & G.BBF_LONG_BEAM); i++) {
        const press = i > 200 && i % 30 < 3 ? Key.A : 0;
        step(press, 0);
      }
      assert.ok(equip(a.game).beams & G.BBF_LONG_BEAM, "the finder has the Long Beam");
      assert.ok(equip(b.game).beams & G.BBF_LONG_BEAM, "and the partner");
      assert.equal(equip(b.game).suit & G.SMF_MORPH_BALL, 0, "the partner hasn't the Morph Ball");
      assert.equal(b.game.read16(G.COOP_STATE + G.COOP_STATE_RANDO_SWAPS), 0, "the partner's game swapped nothing: it was given the item");
      done();
    },
  },
  {
    name: "rando: full ability swap cycle (Morph <-> Long) neither softlocks the Chozo statue nor respawns the pedestal (#32)",
    async run() {
      needRom();
      const morph = PLACES.find((p) => p.item === "Morph")!, long = PLACES.find((p) => p.item === "Long")!;
      const g = await randoGame(handmade({ [morph.n]: "Long", [long.n]: "Morph" }));
      // 1. Collect Long Beam from Morph Ball's pedestal.
      onMorphBall(g);
      playUntil(g, () => (g.read8(G.gEquipment + G.EQ_BEAMS_ON) & G.BBF_LONG_BEAM) !== 0);
      assert.ok(equip(g).beams & G.BBF_LONG_BEAM, "got Long Beam at Morph's room");
      assert.equal(equip(g).suit & G.SMF_MORPH_BALL, 0, "still no Morph Ball");
      // 2. Leave and re-enter Morph Ball's room: the pedestal must NOT respawn!
      warp(g, 0, 1);
      warp(g, morph.area, morph.room);
      for (let i = 0; i < 30; i++) g.runFrame(0);
      const hasSprite = (id: number, secondary = false) => {
        for (let i = 0; i < G.SPRITE_SLOTS; i++) {
          const s = G.gSpriteData + i * G.SPRITE_SIZE;
          if ((g.read16(s + G.SP_STATUS) & 1) && g.read8(s + G.SP_ID) === id &&
              Boolean(g.read8(s + G.SP_PROPERTIES) & G.SP_PROPS_SECONDARY) === secondary) return s;
        }
        return 0;
      };
      assert.equal(hasSprite(G.PSPRITE_MORPH_BALL), 0, "Morph Ball pedestal did not respawn");
      // 3. Enter Long Beam's Chozo Statue room while ALREADY owning Long Beam: the Chozo Ball MUST spawn!
      warp(g, long.area, long.room);
      for (let i = 0; i < 30; i++) g.runFrame(0);
      const ball = hasSprite(G.SSPRITE_CHOZO_BALL, true);
      assert.ok(ball !== 0, "Chozo Ball spawned at Long Beam statue despite already owning Long Beam");
      // 4. Crack the Chozo Ball shell, let it reveal, then walk Samus into it.
      const bx = g.read16(ball + G.SP_X), by = g.read16(ball + G.SP_Y);
      g.write8(ball + G.SP_POSE, G.SPRITE_POSE_DESTROYED);
      for (let i = 0; i < 60; i++) g.runFrame(0);
      g.write16(G.gSamusData + G.SD_X, bx);
      g.write16(G.gSamusData + G.SD_Y, by + 32);
      playUntil(g, () => (equip(g).suit & G.SMF_MORPH_BALL) !== 0);
      assert.ok(equip(g).suit & G.SMF_MORPH_BALL, "got Morph Ball from Long Beam's Chozo Statue");
      assert.ok(equip(g).beams & G.BBF_LONG_BEAM, "kept Long Beam");
      assert.equal(g.read16(G.COOP_STATE + G.COOP_STATE_RANDO_SWAPS), 2, "two swaps total");
      // 5. Re-enter Long Beam's room: the Chozo Ball must NOT respawn now that Morph Ball is owned.
      warp(g, 0, 1);
      warp(g, long.area, long.room);
      for (let i = 0; i < 30; i++) g.runFrame(0);
      assert.equal(hasSprite(G.SSPRITE_CHOZO_BALL, true), 0, "Chozo Ball did not respawn after collection");
      g.destroy();
    },
  },
];
