// Enum values game.ts doesn't export (Samus's poses, sprites, events), read from the
// decompilation's own headers by counting its MAKE_ENUM lists: never hand-copied.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../lib.ts";

const cache = new Map<string, Map<string, number>>();
function names(file: string): Map<string, number> {
  let m = cache.get(file);
  if (m) return m;
  m = new Map();
  const txt = readFileSync(join(ROOT, ".env/src/mzm/include/constants", file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  for (const e of txt.matchAll(/MAKE_ENUM\([^)]*\)[^{]*\{([\s\S]*?)\};/g)) {
    let n = 0;
    for (const line of e[1].split(",")) {
      const s = line.replace(/^\s*#.*$/gm, "").trim();
      const q = /^(\w+)(?:\s*=\s*(0x[0-9a-fA-F]+|\d+))?$/.exec(s);
      if (!q) { n++; continue; }
      if (q[2]) n = Number(q[2]);
      m.set(q[1], n++);
    }
  }
  cache.set(file, m);
  return m;
}
const get = (file: string, n: string): number => {
  const v = names(file).get(n);
  if (v === undefined) throw new Error(`no ${n} in ${file}`);
  return v;
};
export const spose = (n: string) => get("samus.h", `SPOSE_${n}`);
export const psprite = (n: string) => get("sprite.h", `PSPRITE_${n}`);
export const ssprite = (n: string) => get("sprite.h", `SSPRITE_${n}`);
export const eventId = (n: string) => get("event.h", `EVENT_${n}`);
