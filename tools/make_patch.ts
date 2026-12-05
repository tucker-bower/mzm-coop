// Turns the built module into the co-op patch (web/public/coop.patch.json) and makes the
// patched ROM the harness plays (.env/out/mzm_coop.gba). Run by module/build.sh.
//
// The patch carries only our bytes. The check at the end proves it: no 16-byte run of
// the module appears anywhere in the retail ROM (AGENTS.md: never ship game data).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { applyPatch, type CoopPatch, type Hook } from "../web/src/patch.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, ".env/out/module");

const syms = new Map<string, number>();
for (const line of readFileSync(join(OUT, "coop.syms"), "utf8").split("\n")) {
  const [addr, , name] = line.trim().split(/\s+/);
  if (name) syms.set(name, parseInt(addr, 16));
}
const need = (n: string) => {
  const v = syms.get(n);
  if (v === undefined) throw new Error(`module symbol missing: ${n}`);
  return v;
};

const mod = new Uint8Array(readFileSync(join(OUT, "coop.bin")));
const base = 0x08c00000;

// The hooks: where, what, and the chain slot (module/hooks.s).
const hooks: Hook[] = [
  {
    // agbmain's switch: the jump table entry for GM_INGAME (4). Table at 0x08000284.
    name: "ingame_frame",
    at: 0x08000284 + 4 * 4,
    value: need("CoopHookInGameCase") & ~1,
    chain: need("gCoopInGameCaseOriginal"),
    retail: 0x080003cc,
  },
  {
    // SetVBlankCodeInGame's literal: the in-game vblank callback.
    name: "ingame_vblank",
    at: 0x0800c730,
    value: need("CoopVBlank") | 1,
    chain: need("gCoopVBlankOriginal"),
    retail: 0x0800ca6c | 1,
  },
];

const patch: CoopPatch = {
  format: 1,
  version: 1,
  base,
  module: Buffer.from(mod).toString("base64"),
  hooks,
};
writeFileSync(join(ROOT, "web/public/coop.patch.json"), JSON.stringify(patch, null, 1) + "\n");

const romPath = join(ROOT, "roms/mzm_us.gba");
if (existsSync(romPath)) {
  const retail = new Uint8Array(readFileSync(romPath));
  for (const h of hooks) {
    const o = h.at - 0x08000000;
    const v = (retail[o] | (retail[o + 1] << 8) | (retail[o + 2] << 16) | (retail[o + 3] << 24)) >>> 0;
    if (v !== h.retail) throw new Error(`hook ${h.name}: retail has ${v.toString(16)}, expected ${h.retail.toString(16)}`);
  }
  // No retail data in the patch: no 16-byte run of the module may occur in the ROM.
  const seen = new Set<string>();
  for (let i = 0; i + 16 <= retail.length; i += 2) {
    seen.add(Buffer.from(retail.subarray(i, i + 16)).toString("latin1"));
  }
  for (let i = 0; i + 16 <= mod.length; i += 2) {
    const run = mod.subarray(i, i + 16);
    if (run.every((b) => b === 0 || b === 0xff)) continue;
    if (seen.has(Buffer.from(run).toString("latin1"))) throw new Error(`patch has a retail run at module +0x${i.toString(16)}`);
  }
  writeFileSync(join(ROOT, ".env/out/mzm_coop.gba"), applyPatch(retail, patch));
  console.log(`patch: module ${mod.length} bytes, ${hooks.length} hooks; wrote .env/out/mzm_coop.gba`);
} else {
  console.log("patch written; no ROM at roms/mzm_us.gba, so no patched ROM");
}
