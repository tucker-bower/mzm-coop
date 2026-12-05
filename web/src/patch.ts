// Applies the co-op patch to the player's ROM, in the browser (and in the harness).
//
// The patch holds only our own bytes (docs/DECISION_LOG.md D6): the module, which goes
// in unused cartridge space, and a list of hooks. A hook replaces one pointer in the ROM
// with one of ours, and writes the pointer that was there into the module's chain slot,
// so the code it replaced still runs after ours. Because a hook chains to whatever is
// there, it layers onto a randomized ROM as well as a vanilla one.

export interface Hook {
  name: string;
  /** ROM address of the pointer we replace. */
  at: number;
  /** What we write there. */
  value: number;
  /** ROM address of the chain slot that gets the old pointer. */
  chain: number;
  /** The pointer retail has there: a guard against ROMs we don't know. */
  retail: number;
}

export interface CoopPatch {
  format: 1;
  version: number;
  /** ROM address the module is loaded at. */
  base: number;
  /** The module's bytes, base64. */
  module: string;
  hooks: Hook[];
  /** tools/module_source.ts's hash of what the module was built from. */
  source?: string;
}

export const ROM_BASE = 0x08000000;

export function fromBase64(s: string): Uint8Array {
  if (typeof atob === "function") {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(s, "base64"));
}

function r32(rom: Uint8Array, addr: number): number {
  const o = addr - ROM_BASE;
  return (rom[o] | (rom[o + 1] << 8) | (rom[o + 2] << 16) | (rom[o + 3] << 24)) >>> 0;
}

function w32(rom: Uint8Array, addr: number, v: number): void {
  const o = addr - ROM_BASE;
  rom[o] = v & 0xff;
  rom[o + 1] = (v >>> 8) & 0xff;
  rom[o + 2] = (v >>> 16) & 0xff;
  rom[o + 3] = (v >>> 24) & 0xff;
}

export class PatchError extends Error {}

/** Returns a new, larger ROM with the module and hooks in. The input is untouched. */
export function applyPatch(input: Uint8Array, patch: CoopPatch): Uint8Array {
  if (patch.format !== 1) throw new PatchError("This co-op patch is from a newer version.");
  const mod = fromBase64(patch.module);
  const end = patch.base - ROM_BASE + mod.length;
  if (input.length > patch.base - ROM_BASE) {
    throw new PatchError("This ROM is larger than the space co-op uses. Is it already patched, or a hack we don't know?");
  }
  // Round the ROM up to a whole MB; the gap is 0xFF like the cartridge's own fill.
  const size = Math.ceil(end / 0x100000) * 0x100000;
  const rom = new Uint8Array(size).fill(0xff);
  rom.set(input, 0);
  rom.set(mod, patch.base - ROM_BASE);
  for (const h of patch.hooks) {
    const old = r32(rom, h.at);
    if (old >>> 24 !== 0x08 || old >= ROM_BASE + input.length) {
      throw new PatchError(`Hook ${h.name}: this ROM has something unexpected there.`);
    }
    if (r32(rom, h.chain) !== 0) throw new PatchError(`Hook ${h.name}: chain slot already used.`);
    w32(rom, h.chain, old);
    w32(rom, h.at, h.value);
  }
  return rom;
}
