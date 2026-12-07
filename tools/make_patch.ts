// Turns the built module into the co-op patch (web/public/coop.patch.json) and makes the
// patched ROM the harness plays (.env/out/mzm_coop.gba). Run by module/build.sh.
//
// The patch carries only our bytes. The check at the end proves it: no 16-byte run of
// the module appears anywhere in the retail ROM (AGENTS.md: never ship game data).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { applyPatch, ROM_BASE, type CoopPatch, type Hook } from "../web/src/patch.ts";
import { COOP_ROM_BASE } from "../web/src/link/mailbox.ts";
import * as G from "../web/src/generated/game.ts";
import { moduleSourceHash } from "./module_source.ts";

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
const base = COOP_ROM_BASE;

// Where the hooks go, found in the decompilation's build of the game (byte for byte the
// retail ROM: scripts/bootstrap.sh checks) from its function symbols, not written down.
const MZM = join(ROOT, ".env/src/mzm");
const game = new Uint8Array(readFileSync(join(MZM, "mzm_us.gba")));
const fns = new Map<string, { addr: number; size: number }>();
for (const line of execFileSync("arm-none-eabi-nm", ["-S", join(MZM, "mzm_us.elf")], { encoding: "utf8", maxBuffer: 64 << 20 }).split("\n")) {
  const [addr, size, , name] = line.trim().split(/\s+/);
  if (name) fns.set(name, { addr: parseInt(addr, 16) & ~1, size: parseInt(size, 16) });
}
const word = (a: number) => (game[a - ROM_BASE] | (game[a - ROM_BASE + 1] << 8) | (game[a - ROM_BASE + 2] << 16) | (game[a - ROM_BASE + 3] << 24)) >>> 0;
function fn(name: string): { addr: number; size: number } {
  const f = fns.get(name);
  if (!f) throw new Error(`make_patch: no function ${name} in the decompilation`);
  return f;
}
/** The one word in `name`'s code and literals equal to `value`. */
function literal(name: string, value: number): number {
  const f = fn(name), found: number[] = [];
  for (let a = (f.addr + 3) & ~3; a + 4 <= f.addr + f.size; a += 4) if (word(a) === value) found.push(a);
  if (found.length !== 1) throw new Error(`make_patch: ${found.length} literals 0x${value.toString(16)} in ${name}`);
  return found[0];
}
/** The jump table of the switch in `name` with `entries` cases: the switch loads its
 *  address from a literal, and every entry points back into the function. */
function jumpTable(name: string, entries: number): number {
  const f = fn(name), inside = (v: number) => v >= f.addr && v < f.addr + f.size;
  const found: number[] = [];
  for (let a = (f.addr + 3) & ~3; a + 4 <= f.addr + f.size; a += 4) {
    const t = word(a);
    if (!inside(t) || t & 3) continue;
    let n = 0;
    while (t + 4 * n + 4 <= f.addr + f.size && inside(word(t + 4 * n))) n++;
    if (n === entries) found.push(t);
  }
  if (found.length !== 1) throw new Error(`make_patch: ${found.length} jump tables in ${name}`);
  return found[0];
}

// The hooks: where, what, and the chain slot (module/hooks.s).
const caseAt = jumpTable("agbmain", G.GM_COUNT) + 4 * G.GM_INGAME;
const demoAt = jumpTable("agbmain", G.GM_COUNT) + 4 * G.GM_DEMO;
const mapAt = jumpTable("agbmain", G.GM_COUNT) + 4 * G.GM_MAP_SCREEN;
const gameOverAt = jumpTable("agbmain", G.GM_COUNT) + 4 * G.GM_GAMEOVER;
const vblankAt = literal("SetVBlankCodeInGame", fn("VBlankCodeInGame").addr | 1);
const vblankLoadAt = literal("SetVBlankCodeInGame", fn("VBlankCodeInGameLoad").addr | 1);
const hooks: Hook[] = [
  {
    // agbmain's switch on gMainGameMode (a case per mode): the entry for GM_INGAME.
    name: "ingame_frame",
    at: caseAt,
    value: need("CoopHookInGameCase") & ~1,
    chain: need("gCoopInGameCaseOriginal"),
    retail: word(caseAt),
  },
  {
    // SetVBlankCodeInGame's literal: the in-game vblank callback.
    name: "ingame_vblank",
    at: vblankAt,
    value: need("CoopVBlank") | 1,
    chain: need("gCoopVBlankOriginal"),
    retail: word(vblankAt),
  },
  {
    // The same function's other literal: the vblank callback while a room loads (door fades).
    name: "ingame_load_vblank",
    at: vblankLoadAt,
    value: need("CoopVBlankLoad") | 1,
    chain: need("gCoopVBlankLoadOriginal"),
    retail: word(vblankLoadAt),
  },
  {
    // The same switch's entry for GM_DEMO: the title's demos (bosses' stats rows: bosses.c).
    name: "demo_frame",
    at: demoAt,
    value: need("CoopHookDemoCase") & ~1,
    chain: need("gCoopDemoCaseOriginal"),
    retail: word(demoAt),
  },
  {
    // The same switch's entry for GM_MAP_SCREEN: the pause screen (L on the map goes to the partner).
    name: "map_frame",
    at: mapAt,
    value: need("CoopHookMapCase") & ~1,
    chain: need("gCoopMapCaseOriginal"),
    retail: word(mapAt),
  },
  {
    // The same switch's entry for GM_GAMEOVER: a held death's Game Over screen (revive.c, D63).
    name: "gameover_frame",
    at: gameOverAt,
    value: need("CoopHookGameOverCase") & ~1,
    chain: need("gCoopGameOverCaseOriginal"),
    retail: word(gameOverAt),
  },
];
const FRAME_HOOKS = 6;

