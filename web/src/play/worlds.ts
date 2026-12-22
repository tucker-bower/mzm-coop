// World saves (#42, D73): each save bundles its World settings, optional randomizer seed +
// settings, and its 32 KB GBA SRAM blob(s) in IndexedDB. Legacy sram:* keys are migrated
// automatically on first load without deleting the originals.
import * as G from "../generated/game.ts";
import { kvDelete, kvGet, kvKeys, kvSet } from "../rom.ts";
import { applyLevel, defaults, sanitizeRules, type Values } from "../settings.ts";
import { DEFAULT_SETTINGS, sanitizeRandoSettings, type Settings as RandoSettings } from "../rando/fill.ts";
import { AREA_NAMES } from "../link/host.ts";

export interface WorldRando {
  seed: string;
  settings: RandoSettings;
}

export interface WorldSave {
  id: string;
  /** Shared identifier exchanged in HELO so returning joiners auto-match their local save. */
  worldId: string;
  name: string;
  worldSettings: Values;
  rando: WorldRando | null;
  /** Which GBA File A/B/C inside this world's .sav (0 = File A). */
  fileSlot: 0 | 1 | 2;
  createdAt: number;
  updatedAt: number;
}

export interface SaveSlotInfo {
  slot: 0 | 1 | 2;
  exists: boolean;
  area: number;
  maxEnergy: number;
  maxMissiles: number;
  hours: number;
  minutes: number;
}

const INDEX_KEY = "worlds:index";
const MIGRATED_KEY = "worlds:migrated";
const MARK = new TextEncoder().encode("ZERO_MISSION_010");

export const worldSramKey = (id: string, player: 1 | 2 = 1): string =>
  player === 1 ? `world:${id}:sram` : `world:${id}:sram2`;

/** Per-world cached randomized ROM key; deleted automatically with the world (original ROM is never touched). */
export const worldRomKey = (id: string): string => `world:${id}:rom`;

function newId(prefix: string): string {
  const r = Math.floor(Math.random() * 0xffffffff).toString(36).padStart(6, "0");
  return `${prefix}_${Date.now().toString(36)}_${r}`;
}

export function createWorld(opts: {
  name: string;
  worldSettings?: Values;
  rando?: WorldRando | null;
  worldId?: string;
  fileSlot?: 0 | 1 | 2;
}): WorldSave {
  const now = Date.now();
  return {
    id: newId("w"),
    worldId: opts.worldId ?? newId("wid"),
    name: opts.name.trim().slice(0, 28) || "Zero Mission",
    worldSettings: applyLevel({ ...defaults(), ...(opts.worldSettings ?? {}) }),
    rando: opts.rando ? { seed: opts.rando.seed, settings: { ...DEFAULT_SETTINGS, ...opts.rando.settings } } : null,
    fileSlot: opts.fileSlot ?? 0,
    createdAt: now,
    updatedAt: now,
  };
}

/** Reads File A/B/C progress metadata straight from a 32 KB GBA .sav (D24 offsets). */
export function inspectSave(sram: Uint8Array | undefined): SaveSlotInfo[] {
  const out: SaveSlotInfo[] = [];
  for (let slot = 0 as 0 | 1 | 2; slot < 3; slot = (slot + 1) as 0 | 1 | 2) {
    const base = G.SRAM_FILES + slot * G.SRAM_FILE_SIZE;
    if (!sram || base + G.SRAM_FILE_SIZE > sram.length) {
      out.push({ slot, exists: false, area: 0, maxEnergy: 0, maxMissiles: 0, hours: 0, minutes: 0 });
      continue;
    }
    let markOk = true;
    for (let i = 0; i < MARK.length; i++) {
      if (sram[base + i] !== MARK[i]) { markOk = false; break; }
    }
    const v = new DataView(sram.buffer, sram.byteOffset + base, G.SRAM_FILE_SIZE);
    const hasSaved = sram[base + G.SF_HAS_SAVED];
    const area = sram[base + G.SF_AREA];
    const maxEnergy = v.getUint16(G.SF_EQUIPMENT + G.EQ_MAX_ENERGY, true);
    const maxMissiles = v.getUint16(G.SF_EQUIPMENT + G.EQ_MAX_MISSILES, true);
    const hours = sram[base + G.SF_IGT];
    const minutes = sram[base + G.SF_IGT + 1];
    const exists = markOk && hasSaved !== 0 && maxEnergy >= 99 && maxEnergy <= 2000;
    out.push({ slot, exists, area, maxEnergy, maxMissiles, hours, minutes });
  }
  return out;
}

