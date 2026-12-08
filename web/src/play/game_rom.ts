// The ROM a game runs (D66, #28, #42): derives a world-specific randomized ROM quietly from the
// player's untouched original ROM, caches it under `world:<id>:rom` (deleted when that world is
// deleted), and leaves the original ROM intact forever.
import { applyPatch, type CoopPatch } from "../patch.ts";
import { kvDelete, kvGet, kvSet, sha1 } from "../rom.ts";
import { DEFAULT_SETTINGS, RANDO_VERSION, generate, sanitizeRandoSettings, settingsTag, type Seed, type Settings } from "../rando/fill.ts";
import { randomizeRom } from "../rando/rom.ts";
import { slotsFor, type SaveSlot } from "./saves.ts";
import { worldRomKey } from "./worlds.ts";

export interface GameRom {
  /** The co-op ROM to run. */
  coop: Uint8Array;
  /** Its SHA-1: partners must have the same (HELO). */
  hash: string;
  /** The randomizer's seed, or null for the game as it is. */
  seed: Seed | null;
  /** Where this game's saves go. */
  slots: SaveSlot[];
  /** Short description of the loaded ROM (shown inside Settings -> Change ROM). */
  note: string;
}

export interface SeedChoice {
  seed: string;
  settings: Settings;
}

interface CachedWorldRom {
  version: number;
  seed: string;
  settingsTag: string;
  patchSource: string;
  hash: string;
  coop: Uint8Array;
}

/** Makes GameRoms from the player's untouched original ROM, optionally caching per-world randomized ROMs. */
export type RomMaker = (seed: string | null, settings?: Settings, worldLocalId?: string) => Promise<GameRom>;

export function romMaker(rom: Uint8Array, retail: boolean, patch: CoopPatch, plainNote: string): RomMaker {
  return async (seedName, settings = DEFAULT_SETTINGS, worldLocalId?: string) => {
    if (seedName && !retail) {
      throw new Error("Randomizer worlds require the original Metroid Zero Mission (USA) ROM. You can switch ROMs under Settings -> Change ROM.");
    }
    if (!seedName) {
      const coop = applyPatch(rom, patch);
      return { coop, hash: await sha1(coop), seed: null, slots: slotsFor(null), note: plainNote };
    }
    const seed = generate(seedName, settings);
    const tag = settingsTag(seed.settings);
    if (worldLocalId) {
      const cached = await kvGet<CachedWorldRom>(worldRomKey(worldLocalId));
      const patchKey = patch.source ?? "";
      if (cached && cached.version === RANDO_VERSION && cached.seed === seed.seed &&
        cached.settingsTag === tag && cached.patchSource === patchKey && cached.coop?.length) {
        return {
          coop: new Uint8Array(cached.coop),
          hash: cached.hash,
          seed,
          slots: slotsFor(seedName, seed.settings),
          note: `Randomizer: ${seed.seed}`,
        };
      }
    }
    // Derive a brand-new randomized ROM in memory; never modifies or deletes the original `rom`.
    const coop = applyPatch(randomizeRom(rom, seed), patch);
    const hash = await sha1(coop);
    if (worldLocalId) {
      // Quietly cache per world (deleted automatically when the world is deleted); ignore quota errors.
      void kvSet(worldRomKey(worldLocalId), {
        version: RANDO_VERSION,
        seed: seed.seed,
        settingsTag: tag,
        patchSource: patch.source ?? "",
        hash,
        coop,
      } satisfies CachedWorldRom);
    }
    return { coop, hash, seed, slots: slotsFor(seedName, seed.settings), note: `Randomizer: ${seed.seed}` };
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

/** The player's preferred randomizer settings (remembered even when creating a new world). */
export async function loadRandoSettings(): Promise<Settings> {
  const raw = await kvGet<unknown>("randoSettings");
  return sanitizeRandoSettings(raw) ?? { ...DEFAULT_SETTINGS };
}

export async function saveRandoSettings(settings: Settings): Promise<void> {
  await kvSet("randoSettings", settings);
}
