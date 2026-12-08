// The menus' widgets: a list you move through with a controller, the keyboard or the mouse.
import type { Surface, InkName } from "./surface.ts";
import type { Action, PromptDevice } from "./input.ts";
import type { App } from "./app.ts";
import { drawGlyph, glyphWidth, type PromptAction } from "./glyphs.ts";

export interface Item {
  label: string;
  /** Shown right-aligned: a setting's value. */
  value?: string;
  /** Shown under the list while this row is focused. */
  help?: string;
  disabled?: boolean;
  /** A tag such as SOON, drawn dim beside the value. */
  tag?: string;
  ink?: InkName;
  id?: string;
  /** The value isn't changed with left and right (it opens something instead). */
  fixed?: boolean;
}

export type ListEvent =
  | { kind: "ok"; index: number }
  | { kind: "change"; index: number; dir: number }
  | { kind: "back" }
  | { kind: "page"; dir: number };

/** A vertical list in a panel. Rows are 18 pixels; it scrolls when longer than `rows`. */
export class List {
  items: Item[];
  index = 0;
  top = 0;
  x: number;
  y: number;
  w: number;
  rows: number;
  /** Rows that change with left and right (settings) rather than opening something. */
  adjustable = false;
  static readonly ROW = 18;
  /** This list's row height (the main menu's are tighter). */
  row = List.ROW;

  constructor(items: Item[], x: number, y: number, w: number, rows: number) {
    this.items = items;
    this.x = x;
    this.y = y;
    this.w = w;
    this.rows = rows;
    this.skipDisabled(1);
  }

  get focused(): Item | undefined {
    return this.items[this.index];
  }

  private skipDisabled(dir: number): void {
    for (let n = 0; n < this.items.length && this.items[this.index]?.disabled && !this.items[this.index]?.tag; n++) {
      this.index = (this.index + dir + this.items.length) % this.items.length;
    }
  }

  private move(dir: number): void {
    if (!this.items.length) return;
    this.index = (this.index + dir + this.items.length) % this.items.length;
    this.skipDisabled(dir);
    if (this.index < this.top) this.top = this.index;
    if (this.index >= this.top + this.rows) this.top = this.index - this.rows + 1;
  }

  update(app: App, actions: Action[]): ListEvent | undefined {
    const m = app.input.mouse;
    const rowAt = (y: number) => this.top + Math.floor((y - this.y - 4) / this.row);
    if (m.moved && m.x >= this.x && m.x < this.x + this.w) {
      const r = rowAt(m.y);
      if (r >= this.top && r < Math.min(this.items.length, this.top + this.rows) && !this.items[r].disabled) this.index = r;
    }
    if (m.wheel) this.move(m.wheel);
    if (m.clicked && m.x >= this.x && m.x < this.x + this.w) {
      const r = rowAt(m.y);
      if (r === this.index && !this.items[r]?.disabled) {
        app.audio.resume();
        // Clicking a setting's value steps it; clicking its label too.
        return this.adjustable ? { kind: "change", index: r, dir: 1 } : { kind: "ok", index: r };
      }
    }
    for (const a of actions) {
      app.audio.resume();
      if (a === "up") this.move(-1);
      else if (a === "down") this.move(1);
      else if (a === "back") return { kind: "back" };
      else if (a === "pageL" || a === "pageR") return { kind: "page", dir: a === "pageL" ? -1 : 1 };
      else if ((a === "left" || a === "right") && this.adjustable && !this.focused?.disabled) {
        return { kind: "change", index: this.index, dir: a === "left" ? -1 : 1 };
      } else if (a === "ok" && this.focused && !this.focused.disabled) {
        return this.adjustable ? { kind: "change", index: this.index, dir: 1 } : { kind: "ok", index: this.index };
      }
    }
    return undefined;
  }

  draw(app: App, s: Surface, focused = true): void {
    const h = Math.min(this.rows, this.items.length) * this.row + 8;
    s.panel(this.x, this.y, this.w, h, focused);
    for (let r = 0; r < this.rows && this.top + r < this.items.length; r++) {
      const i = this.top + r, it = this.items[i];
      const y = this.y + 4 + r * this.row;
      const sel = i === this.index && focused;
      if (sel) {
        s.fill(this.x + 3, y, this.w - 6, this.row - 1, [28, 52, 110], 0.9);
        s.cursor(this.x + 4, y + 1, this.row - 3, app.t);
      }
      const ink: InkName = it.disabled ? "dim" : sel ? "hot" : it.ink ?? "normal";
      s.text(it.label, this.x + 12, y + 1, ink);
      let rx = this.x + this.w - 10;
      if (it.value !== undefined) {
        const vw = s.textWidth(it.value);
        if (this.adjustable && sel && !it.disabled && !it.fixed) {
          s.text("◀", rx - vw - 12, y + 1, "title");
          s.text("▶", rx + 1, y + 1, "title");
          rx -= 4;
        }
        s.textRight(it.value, rx, y + 1, it.disabled ? "dim" : "normal");
        rx -= vw + 14;
      }
      if (it.tag) s.textRight(it.tag, rx, y + 1, "dim");
    }
    if (this.items.length > this.rows) {
      const bar = h - 8, k = this.rows / this.items.length;
      s.fill(this.x + this.w - 4, this.y + 4 + (this.top / this.items.length) * bar, 2, Math.max(6, bar * k), [56, 176, 232]);
    }
  }
}

/** Word-wraps text to a width, in the game's font. */
export function wrap(s: Surface, text: string, width: number): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const t = line ? line + " " + word : word;
      if (s.textWidth(t) > width && line) {
        lines.push(line);
        line = word;
      } else line = t;
    }
    lines.push(line);
  }
  return lines;
}

/** The help line under a list: a panel with the focused row's help. */
export function helpBar(s: Surface, text: string | undefined, y = 230): void {
  if (!text) return;
  const lines = wrap(s, text, s.w - 48).slice(0, 2);
  s.panel(16, y, s.w - 32, 8 + lines.length * 16, false);
  lines.forEach((l, i) => s.text(l, 24, y + 4 + i * 16, "dim"));
}

/** Live device-aware button prompts along the bottom right (#42). */
export function prompts(s: Surface, device: PromptDevice, pairs: [PromptAction, string][]): void {
  let x = s.w - 10;
  for (let i = pairs.length - 1; i >= 0; i--) {
    const [action, label] = pairs[i];
    x -= s.textWidth(label) + 4;
    s.text(label, x, s.h - 17, "dim");
    const gw = glyphWidth(action, device);
    x -= gw + 4;
    drawGlyph(s, action, device, x, s.h - 15);
    x -= 10;
  }
}

/** Button hints along the bottom, e.g. [["X", "Choose"], ["Z", "Back"]]. */
export function hints(s: Surface, pairs: [string, string][]): void {
  let x = s.w - 12;
  for (let i = pairs.length - 1; i >= 0; i--) {
    const [k, label] = pairs[i];
    x -= s.textWidth(label) + 6;
    s.text(label, x, s.h - 18, "dim");
    const kw = s.textWidth(k);
    x -= kw + 6;
    s.fill(x - 3, s.h - 17, kw + 6, 14, [32, 80, 128]);
    s.text(k, x, s.h - 18, "title");
    x -= 10;
  }
}
