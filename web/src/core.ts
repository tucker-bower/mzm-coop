// The TypeScript half of the one thin adapter (AGENTS.md): a game is a handle into
// the WebAssembly core. The page and the Node harness both use this file, so a test
// drives exactly what a player runs.

export const SCREEN_W = 240;
export const SCREEN_H = 160;

/** GBA key bits, as the core takes them. */
export const Key = {
  A: 1 << 0, B: 1 << 1, Select: 1 << 2, Start: 1 << 3,
  Right: 1 << 4, Left: 1 << 5, Up: 1 << 6, Down: 1 << 7,
  R: 1 << 8, L: 1 << 9,
} as const;
export type KeyName = keyof typeof Key;

/** Memory regions, by the GBA address's top byte. */
export const Region = { EXT: 1, EWRAM: 2, IWRAM: 3, PALETTE: 5, VRAM: 6, OAM: 7, ROM: 8 } as const;

interface CoreModule {
  HEAPU8: Uint8Array;
  _malloc(n: number): number;
  _free(p: number): void;
  _mzc_create(): number;
  _mzc_load_rom(g: number, p: number, n: number): number;
  _mzc_destroy(g: number): void;
  _mzc_run_frame(g: number, keys: number): void;
  _mzc_reset(g: number): void;
  _mzc_frame_counter(g: number): number;
  _mzc_video(g: number): number;
  _mzc_audio_rate(g: number): number;
  _mzc_audio(g: number): number;
  _mzc_audio_buffer(g: number): number;
  _mzc_region(g: number, region: number, sizeOut: number): number;
  _mzc_bus_read8(g: number, addr: number): number;
  _mzc_bus_write8(g: number, addr: number, v: number): void;
  _mzc_enable_layer(g: number, layer: number, on: number): void;
  _mzc_state_size(g: number): number;
  _mzc_save_state(g: number): number;
  _mzc_load_state(g: number): number;
  _mzc_state_buffer(g: number): number;
  _mzc_save_clone(g: number, out: number): number;
  _mzc_save_restore(g: number, p: number, n: number): number;
}

type Factory = (opts?: object) => Promise<CoreModule>;

/** Loads the WebAssembly core once; every game shares the module (one heap). */
export async function loadCore(factory: Factory, opts: object = {}): Promise<Core> {
  return new Core(await factory(opts));
}

export class Core {
  readonly mod: CoreModule;
  constructor(mod: CoreModule) {
    this.mod = mod;
  }

  /** Makes a game from a ROM image. Throws if the core refuses it. */
  newGame(rom: Uint8Array): Game {
    const m = this.mod;
    const g = m._mzc_create();
    if (!g) throw new Error("core: create failed");
    const p = m._malloc(rom.length);
    if (!p) {
      m._mzc_destroy(g);
      throw new Error("core: out of memory");
    }
    m.HEAPU8.set(rom, p);
    const ok = m._mzc_load_rom(g, p, rom.length);
    m._free(p);
    if (!ok) {
      m._mzc_destroy(g);
      throw new Error("core: the ROM didn't load");
    }
    return new Game(m, g);
  }
}

export class Game {
  private regions = new Map<number, { ptr: number; size: number }>();
  private sizeOut: number;
  private destroyed = false;
  private m: CoreModule;
  readonly handle: number;

  constructor(m: CoreModule, handle: number) {
    this.m = m;
    this.handle = handle;
    this.sizeOut = m._malloc(4);
  }

  runFrame(keys: number): void {
    this.m._mzc_run_frame(this.handle, keys);
  }

  reset(): void {
    this.m._mzc_reset(this.handle);
  }

  get frame(): number {
    return this.m._mzc_frame_counter(this.handle) >>> 0;
  }

  /** The picture, 240x160 RGBA bytes (alpha is not set: OR it in when drawing). */
  video(): Uint8Array {
    const p = this.m._mzc_video(this.handle);
    return this.m.HEAPU8.subarray(p, p + SCREEN_W * SCREEN_H * 4);
  }

  get audioRate(): number {
    return this.m._mzc_audio_rate(this.handle);
  }

  /** The sound made since the last call: interleaved stereo int16. A view: copy it before the next frame. */
  audio(): Int16Array {
    const n = this.m._mzc_audio(this.handle);
    const p = this.m._mzc_audio_buffer(this.handle);
    return new Int16Array(this.m.HEAPU8.buffer, p, n * 2);
  }