// Bosses (module/bosses.c). Words of the module, read from its bytes by symbol.
const modWord = (a: number) => (mod[a - base] | (mod[a - base + 1] << 8) | (mod[a - base + 2] << 16) | (mod[a - base + 3] << 24)) >>> 0;
const modHalf = (a: number) => mod[a - base] | (mod[a - base + 1] << 8);

// Each boss sprite's AI entry: to CoopBossAI, which calls it (aggro, and the guest's
// random numbers). In gCoopAIHooked's order, with gCoopAIOriginal[k] its chain slot.
const ai = { P: fns.get("sPrimarySpritesAIPointers")!.addr, S: fns.get("sSecondarySpritesAIPointers")!.addr };
if (need("gCoopAIOriginal") + 4 * G.COOP_AI_HOOKS > need("gCoopEnemyAIOriginal")) throw new Error("make_patch: gCoopAIOriginal is smaller than COOP_AI_HOOKS");
for (let k = 0; k < G.COOP_AI_HOOKS; k++) {
  const key = modHalf(need("gCoopAIHooked") + 2 * k);
  const secondary = (key & G.COOP_AI_SECONDARY) !== 0, id = key & 0xff;
  const at = (secondary ? ai.S : ai.P) + 4 * id;
  hooks.push({ name: `boss_ai_${secondary ? "s" : "p"}${id}`, at, value: need("CoopBossAI") | 1, chain: need("gCoopAIOriginal") + 4 * k, retail: word(at) });
}

// Regular enemies' AI entries (not drops): to CoopEnemyAI (module/aim.c), which runs each
// seeing the nearer Samus. Chained at gCoopEnemyAIOriginal[id].
const DROPS = new Set([G.PSPRITE_LARGE_ENERGY_DROP, G.PSPRITE_SMALL_ENERGY_DROP, G.PSPRITE_MISSILE_DROP,
  G.PSPRITE_SUPER_MISSILE_DROP, G.PSPRITE_POWER_BOMB_DROP, G.PSPRITE_MULTIPLE_LARGE_ENERGY]);
const enemyIds = Array.from({ length: G.COOP_SHARED_IDS }, (_, i) => mod[need("gCoopSharedIds") + i - base]).filter((id) => !DROPS.has(id));
if (new Set(enemyIds).size !== enemyIds.length) throw new Error("make_patch: an enemy twice in gCoopSharedIds");
for (const id of enemyIds) {
  const at = ai.P + 4 * id;
  hooks.push({ name: `enemy_ai_${id}`, at, value: need("CoopEnemyAI") | 1, chain: need("gCoopEnemyAIOriginal") + 4 * id, retail: word(at) });
}

// Every particle effect's function: to CoopParticle (module/shots.c), which notes the frame
// it draws, for the partner's game. Chained at gCoopParticleOriginal[effect].
const particles = fns.get("sProcessParticleFunctionPointers")!.addr;
if (G.PE_COUNT > 64) throw new Error("make_patch: more particle effects than gCoopParticleOriginal holds");
for (let e = 0; e < G.PE_COUNT; e++) {
  const at = particles + 4 * e;
  hooks.push({ name: `particle_${e}`, at, value: need("CoopParticle") | 1, chain: need("gCoopParticleOriginal") + 4 * e, retail: word(at) });
}

