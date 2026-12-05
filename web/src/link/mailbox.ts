// The host's view of the mailbox (module/coop.h). The layout is read from the module's
// header in the ROM, so it is written once, in C; test `mailbox_layout` checks it.
import type { Game } from "../core.ts";

export const COOP_MAGIC = 0x4f435a4d;
export const COOP_ROM_BASE = 0x08c00000;

export interface Layout {
  version: number;
  linkSize: number;
  mailbox: number;
  offSelf: number;
  offPartner: number;
  samusSize: number;
  offValid: number;
  offArea: number;
  offRoom: number;
  offPalette: number;
  offData: number;
  offPhysics: number;
  offOptions: number;
  offFrame: number;
  offPartnerOamCount: number;
  offDataX: number;
  offDataY: number;
  offCamX: number;
  offCamY: number;
}

const FIELDS = [
  "offSelf", "offPartner", "samusSize", "offValid", "offArea", "offRoom", "offPalette",
  "offData", "offPhysics", "offOptions", "offFrame", "offPartnerOamCount", "offDataX", "offDataY", "offCamX", "offCamY",
] as const;

/** Reads the layout from a patched ROM image (or a running game's ROM). Null if unpatched. */
export function readLayout(rom: Uint8Array): Layout | null {
  const o = COOP_ROM_BASE - 0x08000000;
  if (rom.length < o + 64) return null;
  const dv = new DataView(rom.buffer, rom.byteOffset + o, 64);
  if (dv.getUint32(0, true) !== COOP_MAGIC) return null;
  const l: Record<string, number> = {
    version: dv.getUint16(4, true),
    linkSize: dv.getUint16(6, true),
    mailbox: dv.getUint32(8, true),
  };
  FIELDS.forEach((f, i) => (l[f] = dv.getUint16(12 + i * 2, true)));
  return l as unknown as Layout;
}

export interface Presence {
  valid: boolean;
  area: number;
  room: number;
  x: number;
  y: number;
  camX: number;
  camY: number;
}

/** A game's mailbox, by the layout in its ROM. */
export class Mailbox {
  readonly layout: Layout;
  private game: Game;

  constructor(game: Game, layout: Layout) {
    this.game = game;
    this.layout = layout;
  }

  static of(game: Game): Mailbox {
    const l = readLayout(game.region(8));
    if (!l) throw new Error("This ROM has no co-op module.");
    return new Mailbox(game, l);
  }

  get ready(): boolean {
    return this.game.read32(this.layout.mailbox) === COOP_MAGIC;
  }

  get frame(): number {
    return this.game.read32(this.layout.mailbox + this.layout.offFrame);
  }

  get options(): number {
    return this.game.read16(this.layout.mailbox + this.layout.offOptions);
  }
  set options(v: number) {
    this.game.write16(this.layout.mailbox + this.layout.offOptions, v);
  }

  setPartnerPalettes(body: number, alt: number): void {
    // palBody and palAlt follow options in the struct.
    this.game.write8(this.layout.mailbox + this.layout.offOptions + 2, body);
    this.game.write8(this.layout.mailbox + this.layout.offOptions + 3, alt);
  }

  get partnerOamCount(): number {
    return this.game.read16(this.layout.mailbox + this.layout.offPartnerOamCount);
  }

  /** This player's presence, as raw bytes: what goes on the wire. */
  readSelf(): Uint8Array {
    return this.game.readBytes(this.layout.mailbox + this.layout.offSelf, this.layout.samusSize);
  }

  writePartner(bytes: Uint8Array): void {
    this.game.writeBytes(this.layout.mailbox + this.layout.offPartner, bytes.subarray(0, this.layout.samusSize));
  }

  clearPartner(): void {
    this.game.write8(this.layout.mailbox + this.layout.offPartner + this.layout.offValid, 0);
  }

  /** Decodes the fields of a presence that the host cares about. */
  presence(bytes: Uint8Array): Presence {
    const l = this.layout;
    const u16 = (o: number) => bytes[o] | (bytes[o + 1] << 8);
    return {
      valid: bytes[l.offValid] !== 0,
      area: bytes[l.offArea],
      room: bytes[l.offRoom],
      x: u16(l.offDataX),
      y: u16(l.offDataY),
      camX: u16(l.offCamX),
      camY: u16(l.offCamY),
    };
  }

  /** Recolours a presence's palette in place: the partner's own suit colour. */
  tint(bytes: Uint8Array, hueShift: number): void {
    const o = this.layout.offPalette;
    for (let i = 0; i < 32; i++) {
      const c = bytes[o + i * 2] | (bytes[o + i * 2 + 1] << 8);
      const t = shiftHue(c, hueShift);
      bytes[o + i * 2] = t & 0xff;
      bytes[o + i * 2 + 1] = t >> 8;
    }
  }
}

/** Rotates a GBA BGR555 colour's hue by `deg` degrees; keeps index 0 (transparent) as is. */
export function shiftHue(c: number, deg: number): number {
  if (deg === 0) return c;
  let r = (c & 31) / 31, g = ((c >> 5) & 31) / 31, b = ((c >> 10) & 31) / 31;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  h = (h * 60 + deg + 360) % 360;
  const s = max ? d / max : 0, v = max;
  const C = v * s, X = C * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - C;
  [r, g, b] = h < 60 ? [C, X, 0] : h < 120 ? [X, C, 0] : h < 180 ? [0, C, X] : h < 240 ? [0, X, C] : h < 300 ? [X, 0, C] : [C, 0, X];
  const q = (x: number) => Math.round((x + m) * 31) & 31;
  return q(r) | (q(g) << 5) | (q(b) << 10) | (c & 0x8000);
}
