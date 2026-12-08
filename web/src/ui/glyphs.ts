// Simple native-pixel button & keycap symbols drawn directly on Surface (#42).
// Zero external image assets; matches MZM's crisp dark-navy/cyan pixel UI.
// Adapts automatically to Xbox (default), PlayStation, Nintendo Switch, and Keyboard.
import type { RGB, Surface } from "./surface.ts";
import type { PromptDevice } from "./input.ts";

export type PromptAction = "ok" | "back" | "manage" | "pageL" | "pageR" | "page" | "step" | "nav";

/** Compact 5-row micro pixel font for labels inside 11 px tall icons & keycaps. */
const MINI: Record<string, string[]> = {
  A: [".#.", "#.#", "###", "#.#", "#.#"],
  B: ["##.", "#.#", "##.", "#.#", "##."],
  C: [".##", "#..", "#..", "#..", ".##"],
  E: ["###", "#..", "##.", "#..", "###"],
  L: ["#..", "#..", "#..", "#..", "###"],
  M: ["#...#", "##.##", "#.#.#", "#...#", "#...#"],
  N: ["#..#", "##.#", "#.##", "#..#", "#..#"],
  Q: [".##.", "#..#", "#..#", "#.##", ".###"],
  R: ["##.", "#.#", "##.", "#.#", "#.#"],
  S: [".##", "#..", ".#.", "..#", "##."],
  T: ["###", ".#.", ".#.", ".#.", ".#."],
  X: ["#.#", "#.#", ".#.", "#.#", "#.#"],
  Y: ["#.#", "#.#", ".#.", ".#.", ".#."],
  "1": [".#.", "##.", ".#.", ".#.", "###"],
  "◀": ["..#", ".##", "###", ".##", "..#"],
  "▶": ["#..", "##.", "###", "##.", "#.."],
  "↑": ["..#..", ".###.", "#.#.#", "..#..", "..#.."],
  "↓": ["..#..", "..#..", "#.#.#", ".###.", "..#.."],
};

/** 5x5 PlayStation geometric symbols. */
const PS_SYM: Record<"cross" | "circle" | "square" | "triangle", string[]> = {
  cross:    ["#...#", ".#.#.", "..#..", ".#.#.", "#...#"],
  circle:   [".###.", "#...#", "#...#", "#...#", ".###."],
  square:   ["#####", "#...#", "#...#", "#...#", "#####"],
  triangle: ["..#..", ".#.#.", ".#.#.", "#...#", "#####"],
};

const BORDER: RGB = [10, 16, 36];
const WHITE: RGB = [248, 250, 255];
const KEY_BG: RGB = [26, 50, 96];
const KEY_EDGE: RGB = [96, 176, 232];
const KEY_SHADE: RGB = [12, 24, 52];
const BUMPER_BG: RGB = [34, 68, 114];
const BUMPER_EDGE: RGB = [120, 200, 240];
const DPAD_BG: RGB = [32, 48, 82];
const DPAD_HI: RGB = [120, 232, 255];

function drawBits(s: Surface, bits: string[], x: number, y: number, c: RGB): void {
  for (let row = 0; row < bits.length; row++) {
    const line = bits[row];
    for (let col = 0; col < line.length; col++) {
      if (line[col] === "#") s.fill(x + col, y + row, 1, 1, c);
    }
  }
}

function miniWidth(text: string): number {
  let w = 0;
  for (const ch of text) {
    const g = MINI[ch];
    w += (g ? g[0].length : 3) + 1;
  }
  return Math.max(0, w - 1);
}

function drawMini(s: Surface, text: string, x: number, y: number, c: RGB = WHITE): void {
  let cx = x;
  for (const ch of text) {
    const g = MINI[ch];
    if (g) {
      drawBits(s, g, cx, y, c);
      cx += g[0].length + 1;
    } else cx += 3;
  }
}

/** 11x11 rounded pixel circle button with a centered 5x5 or 3x5 symbol. */
function drawCircleBtn(s: Surface, x: number, y: number, fill: RGB, rim: RGB, sym: string[], fg: RGB = WHITE): void {
  // 11x11 circle mask: rows 0 & 10 width 5, rows 1 & 9 width 7, rows 2 & 8 width 9, rows 3..7 width 11
  const spans = [3, 2, 1, 0, 0, 0, 0, 0, 1, 2, 3];
  for (let r = 0; r < 11; r++) {
    const pad = spans[r], w = 11 - pad * 2;
    s.fill(x + pad, y + r, w, 1, BORDER);
  }
  for (let r = 1; r < 10; r++) {
    const pad = spans[r] + (r === 1 || r === 9 ? 0 : 1);
    const w = 11 - pad * 2;
    s.fill(x + pad, y + r, w, 1, r === 1 ? rim : fill);
  }
  const sw = sym[0].length, sh = sym.length;
  drawBits(s, sym, x + Math.floor((11 - sw) / 2), y + Math.floor((11 - sh) / 2), fg);
}

/** Rounded shoulder bumper pill (e.g. LB, RB, L1, R1, L, R). */
function drawBumper(s: Surface, x: number, y: number, label: string): number {
  const tw = miniWidth(label);
  const w = Math.max(13, tw + 6);
  s.fill(x + 2, y, w - 4, 1, BUMPER_EDGE);
  s.fill(x + 1, y + 1, w - 2, 1, BUMPER_EDGE);
  s.fill(x, y + 2, w, 7, BUMPER_EDGE);
  s.fill(x + 1, y + 9, w - 2, 1, BORDER);
  s.fill(x + 2, y + 10, w - 4, 1, BORDER);
  s.fill(x + 2, y + 1, w - 4, 1, BUMPER_BG);
  s.fill(x + 1, y + 2, w - 2, 7, BUMPER_BG);
  drawMini(s, label, x + Math.floor((w - tw) / 2), y + 3, WHITE);
  return w;
}

