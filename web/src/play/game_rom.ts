// The ROM a game runs (D66): the player's, randomized if they chose a seed, with the co-op
// patch on. A seed is kept by name (IndexedDB "rando") and the randomized ROM made again
// from the player's own ROM each time (about a tenth of a second), so nothing of the game
// is stored twice, and a partner with the same seed name makes the same ROM.
import { applyPatch, type CoopPatch } from "../patch.ts";
import { kvDelete, kvGet, kvSet, sha1 } from "../rom.ts";
import { generate, type Seed } from "../rando/fill.ts";
import { randomizeRom } from "../rando/rom.ts";
import { slotsFor, type SaveSlot } from "./saves.ts";

export interface GameRom {
  /** The co-op ROM to run. */
  coop: Uint8Array;
  /** Its SHA-1: partners must have the same (HELO). */
  hash: string;
  /** The randomizer's seed, or null for the game as it is. */
  seed: Seed | null;
  /** Where this game's saves go. */
  slots: SaveSlot[];
  /** For the main menu's corner. */
  note: string;
}

/** Makes GameRoms from the player's ROM: `retail` says whether it's the original (the randomizer needs it). */
export type RomMaker = (seed: string | null) => Promise<GameRom>;

export function romMaker(rom: Uint8Array, retail: boolean, patch: CoopPatch, plainNote: string): RomMaker {
  return async (seedName) => {
    if (seedName && !retail) throw new Error("The randomizer starts from the original Zero Mission (USA) ROM. Change ROM to use it.");
    const seed = seedName ? generate(seedName) : null;
    const coop = applyPatch(seed ? randomizeRom(rom, seed) : rom, patch);
    return { coop, hash: await sha1(coop), seed, slots: slotsFor(seedName), note: seed ? `Randomizer: ${seed.seed}` : plainNote };
  };
}

/** The seed the player chose, if any. */
export const loadSeedChoice = async (): Promise<string | null> => (await kvGet<string>("rando")) || null;
export const saveSeedChoice = async (seed: string | null): Promise<void> => {
  await (seed ? kvSet("rando", seed) : kvDelete("rando"));
};
