// The ROM a game runs (D66, #28): the player's, randomized if they chose a seed, with the co-op
// patch on. A seed and its settings are kept in IndexedDB ("rando") and the randomized ROM made
// again from the player's own ROM each time (about a tenth of a second), so nothing of the game
// is stored twice, and a partner with the same seed and settings makes the same ROM.
import { applyPatch, type CoopPatch } from "../patch.ts";
import { kvDelete, kvGet, kvSet, sha1 } from "../rom.ts";
import { DEFAULT_SETTINGS, generate, sanitizeRandoSettings, type Seed, type Settings } from "../rando/fill.ts";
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

export interface SeedChoice {
  seed: string;
  settings: Settings;
}

/** Makes GameRoms from the player's ROM: `retail` says whether it's the original (the randomizer needs it). */
export type RomMaker = (seed: string | null, settings?: Settings) => Promise<GameRom>;

export function romMaker(rom: Uint8Array, retail: boolean, patch: CoopPatch, plainNote: string): RomMaker {
  return async (seedName, settings = DEFAULT_SETTINGS) => {
    if (seedName && !retail) throw new Error("The randomizer starts from the original Zero Mission (USA) ROM. Change ROM to use it.");
    const seed = seedName ? generate(seedName, settings) : null;
    const coop = applyPatch(seed ? randomizeRom(rom, seed) : rom, patch);
    return {
      coop,
      hash: await sha1(coop),
      seed,
      slots: slotsFor(seedName, seed?.settings),
      note: seed ? `Randomizer: ${seed.seed}` : plainNote,
    };
  };
}

/** The active seed and its settings, if any (migrates older string-only entries cleanly). */
export async function loadSeedChoice(): Promise<SeedChoice | null> {
  const raw = await kvGet<unknown>("rando");
  if (typeof raw === "string" && raw) return { seed: raw, settings: { ...DEFAULT_SETTINGS } };
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const r = raw as { seed?: unknown; settings?: unknown };
    if (typeof r.seed === "string" && r.seed) {
      return { seed: r.seed, settings: sanitizeRandoSettings(r.settings) ?? { ...DEFAULT_SETTINGS } };
    }
  }
  return null;
}

export async function saveSeedChoice(choice: SeedChoice | null): Promise<void> {
  await (choice ? kvSet("rando", choice) : kvDelete("rando"));
}

/** The player's preferred randomizer settings (remembered even when the randomizer is off). */
export async function loadRandoSettings(): Promise<Settings> {
  const raw = await kvGet<unknown>("randoSettings");
  return sanitizeRandoSettings(raw) ?? { ...DEFAULT_SETTINGS };
}

export async function saveRandoSettings(settings: Settings): Promise<void> {
  await kvSet("randoSettings", settings);
}
