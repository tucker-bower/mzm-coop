// The settings screen (ui/screens/README.md).
import type { App, Screen } from "../app.ts";
import type { Surface } from "../surface.ts";
import type { Action } from "../input.ts";
import { List, helpBar, hints, type Item } from "../widgets.ts";
import { ADVENTURE, PLAYER, BUILT_IN_PRESETS, CUSTOM, applyLevel, describe, step, presetCode, presetFromCode, save, type SettingDef, type Values, type Preset } from "../../settings.ts";
import { title } from "./common.ts";
import { TextEntry } from "./text_entry.ts";

/** Edits a list of settings, page by page. With presets, the adventure's. */
export class SettingsScreen implements Screen<"done"> {
  private pages: string[];
  private page = 0;
  private list!: List;
  private defs: SettingDef[];
  private values: Values;
  private heading: string;
  private presets: boolean;
  private app: App;
  /** A text entry open over this screen (the name). */
  private child: TextEntry | null = null;

  constructor(app: App, which: "adventure" | "you") {
    this.app = app;
    this.presets = which === "adventure";
    this.defs = which === "adventure" ? ADVENTURE : PLAYER;
    this.values = which === "adventure" ? app.settings.adventure : app.settings.player;
    this.heading = which === "adventure" ? "ADVENTURE SETTINGS" : "YOUR SETTINGS";
    this.pages = [...new Set(this.defs.map((d) => d.page))];
    if (this.presets) this.pages.unshift("Presets");
    if (!this.presets) this.pages.push("Controls");
    this.build();
  }

  private allPresets(): Preset[] {
    return [...BUILT_IN_PRESETS, ...this.app.settings.presets];
  }

  private currentPreset(): string {
    const match = this.allPresets().find((p) => this.defs.every((d) => (p.values[d.id] ?? d.default) === this.values[d.id]));
    return match ? match.name : "Custom";
  }

  private build(): void {
    const page = this.pages[this.page];
    let items: Item[];
    if (page === "Presets") {
      items = [
        { label: "Preset", value: this.currentPreset(), id: "preset", help: "Left and right choose a preset. Each sets every adventure setting at once." },
        { label: "Save as a new preset", id: "save", help: "Keeps these settings under a name, in this browser." },
        { label: "Copy preset code", id: "copy", help: "A short code with these settings, to paste to a friend." },
        { label: "Paste preset code", id: "paste", help: "Use the settings in a code a friend sent you." },
        { label: "Delete this preset", id: "delete", disabled: !this.app.settings.presets.some((p) => p.name === this.currentPreset()),
          help: "Removes a preset you made. The built-in ones stay." },
        { label: "Back to defaults", id: "defaults", help: "The Co-op preset: everything as we tuned it." },
      ];
    } else if (page === "Controls") {
      items = [
        { label: "Keyboard", value: "Arrows, X Z A S", help: "A is X, B is Z, L is A, R is S, Start is Enter, Select is Backspace.", id: "k" },
        { label: "Controller", value: "By position", help: "A and B are the bottom and left buttons; shoulders are L and R. Any standard controller works.", id: "p" },
        { label: "Co-op menu", value: "Esc, F2 or Home", help: "Opens the co-op menu while you play. The game itself keeps running.", id: "m" },
      ];
    } else {
      // A Difficulty other than Custom sets the challenge, and hides what it sets.
      items = this.defs.filter((d) => d.page === page && (!d.custom || this.values.level === CUSTOM)).map((d) => ({
        label: d.label,
        value: describe(d, this.values[d.id]),
        help: d.help + (d.live ? "" : " (Coming in a later milestone.)"),
        tag: d.live ? undefined : "SOON",
        disabled: !d.live,
        id: d.id,
      }));
      if (!this.presets && page === "You") {
        items.unshift({ label: "Name", value: this.app.settings.name, id: "name", fixed: true, help: "What your partner sees you called." });
      }
    }
    const keep = this.list?.index ?? 0;
    this.list = new List(items, 70, 60, 340, 8);
    this.list.adjustable = page !== "Presets" && page !== "Controls";
    this.list.index = Math.min(keep, items.length - 1);
  }