/** One-line progress summary for a single slot inside a .sav. */
export function formatSlotSummary(info: SaveSlotInfo | undefined): string {
  if (!info?.exists) return "New save";
  const area = AREA_NAMES[info.area] ?? "Zebes";
  const time = `${info.hours}:${String(info.minutes).padStart(2, "0")}`;
  return `${area}, ${info.maxEnergy} EN, ${time}`;
}

/** Short value shown on the right side of a Select World row. */
export function worldBadge(w: WorldSave, sram?: Uint8Array): string {
  const slot = inspectSave(sram)[w.fileSlot];
  const prog = formatSlotSummary(slot);
  return w.rando ? `${prog} (Rando)` : prog;
}

export function sanitizeWorld(raw: unknown): WorldSave | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id || typeof r.name !== "string") return null;
  const worldSettings = sanitizeRules(r.worldSettings) ?? defaults();
  let rando: WorldRando | null = null;
  if (r.rando && typeof r.rando === "object" && !Array.isArray(r.rando)) {
    const rr = r.rando as { seed?: unknown; settings?: unknown };
    if (typeof rr.seed === "string" && rr.seed) {
      rando = { seed: rr.seed, settings: sanitizeRandoSettings(rr.settings) ?? { ...DEFAULT_SETTINGS } };
    }
  }
  const slot = r.fileSlot === 1 || r.fileSlot === 2 ? r.fileSlot : 0;
  return {
    id: r.id,
    worldId: typeof r.worldId === "string" && r.worldId ? r.worldId : r.id,
    name: r.name.slice(0, 28) || "Zero Mission",
    worldSettings: applyLevel({ ...defaults(), ...worldSettings }),
    rando,
    fileSlot: slot,
    createdAt: typeof r.createdAt === "number" ? r.createdAt : Date.now(),
    updatedAt: typeof r.updatedAt === "number" ? r.updatedAt : Date.now(),
  };
}

/** Pure legacy save migrator: converts old `sram:*` entries into WorldSave + SRAM copy pairs. */
export function migrateLegacyEntries(
  entries: Map<string, Uint8Array>,
  fallbackRules: Values,
): { worlds: WorldSave[]; srams: [string, Uint8Array][] } {
  const worlds: WorldSave[] = [];
  const srams: [string, Uint8Array][] = [];
  const rules = applyLevel({ ...defaults(), ...fallbackRules });
  const add = (name: string, sram: Uint8Array, rando: WorldRando | null, sram2?: Uint8Array) => {
    const slots = inspectSave(sram);
    const firstSlot = slots.find((s) => s.exists)?.slot ?? 0;
    const w = createWorld({ name, worldSettings: rules, rando, fileSlot: firstSlot });
    worlds.push(w);
    srams.push([worldSramKey(w.id, 1), new Uint8Array(sram)]);
    if (sram2) srams.push([worldSramKey(w.id, 2), new Uint8Array(sram2)]);
  };

  // Standard (non-randomizer) legacy slots.
  const online = entries.get("sram:online") ?? entries.get("sram:host") ?? entries.get("sram:guest");
  if (online) add("Online World", online, null);
  const solo = entries.get("sram:solo");
  if (solo) add("Solo World", solo, null);
  const c1 = entries.get("sram:couch1"), c2 = entries.get("sram:couch2");
  if (c1) add("Couch World", c1, null, c2);

  // Per-seed legacy randomizer slots (`sram:<mode>:rando:<seed>[:<settingsTag>]`).
  const seenSeeds = new Set<string>();
  for (const [k, data] of entries) {
    const m = /^sram:(online|solo|couch1):rando:([^:]+)(?::(.+))?$/.exec(k);
    if (!m) continue;
    const [, mode, seed, tag] = m;
    const dedupe = `${mode}:${seed}:${tag ?? ""}`;
    if (seenSeeds.has(dedupe)) continue;
    seenSeeds.add(dedupe);
    const sram2 = mode === "couch1" ? entries.get(k.replace("sram:couch1:", "sram:couch2:")) : undefined;
    add(`${seed.slice(0, 22)} (${mode})`, data, { seed, settings: { ...DEFAULT_SETTINGS } }, sram2);
  }
  return { worlds, srams };
}

