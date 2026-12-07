// Your saves as files (D41): each kept in this browser (D39) can be downloaded as a .sav,
// or replaced by one. A .sav is the cartridge's save memory as it is, the format other
// emulators use, so a download plays there too and theirs play here.
import { kvGet, kvSet } from "../rom.ts";
import { isDefaultSettings, settingsTag, type Settings } from "../rando/fill.ts";

export interface SaveSlot {
  key: string;
  label: string;
  file: string;
  /** Where it was kept before (lobby.ts reads these the first time). */
  oldKeys?: string[];
}

export const SAVE_SLOTS: SaveSlot[] = [
  { key: "sram:online", label: "Online", file: "mzm-coop-online.sav", oldKeys: ["sram:host", "sram:guest"] },
  { key: "sram:solo", label: "Solo", file: "mzm-coop-solo.sav" },
  { key: "sram:couch1", label: "Couch, player 1", file: "mzm-coop-couch1.sav" },
  { key: "sram:couch2", label: "Couch, player 2", file: "mzm-coop-couch2.sav" },
];

/** The cartridge's save memory: 32 KB. */
export const SAVE_SIZE = 0x8000;
/** Every Zero Mission save file carries this (save_file.c, sZERO_MISSION_010_Text). */
const MARK = new TextEncoder().encode("ZERO_MISSION_010");

function has(data: Uint8Array, mark: Uint8Array): boolean {
  outer: for (let i = 0; i + mark.length <= data.length; i++) {
    for (let j = 0; j < mark.length; j++) if (data[i + j] !== mark[j]) continue outer;
    return true;
  }
  return false;
}

/** A file to load as a save: the save, or why not. Some emulators write a bigger file
 *  (the save repeated, or padding after it); the first 32 KB is the save. */
export function checkSave(data: Uint8Array): { save: Uint8Array } | { error: string } {
  if (data.length < SAVE_SIZE) return { error: `That file is too small for a Zero Mission save (${data.length} bytes; a save is 32 KB).` };
  const save = data.slice(0, SAVE_SIZE);
  if (!has(save, MARK)) return { error: "That isn't a Zero Mission save: it has no save files in it." };
  return { save };
}

export async function readSlot(slot: SaveSlot): Promise<Uint8Array | undefined> {
  let data = await kvGet<Uint8Array>(slot.key);
  for (const k of slot.oldKeys ?? []) data ??= await kvGet<Uint8Array>(k);
  return data ? new Uint8Array(data) : undefined;
}

export const writeSlot = (slot: SaveSlot, save: Uint8Array): Promise<boolean> => kvSet(slot.key, save);

/** Hands the player a file to keep. */
export function download(name: string, data: Uint8Array): void {
  const url = URL.createObjectURL(new Blob([data.slice()], { type: "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Asks the player for a file (null: they cancelled or the browser blocked the picker). */
export function pickFile(accept = ".sav,.srm,.bin"): Promise<{ name: string; data: Uint8Array } | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v: { name: string; data: Uint8Array } | null) => {
      if (settled) return;
      settled = true;
      window.removeEventListener("focus", onFocus);
      clearTimeout(guard);
      resolve(v);
    };
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = async () => {
      const f = input.files?.[0];
      finish(f ? { name: f.name, data: new Uint8Array(await f.arrayBuffer()) } : null);
    };
    input.addEventListener("cancel", () => finish(null));
    // Fallback if a browser drops `cancel` or blocks `click()` without a pointer/key gesture.
    const onFocus = () => setTimeout(() => { if (!input.files?.length) finish(null); }, 300);
    window.addEventListener("focus", onFocus);
    const guard = setTimeout(() => { if (document.hasFocus()) finish(null); }, 1000);
    input.click();
  });
}

/** The slots by name, for the lobby. */
export const SLOT = {
  online: SAVE_SLOTS[0],
  solo: SAVE_SLOTS[1],
  couch1: SAVE_SLOTS[2],
  couch2: SAVE_SLOTS[3],
};

/** The slots for a randomizer seed (D66, #28): each seed and setting set's saves are its own, so a seed never
 *  loads the plain game's adventure, or another seed's. null: the plain game's. */
export function slotsFor(seed: string | null, settings?: Settings): SaveSlot[] {
  if (!seed) return SAVE_SLOTS;
  const tag = seed.replace(/[^\w-]/g, "_");
  const suffix = settings && !isDefaultSettings(settings) ? `:${settingsTag(settings)}` : "";
  return SAVE_SLOTS.map((s) => ({
    key: `${s.key}:rando:${seed}${suffix}`,
    label: s.label,
    file: s.file.replace("mzm-coop-", `mzm-coop-${tag}-`),
  }));
}
