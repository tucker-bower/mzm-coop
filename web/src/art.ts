// The game's own art, made from the player's ROM in their browser (D9): the font, the
// title logo and the title screen's space backdrop. Nothing here is shipped: it is read
// or rendered from the ROM each time the page starts, and never leaves the device.
import { type Core, type Game, Key, SCREEN_W, SCREEN_H } from "./core.ts";
import { gMainGameMode, GM_TITLE, sCharactersGfx, sCharacterWidths } from "./generated/game.ts";

/** The text font: 4bpp tiles, glyph c's top half at tile c and its bottom at c + 32. */
const FONT_GFX = sCharactersGfx - 0x08000000;
const FONT_WIDTHS = sCharacterWidths - 0x08000000;
const FONT_CHARS = 0x200;

/** charmap.txt in the decompilation: the characters we draw. */
function charCode(ch: string): number {
  const c = ch.charCodeAt(0);
  if (ch === " ") return 0x40;
  if (c >= 0x21 && c <= 0x3f) {
    const map: Record<string, number> = { "!": 0x41, '"': 0x42, "#": 0x43, $: 0x44, "%": 0x45, "&": 0x46, "'": 0x47,
      "(": 0x48, ")": 0x49, "*": 0x4a, "+": 0x4b, ",": 0x4c, "-": 0x4d, ".": 0x4e, "/": 0x4f, ":": 0x5a, ";": 0x5b,
      "=": 0x5d, "?": 0x5f };
    if (ch >= "0" && ch <= "9") return 0x50 + (c - 48);
    return map[ch] ?? 0x5f;
  }
  if (ch >= "A" && ch <= "Z") return 0x81 + (c - 65);
  if (ch >= "a" && ch <= "z") return 0xc1 + (c - 97);
  const more: Record<string, number> = { "[": 0x9b, "]": 0x9d, "{": 0xdb, "|": 0xdc, "}": 0xdd };
  return more[ch] ?? 0x5f;
}

/** The font has no arrows, so these are drawn in its style: outline 1, fill 4. */
const ARROW_RIGHT = [
  "1100000",
  "1411000",
  "1444110",
  "1444441",
  "1444110",
  "1411000",
  "1100000",
];
function arrowGlyph(rows: string[], rotate: number): Glyph {
  const pixels = new Uint8Array(8 * 16);
  const n = rows.length;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    // rotate: 0 right, 1 down, 2 left, 3 up.
    const [sx, sy] = [[x, y], [y, n - 1 - x], [n - 1 - x, y], [n - 1 - y, x]][rotate];
    pixels[(4 + y) * 8 + x] = Number(rows[sy][sx]);
  }
  return { width: 8, pixels, cols: 8 };
}
const ARROWS: Record<string, Glyph> = {
  "▶": arrowGlyph(ARROW_RIGHT, 0),
  "▼": arrowGlyph(ARROW_RIGHT, 1),
  "◀": arrowGlyph(ARROW_RIGHT, 2),
  "▲": arrowGlyph(ARROW_RIGHT, 3),
};

export interface Glyph {
  width: number;
  /** 16 rows of pixel values 0-15, `cols` wide. */
  pixels: Uint8Array;
  cols: number;
}

export class Font {
  private glyphs = new Map<number, Glyph>();
  private rom: Uint8Array;
  readonly height = 16;

  constructor(rom: Uint8Array) {
    this.rom = rom;
  }

  /** A pixel of the font's 4bpp sheet: tile t, x, y. */
  private px(tile: number, x: number, y: number): number {
    const b = this.rom[FONT_GFX + tile * 32 + y * 4 + (x >> 1)];
    return x & 1 ? b >> 4 : b & 15;
  }