/** Loads all WorldSaves (newest first), migrating legacy saves once if needed. */
export async function loadWorlds(fallbackRules: Values = defaults()): Promise<WorldSave[]> {
  const raw = await kvGet<unknown>(INDEX_KEY);
  let list: WorldSave[] = Array.isArray(raw) ? raw.map(sanitizeWorld).filter((w): w is WorldSave => w !== null) : [];
  const migrated = await kvGet<boolean>(MIGRATED_KEY);
  if (!migrated) {
    const keys = await kvKeys();
    const legacy = new Map<string, Uint8Array>();
    for (const k of keys) {
      if (!k.startsWith("sram:")) continue;
      const v = await kvGet<Uint8Array>(k);
      if (v && v.length) legacy.set(k, new Uint8Array(v));
    }
    if (legacy.size > 0) {
      const { worlds, srams } = migrateLegacyEntries(legacy, fallbackRules);
      for (const [sk, data] of srams) await kvSet(sk, data);
      list = [...worlds, ...list];
      await kvSet(INDEX_KEY, list);
    }
    await kvSet(MIGRATED_KEY, true);
  }
  return list.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Asks the browser, once a visit, not to clear our storage when it runs short of space. */
let askedToKeep = false;
function keepStorage(): void {
  if (askedToKeep || typeof navigator === "undefined" || !navigator.storage?.persist) return;
  askedToKeep = true;
  void navigator.storage.persisted().then((kept) => kept || navigator.storage.persist()).catch(() => false);
}

export async function saveWorld(world: WorldSave): Promise<void> {
  keepStorage();
  world.updatedAt = Date.now();
  const list = await loadWorlds();
  const next = [world, ...list.filter((w) => w.id !== world.id)];
  await kvSet(INDEX_KEY, next);
}

/** Puts a backup's worlds here (D75), each replacing the one with its id, as they were: when
 *  they were last played stays. Saves first, so the list never names a world without its own. */
export async function putWorlds(copies: { world: WorldSave; sram?: Uint8Array; sram2?: Uint8Array }[]): Promise<boolean> {
  keepStorage();
  for (const { world, sram, sram2 } of copies) {
    for (const [player, data] of [[1, sram], [2, sram2]] as const) {
      const key = worldSramKey(world.id, player);
      if (!(data ? await kvSet(key, data) : await kvDelete(key))) return false;
    }
  }
  const ids = new Set(copies.map((c) => c.world.id));
  const list = await loadWorlds();
  return kvSet(INDEX_KEY, [...copies.map((c) => c.world), ...list.filter((w) => !ids.has(w.id))]);
}

export async function deleteWorld(id: string): Promise<void> {
  const list = await loadWorlds();
  await kvSet(INDEX_KEY, list.filter((w) => w.id !== id));
  await kvDelete(worldSramKey(id, 1));
  await kvDelete(worldSramKey(id, 2));
  await kvDelete(worldRomKey(id));
}

export async function readWorldSram(id: string, player: 1 | 2 = 1): Promise<Uint8Array | undefined> {
  const data = await kvGet<Uint8Array>(worldSramKey(id, player));
  return data ? new Uint8Array(data) : undefined;
}

export async function writeWorldSram(id: string, data: Uint8Array, player: 1 | 2 = 1): Promise<boolean> {
  return kvSet(worldSramKey(id, player), data);
}

export async function findWorldByWorldId(worldId: string): Promise<WorldSave | undefined> {
  const list = await loadWorlds();
  return list.find((w) => w.worldId === worldId);
}
