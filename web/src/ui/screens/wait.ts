// The wait screen (ui/screens/README.md).
import type { App, Screen } from "../app.ts";
import type { Surface } from "../surface.ts";
import type { Action } from "../input.ts";
import { List, prompts, wrap, type Item } from "../widgets.ts";
import { title } from "./common.ts";

/** A screen that shows progress while something runs, and can be cancelled. */
export class WaitScreen implements Screen<"cancel" | "done"> {
  /** Set from outside (when the thing waited for happens) to leave the screen. */
  force: "cancel" | "done" | undefined;
  heading: string;
  status: string;
  big: string | null;
  /** Optional concise World summary line shown below status (Host Lobby / Join Wait). */
  subtitle: string | null = null;
  private list!: List;
  extra: Item[] = [];
  onPick: (id: string) => void = () => {};

  constructor(heading: string, status: string, big: string | null = null, extra: Item[] = []) {
    this.heading = heading;
    this.status = status;
    this.big = big;
    this.extra = extra;
    this.setItems(extra);
  }

  setItems(extra: Item[], cancelLabel = "Cancel"): void {
    this.extra = extra;
    this.list = new List([...extra, { label: cancelLabel, id: "cancel" }], 170, 170, 140, extra.length + 1);
  }

  update(app: App, actions: Action[]): "cancel" | "done" | undefined {
    if (this.force) return this.force;
    const ev = this.list.update(app, actions);
    if (ev?.kind === "back") return "cancel";
    if (ev?.kind === "ok") {
      const id = this.list.items[ev.index].id!;
      if (id === "cancel") return "cancel";
      this.onPick(id);
    }
    return undefined;
  }

  draw(app: App, s: Surface): void {
    title(app, s, this.heading);
    if (this.big) {
      s.panel(140, 50, 200, 50);
      s.textCentered(this.big, s.w / 2, 59, "hot", 2);
    }
    const dots = ".".repeat(Math.floor(app.t / 20) % 4);
    wrap(s, this.status + dots, 420).forEach((l, i) => s.textCentered(l, s.w / 2, 106 + i * 16));
    if (this.subtitle) {
      const subLines = wrap(s, this.subtitle, 430).slice(0, 2);
      subLines.forEach((l, i) => s.textCentered(l, s.w / 2, 134 + i * 15, "title"));
    }
    this.list.y = 172;
    this.list.draw(app, s);
    prompts(s, app.input.promptDevice, [["ok", "Confirm"], ["back", "Cancel"]]);
  }
}