  glyph(ch: string): Glyph {
    const drawn = ARROWS[ch];
    if (drawn) return drawn;
    const code = charCode(ch);
    let g = this.glyphs.get(code);
    if (g) return g;
    let width = code < FONT_CHARS ? this.rom[FONT_WIDTHS + code] : 8;
    if (!width || width > 16) width = 8;
    const cols = width > 8 ? 16 : 8;
    const pixels = new Uint8Array(cols * 16);
    for (let half = 0; half < 2; half++) {
      for (let tx = 0; tx < cols / 8; tx++) {
        const tile = code + tx + half * 32;
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
          pixels[(half * 8 + y) * cols + tx * 8 + x] = this.px(tile, x, y);
        }
      }
    }
    g = { width: ch === " " ? 4 : width, pixels, cols };
    this.glyphs.set(code, g);
    return g;
  }

  measure(text: string): number {
    let w = 0;
    for (const ch of text) w += this.glyph(ch).width;
    return w;
  }
}

/** An RGBA image. */
export interface Image {
  w: number;
  h: number;
  data: Uint8ClampedArray;
}

export interface Art {
  font: Font;
  /** METROID / ZERO MISSION, cut from the title screen, black made transparent. */
  logo: Image;
}

/** Runs a game until its main mode is `mode`, mashing nothing. */
function runUntilMode(g: Game, mode: number, limit: number, keys = 0): boolean {
  for (let i = 0; i < limit; i++) {
    if (g.read16(gMainGameMode) === mode) return true;
    g.runFrame(i % 16 < 2 ? keys : 0);
  }
  return false;
}

function crop(src: Uint8Array, x0: number, y0: number, w: number, h: number): Image {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = ((y0 + y) * SCREEN_W + x0 + x) * 4, d = (y * w + x) * 4;
    const r = src[s], g = src[s + 1], b = src[s + 2];
    data[d] = r; data[d + 1] = g; data[d + 2] = b;
    data[d + 3] = r + g + b < 24 ? 0 : 255;
  }
  return { w, h, data };
}

/** The bounding box of non-black pixels in rows y0..y1. */
function bbox(src: Uint8Array, y0: number, y1: number): [number, number, number, number] {
  let minX = SCREEN_W, maxX = -1, minY = y1, maxY = y0 - 1;
  for (let y = y0; y < y1; y++) for (let x = 0; x < SCREEN_W; x++) {
    const s = (y * SCREEN_W + x) * 4;
    if (src[s] + src[s + 1] + src[s + 2] >= 24) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return [minX, minY, maxX - minX + 1, maxY - minY + 1];
}

/** Makes the art from a retail ROM (the unpatched one is fine). Takes about a tenth of a second. */
export function makeArt(core: Core, rom: Uint8Array): Art {
  const font = new Font(rom);
  const g = core.newGame(rom);
  try {
    runUntilMode(g, 1, 120);
    // Skip the intro to the title screen, and let the logo settle.
    runUntilMode(g, 2, 600, Key.Start);
    for (let i = 0; i < 240; i++) g.runFrame(0);
    for (let k = 0; k < 6; k++) g.enableLayer(k, k === 1);
    g.runFrame(0);
    const v = g.video();
    // The logo is the top of BG1; "PRESS START" and the copyright are below row 100.
    const [x, y, w, h] = bbox(v, 0, 100);
    const logo = crop(v, x, y, w, h);
    return { font, logo };
  } finally {
    g.destroy();
  }
}

/** The title screen, running: the menus' live backdrop, with the title theme playing. */
export class TitleBackdrop {
  readonly game: Game;

  constructor(core: Core, rom: Uint8Array) {
    this.game = core.newGame(rom);
    runUntilMode(this.game, 1, 120);
    runUntilMode(this.game, 2, 600, Key.Start);
    // Only the space and the ground (BG3) and the sparkles (sprites).
    for (let k = 0; k < 6; k++) this.game.enableLayer(k, k === 3 || k === 4);
  }

  /** Steps the title screen one frame. It never leaves it: no keys are pressed. */
  step(): void {
    this.game.runFrame(0);
    // The title screen goes back to the intro after a while; bring it round again.
    if (this.game.read16(gMainGameMode) !== GM_TITLE) runUntilMode(this.game, 2, 600, Key.Start);
  }

  video(): Uint8Array {
    return this.game.video();
  }
}

export { SCREEN_W, SCREEN_H };
