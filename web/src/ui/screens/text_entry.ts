// The text entry screen (ui/screens/README.md).
import type { App, Screen } from "../app.ts";
import type { Surface } from "../surface.ts";
import type { Action } from "../input.ts";
import { prompts } from "../widgets.ts";
import { title } from "./common.ts";

const GRID = ["ABCDEFGHIJ", "KLMNOPQRST", "UVWXYZ0123", "456789-.!?"];

/** Types a short text: with the keyboard, or by picking letters with a controller. */
export class TextEntry implements Screen<string | null> {
  private text: string;
  private gx = 0;
  private gy = 0;
  private heading: string;
  private max: number;
  private upper: boolean;

  constructor(heading: string, initial: string, max: number, upper = true) {
    this.heading = heading;
    this.text = initial;
    this.max = max;
    this.upper = upper;
  }

  update(app: App, actions: Action[]): string | null | undefined {
    app.input.textMode = true;
    for (const ch of app.input.typed.splice(0)) {
      if (ch === "\n" && this.text) {
        app.input.textMode = false;
        return this.text;
      }
      if (ch === "\b") this.text = this.text.slice(0, -1);
      else if (this.text.length < this.max && /^[\w .!?-]$/.test(ch)) this.text += this.upper ? ch.toUpperCase() : ch;
    }
    for (const a of actions) {
      if (a === "back") {
        app.input.textMode = false;
        return null;
      }
      if (a === "up") this.gy = (this.gy + GRID.length - 1) % GRID.length;
      if (a === "down") this.gy = (this.gy + 1) % GRID.length;
      if (a === "left") this.gx = (this.gx + 9) % 10;
      if (a === "right") this.gx = (this.gx + 1) % 10;
      if (a === "ok" && this.text.length < this.max) this.text += GRID[this.gy][this.gx];
      if (a === "pageL") this.text = this.text.slice(0, -1);
      if (a === "pageR" && this.text) {
        app.input.textMode = false;
        return this.text;
      }
    }
    return undefined;
  }

  draw(app: App, s: Surface): void {
    title(app, s, this.heading);
    s.panel(120, 50, 240, 30);
    const tw = s.textWidth(this.text) + 8;
    const tx = Math.round(s.w / 2 - tw / 2);
    s.text(this.text, tx, 57, "hot");
    if (app.t % 40 < 20) s.fill(tx + tw - 7, 70, 6, 2, [248, 200, 64]);
    s.panel(120, 92, 240, 4 * 20 + 10, false);
    GRID.forEach((row, y) => [...row].forEach((ch, x) => {
      const px = 134 + x * 22, py = 98 + y * 20;
      if (x === this.gx && y === this.gy) s.fill(px - 4, py, 18, 18, [28, 52, 110]);
      s.text(ch, px, py + 1, x === this.gx && y === this.gy ? "hot" : "normal");
    }));
    s.textCentered("Type, or pick letters on the grid.", s.w / 2, 196, "dim");
    prompts(s, app.input.promptDevice, [["pageL", "Delete"], ["pageR", "Done"], ["back", "Cancel"]]);
  }
}

// ---------------------------------------------------------------- messages and help
