// The message screen (ui/screens/README.md).
import type { App, Screen } from "../app.ts";
import type { Surface } from "../surface.ts";
import type { Action } from "../input.ts";
import { List, prompts, wrap } from "../widgets.ts";
import { title } from "./common.ts";

/** A message with one or two choices. */
export class MessageScreen implements Screen<number> {
  private lines: string[];
  private list: List;
  private heading: string;

  constructor(heading: string, message: string, choices: string[] = ["OK"]) {
    this.heading = heading;
    this.lines = message.split("\n");
    this.list = new List(choices.map((c) => ({ label: c })), 180, 170, 120, choices.length);
  }

  update(app: App, actions: Action[]): number | undefined {
    const ev = this.list.update(app, actions);
    if (ev?.kind === "ok") return ev.index;
    if (ev?.kind === "back") return -1;
    return undefined;
  }

  draw(app: App, s: Surface): void {
    title(app, s, this.heading);
    const lines = this.lines.flatMap((l) => wrap(s, l, 380));
    s.panel(40, 50, 400, Math.max(40, lines.length * 16 + 16));
    lines.forEach((l, i) => s.textCentered(l, s.w / 2, 58 + i * 16));
    // Below the message; a long list moves up, clear of the toasts at the bottom.
    const below = 50 + Math.max(40, lines.length * 16 + 16) + 12;
    this.list.y = Math.max(below, Math.min(168, s.h - 40 - this.list.items.length * this.list.row));
    this.list.draw(app, s);
    prompts(s, app.input.promptDevice, [["ok", "Confirm"], ["back", "Cancel"]]);
  }
}