  /** A live view of a memory region. Views die when the heap grows, so we re-make them on each call. */
  region(region: number): Uint8Array {
    let r = this.regions.get(region);
    if (!r) {
      const ptr = this.m._mzc_region(this.handle, region, this.sizeOut);
      const size = new Uint32Array(this.m.HEAPU8.buffer, this.sizeOut, 1)[0];
      if (!ptr) throw new Error(`core: no region ${region}`);
      r = { ptr, size };
      this.regions.set(region, r);
    }
    return this.m.HEAPU8.subarray(r.ptr, r.ptr + r.size);
  }

  private at(addr: number): [Uint8Array, number] {
    const region = addr >>> 24;
    const mem = this.region(region === 9 ? 8 : region);
    const mask = region === 1 ? 0x7ffff : region === 2 ? 0x3ffff : region === 3 ? 0x7fff : region >= 8 ? 0x1ffffff : 0x1ffff;
    return [mem, addr & mask];
  }

  read8(addr: number): number {
    const [m, o] = this.at(addr);
    return m[o];
  }
  read16(addr: number): number {
    const [m, o] = this.at(addr);
    return m[o] | (m[o + 1] << 8);
  }
  read32(addr: number): number {
    const [m, o] = this.at(addr);
    return (m[o] | (m[o + 1] << 8) | (m[o + 2] << 16) | (m[o + 3] << 24)) >>> 0;
  }
  readS16(addr: number): number {
    return (this.read16(addr) << 16) >> 16;
  }
  readBytes(addr: number, n: number): Uint8Array {
    const [m, o] = this.at(addr);
    return m.slice(o, o + n);
  }
  write8(addr: number, v: number): void {
    const [m, o] = this.at(addr);
    m[o] = v & 0xff;
  }
  write16(addr: number, v: number): void {
    const [m, o] = this.at(addr);
    m[o] = v & 0xff;
    m[o + 1] = (v >> 8) & 0xff;
  }
  write32(addr: number, v: number): void {
    const [m, o] = this.at(addr);
    m[o] = v & 0xff;
    m[o + 1] = (v >> 8) & 0xff;
    m[o + 2] = (v >> 16) & 0xff;
    m[o + 3] = (v >>> 24) & 0xff;
  }
  writeBytes(addr: number, data: Uint8Array): void {
    const [m, o] = this.at(addr);
    m.set(data, o);
  }

  /** I/O registers and anything else not in a region. */
  busRead8(addr: number): number {
    return this.m._mzc_bus_read8(this.handle, addr);
  }
  busWrite8(addr: number, v: number): void {
    this.m._mzc_bus_write8(this.handle, addr, v);
  }

  /** Shows or hides a video layer: 0-3 the backgrounds, 4 the sprites. */
  enableLayer(layer: number, on: boolean): void {
    this.m._mzc_enable_layer(this.handle, layer, on ? 1 : 0);
  }

  saveState(): Uint8Array {
    if (!this.m._mzc_save_state(this.handle)) throw new Error("core: save state failed");
    const p = this.m._mzc_state_buffer(this.handle);
    return this.m.HEAPU8.slice(p, p + this.m._mzc_state_size(this.handle));
  }

  loadState(state: Uint8Array): void {
    const n = this.m._mzc_state_size(this.handle);
    if (state.length !== n) throw new Error(`core: state is ${state.length} bytes, expected ${n}`);
    const p = this.m._mzc_state_buffer(this.handle);
    this.m.HEAPU8.set(state, p);
    if (!this.m._mzc_load_state(this.handle)) throw new Error("core: load state failed");
  }

  /** The cartridge save memory (for joint saves). */
  saveData(): Uint8Array {
    const out = this.m._malloc(4);
    if (!out) return new Uint8Array(0);
    new Uint32Array(this.m.HEAPU8.buffer, out, 1)[0] = 0;
    const n = this.m._mzc_save_clone(this.handle, out);
    const p = new Uint32Array(this.m.HEAPU8.buffer, out, 1)[0];
    const data = p && n ? this.m.HEAPU8.slice(p, p + n) : new Uint8Array(0);
    if (p) this.m._free(p);
    this.m._free(out);
    return data;
  }

  restoreSaveData(data: Uint8Array): void {
    const p = this.m._malloc(data.length);
    if (!p) throw new Error("core: out of memory");
    this.m.HEAPU8.set(data, p);
    this.m._mzc_save_restore(this.handle, p, data.length);
    this.m._free(p);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.m._mzc_destroy(this.handle);
    this.m._free(this.sizeOut);
  }
}
