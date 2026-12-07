// A seed into a ROM (D66, #28): from the player's retail ROM, a randomized one, before the co-op
// patch goes on as it does on any ROM. Pure: bytes in, bytes out, nothing of the game kept.
//   Tanks: each tank's block in its room's data is rewritten to the new kind (its clipdata,
//     and its picture unless it's hidden), at the offsets MZMR found (locations.json), as
//     MZMR does. The game then collects, counts and shows it as that kind.
//   The per-area tank counts (the pause screen's) follow.
//   Abilities & starting items: a table in the ROM's free tail (COOP_RANDO_TABLE) that the
//     module reads when an ability is given or a new file starts (module/rando.c).
//   The Chozo statues' hints point to where each hinted ability is now.
import * as G from "../generated/game.ts";
import { ITEMS, PLACES, isTank, settingsTag, startingItems, type Item, type Seed } from "./fill.ts";
import { ROM_BASE } from "../patch.ts";

/** The game's tank kinds, in its clipdata order (CLIPDATA_ENERGY_TANK, then missile, super, power bomb). */
const TANK_ORDER: Item[] = ["Energy", "Missile", "Super", "Power"];
/** Each kind's background tile (MZMR ItemType.BG1). */
const TANK_BG1: Partial<Record<Item, number>> = { Missile: 0x48, Energy: 0x49, Power: 0x4a, Super: 0x4b };
/** The Imago larva's tank has a second block, its right half (MZMR FinalChanges). */
const LARVA_PLACE = 50, LARVA_RIGHT_CLIP = 0x67a199;
/** sNumberOfTanksPerArea: per area, energy, missile, super, power bomb (generated from ELF, D24). */
const TANKS_PER_AREA = G.sNumberOfTanksPerArea - ROM_BASE;
/** sChozoStatueTargets: 12 bytes each; the target's area, x and y at 6, 7 and 8 (generated from ELF, D24). */
const HINT_TARGETS = G.sChozoStatueTargets - ROM_BASE;
/** The hints, in that table's order (TARGET_*), for the abilities they point to. */
const HINTED: Item[] = ["Long", "Bomb", "Ice", "Speed", "Hi", "Varia", "Wave", "Screw"];

export class RomError extends Error {}

/** Starting equipment bitmasks written into CoopRandoTable (#28). */
function startingMasks(seed: Seed): { beams: number; suit: number } {
  let beams = 0, suit = 0;
  for (const item of startingItems(seed.settings.start)) {
    if (item === "Bomb") beams |= G.BBF_BOMBS;
    else if (item === "Morph") suit |= G.SMF_MORPH_BALL;
    else if (item === "Grip") suit |= G.SMF_POWER_GRIP;
  }
  return { beams, suit };
}

/** A copy of `retail`, randomized as `seed` says. */
export function randomizeRom(retail: Uint8Array, seed: Seed): Uint8Array {
  if (retail.length !== 0x800000) throw new RomError("not an 8 MB Zero Mission ROM");
  const rom = retail.slice();
  const counts = Array.from({ length: 7 }, () => [0, 0, 0, 0]);
  for (const p of PLACES) {
    const now = seed.items[p.n];
    if (isTank(p.item)) {
      // Its block's kind, from the byte there: the original kind's clipdata, plus 0x10 hidden or 0x20 underwater.
      const was = rom[p.clip], base = was - TANK_ORDER.indexOf(p.item);
      if (![0x5c, 0x6c, 0x7c].includes(base)) throw new RomError(`location ${p.n}: its tank isn't where it should be (a modified ROM?)`);
      if (!isTank(now)) throw new RomError(`location ${p.n}: only tanks go in tanks' places yet`);
      rom[p.clip] = base + TANK_ORDER.indexOf(now);
      if (p.bg1) rom[p.bg1] = TANK_BG1[now]!;
      if (p.n === LARVA_PLACE) rom[LARVA_RIGHT_CLIP] = 0x6c + TANK_ORDER.indexOf(now);
      counts[p.area][TANK_ORDER.indexOf(now)]++;
    }
  }
  for (let a = 0; a < 7; a++) for (let k = 0; k < 4; k++) rom[TANKS_PER_AREA + a * 4 + k] = counts[a][k];

  // The abilities' table + starting items, for the module.
  const t = G.COOP_RANDO_TABLE - ROM_BASE;
  const headerSize = G.COOP_RANDO_ENTRIES;
  if (rom.subarray(t, t + headerSize + 4 * G.COOP_RANDO_MAX + 96).some((b) => b !== 0xff)) throw new RomError("the ROM's free space isn't free");
  const entries = PLACES.filter((p) => !isTank(p.item));
  if (entries.length > G.COOP_RANDO_MAX) throw new RomError("too many abilities for the table");
  const v = new DataView(rom.buffer, rom.byteOffset);
  rom.fill(0, t, t + headerSize);
  v.setUint32(t, G.COOP_RANDO_MAGIC0, true);
  v.setUint32(t + 4, G.COOP_RANDO_MAGIC1, true);
  v.setUint16(t + 8, G.COOP_RANDO_VERSION, true);
  v.setUint16(t + 10, entries.length, true);
  const { beams, suit } = startingMasks(seed);
  rom[t + G.COOP_RANDO_START_BEAMS] = beams;
  rom[t + G.COOP_RANDO_START_SUIT] = suit;
  entries.forEach((p, i) => {
    const o = t + headerSize + i * 4;
    rom[o] = p.area;
    rom[o + 1] = p.room;
    rom[o + 2] = ITEMS.indexOf(p.item);
    rom[o + 3] = ITEMS.indexOf(seed.items[p.n]);
  });
  // The seed's name and settings after the table, for anyone reading the ROM.
  const nameOff = t + headerSize + G.COOP_RANDO_MAX * 4;
  const name = new TextEncoder().encode(`mzm-coop rando ${seed.version} ${settingsTag(seed.settings)} ${seed.seed}`).subarray(0, 95);
  rom.fill(0, nameOff, nameOff + 96);
  rom.set(name, nameOff);

  // Hints: each to where its ability is now.
  HINTED.forEach((item, i) => {
    const p = PLACES.find((q) => seed.items[q.n] === item);
    if (!p) return;
    const o = HINT_TARGETS + i * 12;
    rom[o + 6] = p.area;
    rom[o + 7] = p.mapX;
    rom[o + 8] = p.mapY;
  });
  return rom;
}
