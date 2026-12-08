// Randomizer settings screen (#28): logic options and starting items for generated seeds.
import type { App, Screen } from "../app.ts";
import type { Surface } from "../surface.ts";
import type { Action } from "../input.ts";
import { List, helpBar, prompts, type Item } from "../widgets.ts";
import {
  DEFAULT_SETTINGS, IBJ_LOGICS, LOGIC_DIFFICULTIES, START_ITEMS,
  type Settings,
} from "../../rando/fill.ts";
import { title } from "./common.ts";

interface Row {
  label: string;
  value: (s: Settings) => string;
  step: (s: Settings, dir: number) => void;
  help: string;
}

const cycle = <T>(list: readonly T[], cur: T, dir: number): T =>
  list[(list.indexOf(cur) + dir + list.length) % list.length];

const ROWS: Row[] = [
  {
    label: "Logic",
    value: (s) => s.logic === "simple" ? "Simple" : s.logic === "normal" ? "Normal" : "Advanced",
    step: (s, d) => { s.logic = cycle(LOGIC_DIFFICULTIES, s.logic, d); },
    help: "Simple: beginner-friendly. Normal: standard tricks. Advanced: tough movement and sequence breaks.",
  },
  {
    label: "Bomb jumps (IBJ)",
    value: (s) => s.ibj === "off" ? "Off" : s.ibj === "vertical" ? "Vertical" : "Full",
    step: (s, d) => { s.ibj = cycle(IBJ_LOGICS, s.ibj, d); },
    help: "Whether Infinite Bomb Jumping can be required. Vertical matches the base game's Crateria climb.",
  },
  {
    label: "Wall jumps",
    value: (s) => s.walljumps ? "On" : "Off",
    step: (s) => { s.walljumps = !s.walljumps; },
    help: "Whether wall jumps can be required by logic. You can still wall jump in-game either way.",
  },
  {
    label: "Hazard runs",
    value: (s) => s.hazards ? "Normal" : "Off",
    step: (s) => { s.hazards = !s.hazards; },
    help: "Off: Varia/Gravity always expected for heat and acid. Normal: heated rooms or dives may be expected.",
  },
  {
    label: "Starting items",
    value: (s) => s.start === "none" ? "None" : s.start === "morph" ? "Morph Ball" : s.start === "morph_bombs" ? "Morph + Bombs" : "Power Grip",
    step: (s, d) => { s.start = cycle(START_ITEMS, s.start, d); },
    help: "Abilities both players start with from frame 1. Their original slots spawn already collected.",
  },
];

/** Edits randomizer settings and returns the updated Settings when closed. */
export class RandoSettingsScreen implements Screen<Settings> {
  private values: Settings;
  private list!: List;

  constructor(initial: Settings) {
    this.values = { ...DEFAULT_SETTINGS, ...initial };
    this.build();
  }

  private build(): void {
    const items: Item[] = ROWS.map((r) => ({
      label: r.label,
      value: r.value(this.values),
      help: r.help,
    }));
    items.push({ label: "Reset to defaults", fixed: true, help: "Restore Normal logic, Vertical IBJ, Wall jumps On, Hazards Off, Start None." });
    items.push({ label: "Done", fixed: true, help: "Keep these settings for new seeds (and update the active seed if one is set)." });
    const prev = this.list?.index ?? 0;
    this.list = new List(items, 56, 62, 368, items.length);
    this.list.adjustable = true;
    this.list.index = Math.min(prev, items.length - 1);
  }

  update(app: App, actions: Action[]): Settings | undefined {
    const ev = this.list.update(app, actions);
    if (ev?.kind === "back") return this.values;
    if (ev?.kind === "change" && ev.index < ROWS.length) {
      ROWS[ev.index].step(this.values, ev.dir);
      this.build();
    } else if (ev?.kind === "ok") {
      if (ev.index < ROWS.length) {
        ROWS[ev.index].step(this.values, 1);
        this.build();
      } else if (ev.index === ROWS.length) {
        this.values = { ...DEFAULT_SETTINGS };
        this.build();
      } else {
        return this.values;
      }
    }
    return undefined;
  }

  draw(app: App, s: Surface): void {
    title(app, s, "RANDOMIZER SETTINGS");
    this.list.draw(app, s);
    helpBar(s, this.list.focused?.help, 214);
    prompts(s, app.input.promptDevice, [["step", "Change"], ["ok", "Confirm"], ["back", "Done"]]);
  }
}
