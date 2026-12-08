// The settings screen (ui/screens/README.md, #42 D73):
// - "you" -> SETTINGS (player-local preferences + Controls)
// - "world" -> WORLD SETTINGS (scoped to a World Save; optional Confirm button or read-only Joiner mode)
import type { App, Screen } from "../app.ts";
import type { Surface } from "../surface.ts";
import type { Action } from "../input.ts";
import { List, helpBar, prompts, type Item } from "../widgets.ts";
import { drawGlyph, glyphWidth, type PromptAction } from "../glyphs.ts";
import { ADVENTURE, PLAYER, BUILT_IN_PRESETS, CUSTOM, applyLevel, describe, step, presetCode, presetFromCode, save, type SettingDef, type Values, type Preset } from "../../settings.ts";
import { title } from "./common.ts";
import { TextEntry } from "./text_entry.ts";
import { GBA_KEYS, bind, describeBinding, resetLayout, type Layout } from "../../controls.ts";
import type { KeyName } from "../../core.ts";

/** The Controls page's layouts, in its order (controls.ts). */
const LAYOUTS: { id: Layout; name: string; help: string }[] = [
  { id: "keys", name: "Keyboard", help: "The keyboard, when it's yours alone: solo, online, or player 1 on the couch with a controller for player 2." },
  { id: "shared1", name: "Shared: player 1", help: "Player 1's half when two share the keyboard on the couch (no controller plugged in)." },
  { id: "shared2", name: "Shared: player 2", help: "Player 2's half when two share the keyboard on the couch." },
  { id: "pad", name: "Controller", help: "Any standard controller, by button position. The Home button opens the co-op menu." },
];

export interface SettingsScreenOpts {
  /** Custom Values object to edit (for a specific World Save's worldSettings). */
  values?: Values;
  /** When set (e.g. "Continue to Lobby"), adds a confirm row and returns "confirm" vs "cancel". */
  confirmLabel?: string;
  /** When set (e.g. host's name for a joiner), shows World settings read-only. */
  readOnlyBy?: string;
  /** Optional subtitle shown under the title (e.g. the World Save's name). */
  subtitle?: string;
  /** Short label of the currently loaded ROM, shown on the Change ROM row under Settings -> You. */
  romNote?: string;
}

export type SettingsResult = "done" | "confirm" | "cancel" | "changeRom";

/** Edits a list of settings, page by page. With presets, World settings. */
export class SettingsScreen implements Screen<SettingsResult> {
  private pages: string[];
  private page = 0;
  private list!: List;
  private defs: SettingDef[];
  private values: Values;
  private heading: string;
  private presets: boolean;
  private confirmLabel?: string;
  private readOnlyBy?: string;
  private subtitle?: string;
  private romNote?: string;
  private app: App;
  /** A text entry open over this screen (the name). */
  private child: TextEntry | null = null;
  /** Controls page: the layout shown, and the GBA key waiting for its new key or button. */
  private layout = 0;
  private binding: KeyName | null = null;