  private persist(): void {
    save(this.app.settings);
  }

  update(app: App, actions: Action[]): "done" | undefined {
    if (this.child) {
      const n = this.child.update(app, actions);
      if (n !== undefined) {
        if (n !== null && n.trim()) {
          app.settings.name = n.trim();
          this.persist();
          this.build();
        }
        this.child = null;
      }
      return undefined;
    }
    const page = this.pages[this.page];
    // The preset row changes with left and right too.
    if (page === "Presets" && this.list.index === 0) {
      for (const a of actions) {
        if (a === "left" || a === "right") {
          const all = this.allPresets();
          const i = all.findIndex((p) => p.name === this.currentPreset());
          const next = all[(i + (a === "left" ? -1 : 1) + all.length) % all.length];
          Object.assign(this.values, next.values);
          this.app.settings.presetName = next.name;
          this.persist();
          this.build();
        }
      }
    }
    const ev = this.list.update(app, actions);
    if (!ev) return undefined;
    if (ev.kind === "back") return "done";
    if (ev.kind === "page") {
      this.page = (this.page + ev.dir + this.pages.length) % this.pages.length;
      this.list.index = 0;
      this.build();
      return undefined;
    }
    const id = this.list.items[ev.index].id!;
    if (ev.kind === "change") {
      if (id === "name") {
        this.child = new TextEntry("YOUR NAME", app.settings.name, 12, false);
        return undefined;
      }
      const def = this.defs.find((d) => d.id === id);
      if (def?.live) {
        this.values[id] = step(def, this.values[id], ev.dir);
        if (id === "level") applyLevel(this.values);
        this.persist();
        if (id === "scale") app.layout();
        this.build();
      }
      return undefined;
    }
    if (ev.kind === "ok") {
      if (id === "save") {
        let n = 1;
        while (this.allPresets().some((p) => p.name === `My preset ${n}`)) n++;
        const name = `My preset ${n}`;
        this.app.settings.presets.push({ name, values: { ...this.values } });
        this.app.settings.presetName = name;
        this.persist();
        app.toast(`Saved as ${name}.`);
        this.build();
      } else if (id === "copy") {
        const code = presetCode({ name: this.currentPreset(), values: this.values });
        void navigator.clipboard?.writeText(code).then(() => app.toast("Preset code copied."), () => app.toast(code, 400));
      } else if (id === "paste") {
        void navigator.clipboard?.readText().then((text) => {
          const p = presetFromCode(text);
          if (!p) {
            app.toast("That isn't a preset code.");
            return;
          }
          Object.assign(this.values, p.values);
          if (!this.allPresets().some((q) => q.name === p.name)) this.app.settings.presets.push(p);
          this.app.settings.presetName = p.name;
          this.persist();
          app.toast(`Using ${p.name}.`);
          this.build();
        }, () => app.toast("The browser didn't let us read the clipboard."));
      } else if (id === "delete") {
        const name = this.currentPreset();
        this.app.settings.presets = this.app.settings.presets.filter((p) => p.name !== name);
        this.persist();
        app.toast(`Deleted ${name}.`);
        this.build();
      } else if (id === "defaults") {
        Object.assign(this.values, BUILT_IN_PRESETS[0].values);
        this.persist();
        this.build();
      }
    }
    return undefined;
  }

  draw(app: App, s: Surface): void {
    if (this.child) {
      this.child.draw(app, s);
      return;
    }
    title(app, s, this.heading);
    // Page tabs, L and R (Q and E) to move between them.
    let x = 70;
    s.text("L", 52, 36, "title");
    this.pages.forEach((p, i) => {
      const w = s.textWidth(p) + 12;
      if (i === this.page) s.fill(x, 36, w, 16, [28, 52, 110]);
      s.text(p, x + 6, 36, i === this.page ? "hot" : "dim");
      x += w + 4;
    });
    s.text("R", x + 4, 36, "title");
    this.list.draw(app, s);
    helpBar(s, this.list.focused?.help, 214);
    hints(s, [["L R", "Page"], ["◀▶", "Change"], ["Z", "Back"]]);
  }
}

// ---------------------------------------------------------------- text entry
