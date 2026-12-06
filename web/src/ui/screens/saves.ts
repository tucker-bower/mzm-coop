// The saves screen (ui/screens/README.md): each save this browser keeps (D39), to download
// as a file or replace from one (D41, play/saves.ts).
import type { App, Screen } from "../app.ts";
import type { Surface } from "../surface.ts";
import type { Action } from "../input.ts";
import { List, type Item } from "../widgets.ts";
import { title } from "./common.ts";

/** Returns the chosen save's index, or -1 for back. `kept[i]`: save i exists. */
export class SavesScreen implements Screen<number> {
  private list: List;

  constructor(labels: string[], kept: boolean[]) {
    const items: Item[] = labels.map((label, i) => ({
      label,
      value: kept[i] ? "Saved" : "Empty",
      fixed: true,
      help: kept[i] ? "Download it as a .sav file, or replace it with one." : "Nothing saved yet. You can load a .sav file into it.",
    }));
    items.push({ label: "Back", help: "Saves are written to this browser as you play." });
    this.list = new List(items, 120, 70, 240, items.length);
  }

  update(app: App, actions: Action[]): number | undefined {
    const ev = this.list.update(app, actions);
    if (ev?.kind === "back") return -1;
    if (ev?.kind === "ok") return ev.index === this.list.items.length - 1 ? -1 : ev.index;
    return undefined;
  }

  draw(app: App, s: Surface): void {
    title(app, s, "YOUR SAVES");
    this.list.draw(app, s);
    const help = this.list.focused?.help;
    if (help) s.textCentered(help, s.w / 2, 237, "normal");
  }
}