/** Beveled pixel keyboard keycap (11 px tall). */
function drawKeycap(s: Surface, x: number, y: number, label: string): number {
  const tw = miniWidth(label);
  const w = Math.max(11, tw + 6);
  s.fill(x + 1, y, w - 2, 1, KEY_EDGE);
  s.fill(x, y + 1, 1, 8, KEY_EDGE);
  s.fill(x + w - 1, y + 1, 1, 8, KEY_EDGE);
  s.fill(x + 1, y + 9, w - 2, 1, KEY_SHADE);
  s.fill(x + 1, y + 10, w - 2, 1, BORDER);
  s.fill(x + 1, y + 1, w - 2, 8, KEY_BG);
  drawMini(s, label, x + Math.floor((w - tw) / 2), y + 3, WHITE);
  return w;
}

/** 11x11 pixel D-pad; highlights vertical ("nav") or horizontal ("step") arms. */
function drawDpad(s: Surface, x: number, y: number, axis: "nav" | "step"): number {
  s.fill(x + 3, y, 5, 11, BORDER);
  s.fill(x, y + 3, 11, 5, BORDER);
  s.fill(x + 4, y + 1, 3, 9, axis === "nav" ? DPAD_HI : DPAD_BG);
  s.fill(x + 1, y + 4, 9, 3, axis === "step" ? DPAD_HI : DPAD_BG);
  s.fill(x + 4, y + 4, 3, 3, KEY_BG);
  return 11;
}

const keycapW = (label: string) => Math.max(11, miniWidth(label) + 6);
const bumperW = (label: string) => Math.max(13, miniWidth(label) + 6);

/** Width in surface pixels of a semantic action glyph on `device`. */
export function glyphWidth(action: PromptAction, device: PromptDevice): number {
  if (action === "page") return glyphWidth("pageL", device) + 2 + glyphWidth("pageR", device);
  if (device === "keyboard") {
    switch (action) {
      case "ok": return keycapW("ENTER");
      case "back": return keycapW("ESC");
      case "manage": return keycapW("M");
      case "pageL": return keycapW("Q");
      case "pageR": return keycapW("E");
      case "step": return keycapW("◀") + 2 + keycapW("▶");
      case "nav": return keycapW("↑") + 2 + keycapW("↓");
    }
  }
  if (action === "pageL" || action === "pageR") {
    const lbl = device === "playstation" ? (action === "pageL" ? "L1" : "R1")
      : device === "nintendo" ? (action === "pageL" ? "L" : "R")
      : (action === "pageL" ? "LB" : "RB");
    return bumperW(lbl);
  }
  return 11;
}

/** Draws a semantic action glyph at `(x, y)` (11 px tall) and returns its width. */
export function drawGlyph(s: Surface, action: PromptAction, device: PromptDevice, x: number, y: number): number {
  if (action === "page") {
    const w1 = drawGlyph(s, "pageL", device, x, y);
    const w2 = drawGlyph(s, "pageR", device, x + w1 + 2, y);
    return w1 + 2 + w2;
  }
  if (device === "keyboard") {
    switch (action) {
      case "ok": return drawKeycap(s, x, y, "ENTER");
      case "back": return drawKeycap(s, x, y, "ESC");
      case "manage": return drawKeycap(s, x, y, "M");
      case "pageL": return drawKeycap(s, x, y, "Q");
      case "pageR": return drawKeycap(s, x, y, "E");
      case "step": {
        const w1 = drawKeycap(s, x, y, "◀");
        return w1 + 2 + drawKeycap(s, x + w1 + 2, y, "▶");
      }
      case "nav": {
        const w1 = drawKeycap(s, x, y, "↑");
        return w1 + 2 + drawKeycap(s, x + w1 + 2, y, "↓");
      }
    }
  }
  if (action === "step" || action === "nav") return drawDpad(s, x, y, action);
  if (action === "pageL" || action === "pageR") {
    const lbl = device === "playstation" ? (action === "pageL" ? "L1" : "R1")
      : device === "nintendo" ? (action === "pageL" ? "L" : "R")
      : (action === "pageL" ? "LB" : "RB");
    return drawBumper(s, x, y, lbl);
  }
  if (device === "playstation") {
    if (action === "ok") drawCircleBtn(s, x, y, [46, 118, 214], [96, 176, 255], PS_SYM.cross);
    else if (action === "back") drawCircleBtn(s, x, y, [202, 58, 72], [248, 128, 136], PS_SYM.circle);
    else drawCircleBtn(s, x, y, [186, 82, 160], [236, 144, 212], PS_SYM.square);
    return 11;
  }
  if (device === "nintendo") {
    // Switch OS layout: right A = Confirm, bottom B = Cancel, left Y = Manage.
    if (action === "ok") drawCircleBtn(s, x, y, [52, 66, 98], [248, 216, 96], MINI.A, [255, 240, 140]);
    else if (action === "back") drawCircleBtn(s, x, y, [52, 66, 98], [160, 184, 216], MINI.B);
    else drawCircleBtn(s, x, y, [52, 66, 98], [160, 184, 216], MINI.Y);
    return 11;
  }
  // Xbox (default fallback): green A, red B, blue X.
  if (action === "ok") drawCircleBtn(s, x, y, [42, 168, 76], [104, 224, 136], MINI.A);
  else if (action === "back") drawCircleBtn(s, x, y, [208, 60, 60], [248, 128, 120], MINI.B);
  else drawCircleBtn(s, x, y, [50, 128, 224], [116, 184, 255], MINI.X);
  return 11;
}
