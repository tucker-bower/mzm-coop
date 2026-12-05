// A pixel surface the menus draw on: 480x270, shown at a whole multiple (like SOTN Co-op's
// launcher). Text is drawn with the game's own font (art.ts), windows in the game's colours.
import type { Font, Image } from "../art.ts";

export type RGB = [number, number, number];

/** Text styles: the colours a glyph's pixel values 1-3 take. */
export const Ink = {
  normal: [[248, 248, 248], [152, 176, 232], [40, 56, 112]],
  dim: [[136, 144, 168], [88, 96, 128], [32, 40, 72]],
  hot: [[255, 232, 96], [240, 152, 40], [104, 48, 16]],
  good: [[136, 248, 136], [64, 184, 96], [16, 72, 40]],
  bad: [[255, 128, 112], [200, 64, 56], [80, 16, 16]],
  title: [[120, 232, 255], [48, 144, 232], [16, 48, 120]],
} as const satisfies Record<string, RGB[]>;
export type InkName = keyof typeof Ink;

/** The game's HUD and menus are navy with cyan edges; ours follow. */
export const Theme = {
  panel: [10, 18, 44] as RGB,
  panelHi: [18, 34, 82] as RGB,
  edge: [56, 176, 232] as RGB,
  edgeDim: [32, 80, 128] as RGB,
  cursor: [255, 200, 64] as RGB,
  shade: [0, 0, 0] as RGB,
};

export class Surface {
  readonly w: number;
  readonly h: number;
  readonly image: ImageData;
  private px: Uint32Array;
  font: Font;

  constructor(w: number, h: number, font: Font) {
    this.w = w;
    this.h = h;
    this.font = font;
    this.image = new ImageData(w, h);
    this.px = new Uint32Array(this.image.data.buffer);
  }

  private static pack(c: RGB, a = 255): number {
    return ((a << 24) | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0;
  }

  clear(c: RGB = [0, 0, 0]): void {
    this.px.fill(Surface.pack(c));
  }

  fill(x: number, y: number, w: number, h: number, c: RGB, alpha = 1): void {
    const x0 = Math.max(0, x | 0), y0 = Math.max(0, y | 0);
    const x1 = Math.min(this.w, (x + w) | 0), y1 = Math.min(this.h, (y + h) | 0);
    if (alpha >= 1) {
      const v = Surface.pack(c);
      for (let yy = y0; yy < y1; yy++) this.px.fill(v, yy * this.w + x0, yy * this.w + x1);
      return;
    }
    const d = this.image.data;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
      const o = (yy * this.w + xx) * 4;
      d[o] += (c[0] - d[o]) * alpha;
      d[o + 1] += (c[1] - d[o + 1]) * alpha;
      d[o + 2] += (c[2] - d[o + 2]) * alpha;
    }
  }

  /** Draws an RGBA image (alpha 0 is skipped), at a whole-number scale. */
  blit(img: Image, x: number, y: number, scale = 1): void {
    for (let sy = 0; sy < img.h * scale; sy++) {
      const ty = y + sy;
      if (ty < 0 || ty >= this.h) continue;
      for (let sx = 0; sx < img.w * scale; sx++) {
        const tx = x + sx;
        if (tx < 0 || tx >= this.w) continue;
        const s = (((sy / scale) | 0) * img.w + ((sx / scale) | 0)) * 4;
        if (img.data[s + 3] === 0) continue;
        this.px[ty * this.w + tx] = ((255 << 24) | (img.data[s + 2] << 16) | (img.data[s + 1] << 8) | img.data[s]) >>> 0;
      }
    }
  }

  /** Draws a 240x160 game picture (alpha not set) scaled to fill w x h, cropping to keep its shape. */
  blitGame(rgba: Uint8Array, x: number, y: number, w: number, h: number, dim = 0): void {
    const sx = 240 / w, sy = 160 / h, s = Math.min(sx, sy);
    const ox = (240 - w * s) / 2, oy = (160 - h * s) / 2;
    const k = 1 - dim;
    for (let yy = 0; yy < h; yy++) {
      const ty = y + yy;
      if (ty < 0 || ty >= this.h) continue;
      const srcY = Math.min(159, (oy + yy * s) | 0);
      for (let xx = 0; xx < w; xx++) {
        const tx = x + xx;
        if (tx < 0 || tx >= this.w) continue;
        const o = (srcY * 240 + Math.min(239, (ox + xx * s) | 0)) * 4;
        this.px[ty * this.w + tx] = ((255 << 24) | ((rgba[o + 2] * k) << 16) | ((rgba[o + 1] * k) << 8) | (rgba[o] * k)) >>> 0;
      }
    }
  }

  /** Text in the game's font. Returns the width drawn. */
  text(str: string, x: number, y: number, ink: InkName = "normal", scale = 1): number {
    const cols = Ink[ink];
    let cx = x;
    for (const ch of str) {
      const g = this.font.glyph(ch);
      for (let gy = 0; gy < 16; gy++) for (let gx = 0; gx < g.cols; gx++) {
        const v = g.pixels[gy * g.cols + gx];
        if (!v) continue;
        const c = cols[Math.min(v, 3) - 1];
        const v32 = ((255 << 24) | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0;
        for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
          const tx = cx + gx * scale + dx, ty = y + gy * scale + dy;
          if (tx >= 0 && tx < this.w && ty >= 0 && ty < this.h) this.px[ty * this.w + tx] = v32;
        }
      }
      cx += g.width * scale;
    }
    return cx - x;
  }

  textWidth(str: string, scale = 1): number {
    return this.font.measure(str) * scale;
  }

  textCentered(str: string, cx: number, y: number, ink: InkName = "normal", scale = 1): void {
    this.text(str, Math.round(cx - this.textWidth(str, scale) / 2), y, ink, scale);
  }

  textRight(str: string, rx: number, y: number, ink: InkName = "normal"): void {
    this.text(str, rx - this.textWidth(str), y, ink);
  }

  /** A window in the style of the game's menus: navy, a cyan edge, cut corners. */
  panel(x: number, y: number, w: number, h: number, focused = true): void {
    const edge = focused ? Theme.edge : Theme.edgeDim;
    this.fill(x + 2, y + 2, w - 4, h - 4, Theme.panel, 0.88);
    this.fill(x + 2, y, w - 4, 1, edge);
    this.fill(x + 2, y + h - 1, w - 4, 1, edge);
    this.fill(x, y + 2, 1, h - 4, edge);
    this.fill(x + w - 1, y + 2, 1, h - 4, edge);
    this.fill(x + 1, y + 1, 1, 1, edge);
    this.fill(x + w - 2, y + 1, 1, 1, edge);
    this.fill(x + 1, y + h - 2, 1, 1, edge);
    this.fill(x + w - 2, y + h - 2, 1, 1, edge);
    // A brighter band across the top, as the game's panels have.
    this.fill(x + 2, y + 1, w - 4, 1, Theme.panelHi);
  }

  /** The pulsing cursor: a bar left of a row. */
  cursor(x: number, y: number, h: number, t: number): void {
    const a = 0.55 + 0.45 * Math.sin(t / 6);
    this.fill(x, y, 3, h, Theme.cursor, a);
    this.fill(x + 3, y + 2, 1, h - 4, Theme.cursor, a * 0.6);
  }
}
