// Select World screen (#42, D73): choose New game or an existing World Save, import a .sav or a backup,
// or press Manage on an existing save to export .sav, download spoiler log, rename, or delete.
import type { App, Screen } from "../app.ts";
import type { Surface } from "../surface.ts";
import type { Action } from "../input.ts";
import { List, helpBar, prompts, type Item } from "../widgets.ts";
import { worldBadge, type WorldSave } from "../../play/worlds.ts";
import { worldRulesSummary } from "../../settings.ts";
import { title } from "./common.ts";

export type SelectWorldResult =
  | { kind: "new" }
  | { kind: "pick"; world: WorldSave }
  | { kind: "manage"; world: WorldSave }
  | { kind: "import" }
  | { kind: "back" };

export class SelectWorldScreen implements Screen<SelectWorldResult> {
  private heading: string;
  private worlds: WorldSave[];
  private list: List;

  constructor(heading: string, worlds: WorldSave[], srams: Map<string, Uint8Array>) {
    this.heading = heading;
    this.worlds = worlds;
    const items: Item[] = [
      { label: "+ New game", id: "new", ink: "good", help: "Start a fresh world (Standard or Randomizer) with its own World settings and save." },
      ...worlds.map((w) => ({
        label: w.name,
        value: worldBadge(w, srams.get(w.id)),
        id: `w:${w.id}`,
        help: `${worldRulesSummary(w.worldSettings)}${w.rando ? `, Seed ${w.rando.seed}` : ""}.`,
      })),
      { label: "Import save or backup", id: "import", help: "Make a world from a Zero Mission .sav file, or bring back the worlds in a backup (Settings, Saves)." },
      { label: "Back", id: "back", help: "Return to the previous screen." },
    ];
    this.list = new List(items, 40, 56, 400, 8);
  }

  private focusedWorld(): WorldSave | undefined {
    const id = this.list.focused?.id;
    return id?.startsWith("w:") ? this.worlds.find((w) => w.id === id.slice(2)) : undefined;
  }

  update(app: App, actions: Action[]): SelectWorldResult | undefined {
    for (const a of actions) {
      if (a === "manage") {
        const w = this.focusedWorld();
        if (w) return { kind: "manage", world: w };
      }
    }
    const ev = this.list.update(app, actions);
    if (!ev) return undefined;
    if (ev.kind === "back") return { kind: "back" };
    if (ev.kind === "ok") {
      const id = this.list.items[ev.index].id;
      if (id === "new") return { kind: "new" };
      if (id === "import") return { kind: "import" };
      if (id === "back") return { kind: "back" };
      const w = this.focusedWorld();
      if (w) return { kind: "pick", world: w };
    }
    return undefined;
  }

  draw(app: App, s: Surface): void {
    title(app, s, this.heading);
    this.list.draw(app, s);
    helpBar(s, this.list.focused?.help, 212);
    const bar: [import("../glyphs.ts").PromptAction, string][] = [["ok", "Confirm"]];
    if (this.focusedWorld()) bar.push(["manage", "Manage"]);
    bar.push(["back", "Cancel"]);
    prompts(s, app.input.promptDevice, bar);
  }
}