// Bosses' health: the functions that look up a boss's spawn health in the stats table get
// our rows instead (gCoopHpWindows), so the health and every comparison with it scale
// together. Each function and the boss sprite it looks up (only ever its own).
const HP: [string, "P" | "S", number][] = [
  ...["KraidInit", "KraidMoveFeet", "KraidFirstStep", "KraidSecondStep", "KraidPartCheckAttack",
    "KraidPartCheckShouldSpawnSpikes", "KraidOpenCloseRoutineAndProjectileCollision"].map((f) => [f, "P", G.PSPRITE_KRAID] as [string, "P", number]),
  ["DeoremInit", "P", G.PSPRITE_DEOREM_FIRST_LOCATION], ["ImagoCocoonInit", "P", G.PSPRITE_IMAGO_COCOON],
  ["RidleyInit", "P", G.PSPRITE_RIDLEY], ["Ridley", "P", G.PSPRITE_RIDLEY], ["MotherBrainInit", "P", G.PSPRITE_MOTHER_BRAIN],
  ...["AcidWormInit", "AcidWormExtend", "AcidWormRetracting", "AcidWormPartIdle"].map((f) => [f, "P", G.PSPRITE_ACID_WORM] as [string, "P", number]),
  ["Zebetite", "P", G.PSPRITE_ZEBETITE_ONE_AND_THREE], ["ImagoInit", "P", G.PSPRITE_IMAGO], ["MechaRidleyInit", "P", G.PSPRITE_MECHA_RIDLEY],
  ["DeoremEyeInit", "S", G.SSPRITE_DEOREM_EYE], ["MotherBrainPartInit", "S", G.SSPRITE_MOTHER_BRAIN_PART],
  ["MechaRidleyPartInit", "S", G.SSPRITE_MECHA_RIDLEY_PART], ["ImagoCocoonVineInit", "S", G.SSPRITE_IMAGO_COCOON_VINE],
];
const table = { P: fns.get("sPrimarySpriteStats")!.addr, S: fns.get("sSecondarySpriteStats")!.addr };
const windows = Array.from({ length: G.COOP_HP_WINDOWS }, (_, i) => {
  const at = need("gCoopHpWindows") + 12 * i;
  return { secondary: mod[at - base] === 1, first: mod[at - base + 1], last: mod[at - base + 2], literal: modWord(at + 4) };
});
let hp = 0;
for (const [name, t, id] of HP) {
  const w = windows.find((x) => x.secondary === (t === "S") && id >= x.first && id <= x.last);
  if (!w) throw new Error(`make_patch: no stats window for ${name}`);
  const f = fn(name);
  let n = 0;
  for (let a = (f.addr + 3) & ~3; a + 4 <= f.addr + f.size; a += 4) {
    if (word(a) !== table[t]) continue;
    hooks.push({ name: `boss_hp_${name}_${n++}`, at: a, value: w.literal, chain: need("gCoopHpOriginal") + 4 * hp++, retail: table[t] });
  }
  if (n === 0) throw new Error(`make_patch: ${name} doesn't look up the stats table`);
}
if (hp > 64) throw new Error("make_patch: more stats-table pointers than gCoopHpOriginal holds");
// Every boss function that looks a boss up is one of those (the rest are shared code).
const BOSSY = /^(Kraid|Deorem|ImagoCocoon|Ridley|MotherBrain|AcidWorm|Zebetite|Imago|MechaRidley)/;
for (const [name, f] of fns) {
  if (!BOSSY.test(name) || HP.some(([n]) => n === name)) continue;
  for (let a = (f.addr + 3) & ~3; a + 4 <= f.addr + f.size; a += 4) {
    if (word(a) === table.P && !/Larva/.test(name)) throw new Error(`make_patch: ${name} looks up a boss's stats but isn't listed`);
  }
}
for (const h of hooks.slice(0, FRAME_HOOKS)) console.log(`patch: hook ${h.name} at 0x${h.at.toString(16)} (was 0x${h.retail.toString(16)})`);
console.log(`patch: ${hooks.length - FRAME_HOOKS} table hooks (${G.COOP_AI_HOOKS} boss AIs, ${enemyIds.length} enemy AIs, ${G.PE_COUNT} particle effects, ${hp} stats lookups)`);

const patch: CoopPatch = {
  format: 1,
  version: 1,
  base,
  module: Buffer.from(mod).toString("base64"),
  hooks,
  source: moduleSourceHash(ROOT),
};
writeFileSync(join(ROOT, "web/public/coop.patch.json"), JSON.stringify(patch, null, 1) + "\n");

const romPath = join(ROOT, "roms/mzm_us.gba");
if (existsSync(romPath)) {
  const retail = new Uint8Array(readFileSync(romPath));
  for (const h of hooks) {
    const o = h.at - ROM_BASE;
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
