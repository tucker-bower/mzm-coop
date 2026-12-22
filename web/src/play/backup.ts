// Every world in one file (D75): what a player keeps in case this browser loses its data.
// A .sav holds one game's progress and nothing else; a backup also has each world's settings,
// its randomizer seed and couch player 2's save, so a world comes back as it was. It never
// holds the ROM: a randomizer world's is made again from the player's own.
// This file reads and writes them; the menus around it are backup_menu.ts.
import { sanitizeWorld, type WorldSave } from "./worlds.ts";

/** A world and its save memory: the player's (or couch player 1's), and couch player 2's. */
export interface WorldCopy {
  world: WorldSave;
  sram?: Uint8Array;
  sram2?: Uint8Array;
}

const KIND = "mzm-coop backup";
const FORMAT = 1;
/** Save memory is 32 KB; a little headroom, and nothing silly from a bad file. */
const MAX_SRAM = 0x20000;
const MAX_WORLDS = 1000;
/** What newId() (worlds.ts) makes, loosely: ids become storage keys. (A worldId can be a host's: any text to 64.) */
const ID = /^[\w-]{1,64}$/;

function toBase64(data: Uint8Array): string {
  let s = "";
  for (let i = 0; i < data.length; i += 0x2000) s += String.fromCharCode(...data.subarray(i, i + 0x2000));
  return btoa(s);
}

/** The save memory in a backup's field: undefined if it has none, null if it's damaged. */
function fromBase64(v: unknown): Uint8Array | undefined | null {
  if (v === undefined) return undefined;
  if (typeof v !== "string" || !v || v.length > MAX_SRAM * 2) return null;
  try {
    const data = Uint8Array.from(atob(v), (c) => c.charCodeAt(0));
    return data.length <= MAX_SRAM ? data : null;
  } catch {
    return null;
  }
}

/** FNV-1a over the worlds' text: catches a file that was cut short or edited. */
function checksum(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function makeBackup(copies: WorldCopy[], when = new Date()): Uint8Array {
  const worlds = copies.map(({ world, sram, sram2 }) => ({
    ...world,
    ...(sram ? { sram: toBase64(sram) } : {}),
    ...(sram2 ? { sram2: toBase64(sram2) } : {}),
  }));
  return new TextEncoder().encode(JSON.stringify({
    kind: KIND, format: FORMAT, madeAt: when.toISOString(), sum: checksum(JSON.stringify(worlds)), worlds,
  }));
}

/** Whether a file is meant as a backup (it may still be damaged), rather than a .sav. */
export function looksLikeBackup(data: Uint8Array): boolean {
  return new TextDecoder().decode(data.subarray(0, 64)).includes(KIND);
}

/** A backup's worlds, or why it can't be read. All or nothing: a damaged one restores nothing. */
export function readBackup(data: Uint8Array): { copies: WorldCopy[] } | { error: string } {
  if (!looksLikeBackup(data)) return { error: "That isn't a Zero Mission Co-op backup." };
  const damaged = { error: "That backup is damaged, so nothing was restored. Try another copy of it." };
  let raw: { format?: unknown; sum?: unknown; worlds?: unknown };
  try {
    raw = JSON.parse(new TextDecoder().decode(data));
  } catch {
    return damaged;
  }
  if (typeof raw.format === "number" && raw.format > FORMAT) return { error: "That backup is from a newer version. Reload the page and try again." };
  if (!Array.isArray(raw.worlds) || raw.worlds.length > MAX_WORLDS || raw.sum !== checksum(JSON.stringify(raw.worlds))) return damaged;
  const copies: WorldCopy[] = [];
  const seen = new Set<string>();
  for (const w of raw.worlds as Record<string, unknown>[]) {
    const world = sanitizeWorld(w);
    if (!world || !ID.test(world.id) || world.worldId.length > 64 || seen.has(world.id)) return damaged;
    const sram = fromBase64(w.sram), sram2 = fromBase64(w.sram2);
    if (sram === null || sram2 === null) return damaged;
    seen.add(world.id);
    copies.push({ world, sram, sram2 });
  }
  return { copies };
}

function same(a?: Uint8Array, b?: Uint8Array): boolean {
  if (!a || !b) return a === b;
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** What restoring would do. `add`: worlds missing here, or with no progress here. `differ`:
 *  worlds whose progress here isn't the backup's, which only the player can choose between.
 *  `same`: nothing to bring back. */
export function planRestore(here: WorldCopy[], backup: WorldCopy[]): { add: WorldCopy[]; differ: WorldCopy[]; same: WorldCopy[] } {
  const plan = { add: [] as WorldCopy[], differ: [] as WorldCopy[], same: [] as WorldCopy[] };
  const mine = new Map(here.map((c) => [c.world.id, c]));
  for (const b of backup) {
    const m = mine.get(b.world.id);
    if (!m) plan.add.push(b);
    else if ((!b.sram && !b.sram2) || (same(m.sram, b.sram) && same(m.sram2, b.sram2))) plan.same.push(b);
    else if (!m.sram && !m.sram2) plan.add.push(b);
    else plan.differ.push(b);
  }
  return plan;
}

/** mzm-coop-backup-2026-12-22.json, by the player's own calendar. */
export function backupName(when = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `mzm-coop-backup-${when.getFullYear()}-${p(when.getMonth() + 1)}-${p(when.getDate())}.json`;
}

/** How long ago the last backup was, for the Saves page. */
export function backupAge(at: number | undefined, now = Date.now()): string {
  if (!at) return "Never backed up";
  const days = Math.floor((now - at) / 86_400_000);
  return days <= 0 ? "Last: today" : days === 1 ? "Last: 1 day ago" : `Last: ${days} days ago`;
}
