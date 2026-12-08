// The player's ROM: what it is, and where it's kept (only in this browser, D9).

export const RETAIL_US_SHA1 = "5de8536afe1f0078ee6fe1089f890e8c7aa0a6e8";

export type RomKind =
  | { kind: "retail" }
  | { kind: "modified"; note: string }
  | { kind: "wrong"; message: string };

export async function sha1(data: Uint8Array): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-1", data as Uint8Array<ArrayBuffer>));
  return [...h].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function gameCode(rom: Uint8Array): string {
  return String.fromCharCode(...rom.subarray(0xac, 0xb0));
}

/** Says whether a file is Metroid Zero Mission (USA), retail or randomized. */
export async function identify(rom: Uint8Array): Promise<RomKind & { sha1: string }> {
  const h = await sha1(rom);
  if (rom.length < 0x200) return { kind: "wrong", message: "That file is too small to be a GBA game.", sha1: h };
  const code = gameCode(rom);
  if (h === RETAIL_US_SHA1) return { kind: "retail", sha1: h };
  if (code === "BMXE") {
    return { kind: "modified", note: "A randomized or modified Zero Mission (USA). Co-op layers onto it; your partner needs the same file.", sha1: h };
  }
  if (code === "BMXP" || code === "BMXJ" || code === "BMXC") {
    return { kind: "wrong", message: "That's Zero Mission, but not the USA version. Co-op needs the USA version.", sha1: h };
  }
  return { kind: "wrong", message: "That isn't Metroid Zero Mission (USA). Look for a .gba file about 8 MB in size.", sha1: h };
}

// IndexedDB: one store, small keys. The ROM and the games' saves live here.
const DB = "mzm-coop";
const STORE = "kv";
let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => {
        const db = r.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        res(db);
      };
      r.onerror = () => {
        dbPromise = null;
        rej(r.error);
      };
    });
  }
  return dbPromise;
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  try {
    const db = await open();
    return await new Promise((res) => {
      const r = db.transaction(STORE).objectStore(STORE).get(key);
      r.onsuccess = () => res(r.result as T | undefined);
      r.onerror = () => res(undefined);
    });
  } catch {
    return undefined;
  }
}

export async function kvSet(key: string, value: unknown): Promise<boolean> {
  try {
    const db = await open();
    return await new Promise<boolean>((res) => {
      const t = db.transaction(STORE, "readwrite");
      t.objectStore(STORE).put(value, key);
      t.oncomplete = () => res(true);
      t.onerror = () => res(false);
      t.onabort = () => res(false);
    });
  } catch {
    return false;
  }
}

export async function kvDelete(key: string): Promise<boolean> {
  try {
    const db = await open();
    return await new Promise<boolean>((res) => {
      const t = db.transaction(STORE, "readwrite");
      t.objectStore(STORE).delete(key);
      t.oncomplete = () => res(true);
      t.onerror = () => res(false);
      t.onabort = () => res(false);
    });
  } catch {
    return false;
  }
}

export async function kvKeys(): Promise<string[]> {
  try {
    const db = await open();
    return await new Promise<string[]>((res) => {
      const r = db.transaction(STORE).objectStore(STORE).getAllKeys();
      r.onsuccess = () => res((r.result as IDBValidKey[]).map(String));
      r.onerror = () => res([]);
    });
  } catch {
    return [];
  }
}
