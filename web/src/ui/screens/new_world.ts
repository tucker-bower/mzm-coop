// New World setup screen (#42, D73): Randomizer is prompted and chosen once when creating
// a new game, right before World settings.
import type { App, Screen } from "../app.ts";
import type { Surface } from "../surface.ts";
import type { Action } from "../input.ts";
import { List, helpBar, prompts, type Item } from "../widgets.ts";
import { DEFAULT_SETTINGS, newSeedName, settingsSummary, type Settings as RandoSettings } from "../../rando/fill.ts";
import type { WorldRando } from "../../play/worlds.ts";
import { TextEntry } from "./text_entry.ts";
import { RandoSettingsScreen } from "./rando_settings.ts";
import { title } from "./common.ts";

export interface NewWorldConfig {
  name: string;
  rando: WorldRando | null;
}

export class NewWorldScreen implements Screen<NewWorldConfig | null> {
  private name: string;
  private customName = false;
  private randoOn = false;
  private seed = newSeedName();
  private randoSettings: RandoSettings;
  private retail: boolean;
  private list!: List;
  private child: TextEntry | RandoSettingsScreen | null = null;
  private childKind: "name" | "seed" | "randoOpts" | null = null;

  constructor(defaultName: string, retail: boolean, initialRandoSettings: RandoSettings = DEFAULT_SETTINGS) {
    this.name = defaultName;
    this.retail = retail;
    this.randoSettings = { ...DEFAULT_SETTINGS, ...initialRandoSettings };
    this.build();
  }

  private build(): void {
    const items: Item[] = [
      { label: "World name", value: this.name, id: "name", fixed: true, help: "A name to recognize this save later. Press Confirm to edit." },
      {
        label: "Game mode",
        value: this.randoOn ? "Randomizer" : "Standard",
        id: "mode",
        disabled: !this.retail && !this.randoOn,
        help: this.retail
          ? "Standard: the original item layout. Randomizer: shuffled items, chosen once for this new world."
          : "Randomizer requires the original Metroid Zero Mission (USA) ROM.",
      },
    ];
    if (this.randoOn) {
      items.push(
        { label: "Seed", value: this.seed, id: "seed", fixed: true, help: "Confirm to type a seed name, or Left/Right to roll a new random seed." },
        { label: "Randomizer settings", value: `${this.randoSettings.logic} / ${this.randoSettings.start}`, id: "randoOpts", fixed: true,
          help: settingsSummary(this.randoSettings) },
      );
    }
    items.push(
      { label: "Continue to World settings", id: "next", fixed: true, ink: "good", help: "Next: review and confirm World settings for this new save." },
      { label: "Cancel", id: "back", fixed: true, help: "Go back without creating a world." },
    );
    const keep = this.list?.index ?? 0;
    this.list = new List(items, 50, 62, 380, items.length);
    this.list.adjustable = true;
    this.list.index = Math.min(keep, items.length - 1);
  }

  update(app: App, actions: Action[]): NewWorldConfig | null | undefined {
    if (this.child) {
      if (this.childKind === "randoOpts") {
        const res = (this.child as RandoSettingsScreen).update(app, actions);
        if (res !== undefined) {
          this.randoSettings = res;
          this.child = null;
          this.childKind = null;
          this.build();
        }
      } else {
        const res = (this.child as TextEntry).update(app, actions);
        if (res !== undefined) {
          if (res !== null && res.trim()) {
            if (this.childKind === "name") {
              this.name = res.trim().slice(0, 28);
              this.customName = true;
            } else if (this.childKind === "seed") {
              this.seed = res.trim().slice(0, 40);
              if (!this.customName) this.name = this.seed.slice(0, 28);
            }
          }
          this.child = null;
          this.childKind = null;
          this.build();
        }
      }
      return undefined;
    }

    // Left/Right on Seed rolls a fresh random seed cleanly.
    if (this.list.focused?.id === "seed" && actions.some((a) => a === "left" || a === "right")) {
      this.seed = newSeedName();
      if (!this.customName) this.name = this.seed.slice(0, 28);
      this.build();
      return undefined;
    }

    const ev = this.list.update(app, actions);
    if (!ev) return undefined;
    if (ev.kind === "back") return null;
    if (ev.kind === "page") return undefined;
    const id = this.list.items[ev.index].id!;
    if (id === "mode" && (ev.kind === "change" || ev.kind === "ok")) {
      if (!this.retail) return undefined;
      this.randoOn = !this.randoOn;
      if (this.randoOn && !this.customName) this.name = this.seed.slice(0, 28);
      this.build();
      return undefined;
    }
    if (ev.kind === "ok" || ev.kind === "change") {
      if (id === "name") {
        this.child = new TextEntry("WORLD NAME", this.name, 28, false);
        this.childKind = "name";
      } else if (id === "seed") {
        this.child = new TextEntry("RANDOMIZER SEED", this.seed, 40, false);
        this.childKind = "seed";
      } else if (id === "randoOpts") {
        this.child = new RandoSettingsScreen(this.randoSettings);
        this.childKind = "randoOpts";
      } else if (id === "next") {
        return { name: this.name, rando: this.randoOn ? { seed: this.seed, settings: this.randoSettings } : null };
      } else if (id === "back") {
        return null;
      }
    }
    return undefined;
  }

  draw(app: App, s: Surface): void {
    if (this.child) {
      this.child.draw(app, s);
      return;
    }
    title(app, s, "NEW WORLD");
    this.list.draw(app, s);
    helpBar(s, this.list.focused?.help, 212);
    prompts(s, app.input.promptDevice, [["step", "Change"], ["ok", "Confirm"], ["back", "Cancel"]]);
  }
}