  constructor(app: App, which: "world" | "you", opts: SettingsScreenOpts = {}) {
    this.app = app;
    this.presets = which === "world";
    this.defs = which === "world" ? ADVENTURE : PLAYER;
    this.values = opts.values ?? (which === "world" ? app.settings.adventure : app.settings.player);
    this.confirmLabel = opts.confirmLabel;
    this.readOnlyBy = opts.readOnlyBy;
    this.subtitle = opts.subtitle;
    this.romNote = opts.romNote;
    this.heading = which === "world" ? "WORLD SETTINGS" : "SETTINGS";
    this.pages = [...new Set(this.defs.map((d) => d.page))];
    if (this.presets && !this.readOnlyBy) this.pages.unshift("Presets");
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
        ...(this.confirmLabel ? [{ label: this.confirmLabel, id: "confirm", fixed: true, ink: "good" as const,
          help: "Lock in these World settings and continue." }] : []),
        { label: "Preset", value: this.currentPreset(), id: "preset", help: "Left and right choose a preset. Each sets every World setting at once." },
        { label: "Save as a new preset", id: "save", help: "Keeps these settings under a name, in this browser." },
        { label: "Copy preset code", id: "copy", help: "A short code with these settings, to paste to a friend." },
        { label: "Paste preset code", id: "paste", help: "Use the settings in a code a friend sent you." },
        { label: "Delete this preset", id: "delete", disabled: !this.app.settings.presets.some((p) => p.name === this.currentPreset()),
          help: "Removes a preset you made. The built-in ones stay." },
        { label: "Back to defaults", id: "defaults", help: "The Co-op preset: everything as we tuned it." },
      ];
    } else if (page === "Controls") {
      const layout = LAYOUTS[this.layout], c = this.app.settings.controls;
      items = [
        { label: "Layout", value: layout.name, id: "layout", help: `Left and right choose a layout. ${layout.help}` },
        ...GBA_KEYS.map(({ key, label }) => ({
          label, value: describeBinding(c, layout.id, key), id: `bind:${key}`,
          help: `Confirm, then press the ${layout.id === "pad" ? "button" : "key"} for ${label}. Esc cancels.`,
        })),
        { label: "Back to defaults", id: "resetKeys", help: `Puts ${layout.name} back as it came.` },
        { label: "Co-op menu", value: "Esc, F2 or Home", id: "m", help: "Opens the co-op menu while you play (not rebindable). The game itself keeps running." },
      ];
    } else {
      // A Difficulty other than Custom sets the challenge, and hides what it sets.
      items = this.defs.filter((d) => d.page === page && (!d.custom || this.values.level === CUSTOM)).map((d) => ({
        label: d.label,
        value: describe(d, this.values[d.id] ?? d.default),
        help: this.readOnlyBy
          ? `${d.help} (Controlled by ${this.readOnlyBy}.)`
          : d.help + (d.live ? "" : " (Coming in a later milestone.)"),
        tag: d.live ? undefined : "SOON",
        disabled: !d.live,
        fixed: Boolean(this.readOnlyBy),
        id: d.id,
      }));
      if (!this.presets && page === "You") {
        items.unshift({ label: "Name", value: this.app.settings.name, id: "name", fixed: true, help: "What your partner sees you called." });
        items.push({
          label: "Change ROM",
          value: this.romNote ?? "Replace",
          id: "changeRom",
          fixed: true,
          help: "Forget the current Zero Mission ROM and choose another file. Your worlds and saves stay.",
        });
      }
      if (this.confirmLabel) {
        items.push({ label: this.confirmLabel, id: "confirm", fixed: true, ink: "good", help: "Lock in these World settings and continue." });
      }
    }
    const keep = this.list?.index ?? 0;
    this.list = new List(items, 56, 60, 368, 8);
    this.list.adjustable = !this.readOnlyBy && page !== "Presets" && page !== "Controls";
    this.list.index = Math.min(keep, items.length - 1);
  }

  private persist(): void {
    save(this.app.settings);
  }

  update(app: App, actions: Action[]): SettingsResult | undefined {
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
    if (this.binding) {
      this.takeBinding(app);
      return undefined; // menu keys are being bound, not steering
    }
    if (page === "Controls" && this.list.focused?.id === "layout") {
      for (const a of actions) {
        if (a === "left" || a === "right") {
          this.layout = (this.layout + (a === "left" ? -1 : 1) + LAYOUTS.length) % LAYOUTS.length;
          this.build();
        }
      }
    }
    // The preset row changes with left and right too.
    if (page === "Presets" && this.list.focused?.id === "preset") {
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
    if (ev.kind === "back") return this.confirmLabel ? "cancel" : "done";
    if (ev.kind === "page") {
      this.page = (this.page + ev.dir + this.pages.length) % this.pages.length;
      this.list.index = 0;
      this.build();
      return undefined;
    }
    const id = this.list.items[ev.index].id!;
    if (id === "confirm" && (ev.kind === "ok" || ev.kind === "change")) return "confirm";
    if (this.readOnlyBy) return undefined;

    if (ev.kind === "change") {
      if (id === "name") {
        this.child = new TextEntry("YOUR NAME", app.settings.name, 12, false);
        return undefined;
      }
      if (id === "changeRom") return "changeRom";
      const def = this.defs.find((d) => d.id === id);
      if (def?.live) {
        this.values[id] = step(def, this.values[id] ?? def.default, ev.dir);
        if (id === "level") applyLevel(this.values);
        this.persist();
        if (id === "scale") app.layout();
        this.build();
      }
      return undefined;
    }
    if (ev.kind === "ok") {
      if (id.startsWith("bind:")) {
        if (LAYOUTS[this.layout].id === "pad" && app.input.padCount() === 0) {
          app.toast("Plug in a controller and press a button on it first.");
          return undefined;
        }
        this.binding = id.slice(5) as KeyName;
        app.input.takePresses(); // the OK that got us here isn't the new key
      } else if (id === "resetKeys") {
        resetLayout(this.app.settings.controls, LAYOUTS[this.layout].id);
        this.persist();
        app.toast(`${LAYOUTS[this.layout].name}: back to defaults.`);
        this.build();
      } else if (id === "save") {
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

  /** Waiting for a key: the first one pressed (or button, for the controller) is bound. */
  private takeBinding(app: App): void {
    const { codes, buttons } = app.input.takePresses();
    const layout = LAYOUTS[this.layout];
    const key = this.binding!;
    if (codes.includes("Escape")) {
      this.binding = null;
      return;
    }
    const input = layout.id === "pad" ? buttons[0] : codes[0];
    if (input === undefined) return;
    if (!bind(this.app.settings.controls, layout.id, key, input)) {
      app.toast("That one is kept for the co-op menu or the browser.");
      return;
    }
    this.binding = null;
    this.persist();
    this.build();
  }

  draw(app: App, s: Surface): void {
    if (this.child) {
      this.child.draw(app, s);
      return;
    }
    const dev = app.input.promptDevice;
    title(app, s, this.heading);
    if (this.readOnlyBy) {
      s.textRight(`Set by ${this.readOnlyBy}`, s.w - 14, 10, "dim");
    } else if (this.subtitle) {
      s.textRight(this.subtitle.slice(0, 22), s.w - 14, 10, "dim");
    }

    // Dynamic page tabs flanked by the actual buttons to switch tabs (LB/RB, L1/R1, L/R, or Q/E).
    const lw = glyphWidth("pageL", dev);
    const rw = glyphWidth("pageR", dev);
    const tabW = this.pages.reduce((sum, p) => sum + s.textWidth(p) + 16, 0) - 4;
    let x = Math.round((s.w - (lw + 8 + tabW + 8 + rw)) / 2);
    drawGlyph(s, "pageL", dev, x, 38);
    x += lw + 8;
    this.pages.forEach((p, i) => {
      const w = s.textWidth(p) + 12;
      if (i === this.page) s.fill(x, 36, w, 16, [28, 52, 110]);
      s.text(p, x + 6, 36, i === this.page ? "hot" : "dim");
      x += w + 4;
    });
    drawGlyph(s, "pageR", dev, x + 4, 38);

    this.list.draw(app, s);
    const label = GBA_KEYS.find((k) => k.key === this.binding)?.label;
    helpBar(s, this.binding ? `Press the ${LAYOUTS[this.layout].id === "pad" ? "button" : "key"} for ${label}. Esc cancels.` : this.list.focused?.help, 212);
    const bar: [PromptAction, string][] = [["page", "Tab"]];
    if (!this.readOnlyBy) bar.push(["step", "Change"], ["ok", "Confirm"]);
    bar.push(["back", this.confirmLabel ? "Cancel" : "Back"]);
    prompts(s, dev, bar);
  }
}
