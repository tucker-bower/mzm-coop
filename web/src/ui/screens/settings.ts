// The settings screen (ui/screens/README.md, #42 D73, D74):
// - "you" -> SETTINGS (player-local preferences + Saves + Controls + Change ROM)
// - "world" -> WORLD SETTINGS (scoped to a World Save; optional Confirm row or read-only Joiner view)
import type { App, Screen } from "../app.ts";
import type { Surface } from "../surface.ts";
import type { Action } from "../input.ts";
import { List, helpBar, prompts, type Item } from "../widgets.ts";
import { drawGlyph, glyphWidth, type PromptAction } from "../glyphs.ts";
import { ADVENTURE, PLAYER, CUSTOM, applyLevel, defaults, describe, step, save, type SettingDef, type Values } from "../../settings.ts";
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
  /** How long ago the last backup was, shown on the Saves page. */
  backupNote?: string;
  /** The page to open on (e.g. "Saves", back from a backup). */
  page?: string;
}

export type SettingsResult = "done" | "confirm" | "cancel" | "changeRom" | "backup" | "restore";

/** Edits player Settings or per-save World settings, page by page. */
export class SettingsScreen implements Screen<SettingsResult> {
  private pages: string[];
  private page = 0;
  private list!: List;
  private defs: SettingDef[];
  private values: Values;
  private heading: string;
  private isWorld: boolean;
  private confirmLabel?: string;
  private readOnlyBy?: string;
  private subtitle?: string;
  private romNote?: string;
  private backupNote?: string;
  private app: App;
  /** A text entry open over this screen (the name). */
  private child: TextEntry | null = null;
  /** Controls page: the layout shown, and the GBA key waiting for its new key or button. */
  private layout = 0;
  private binding: KeyName | null = null;

  constructor(app: App, which: "world" | "you", opts: SettingsScreenOpts = {}) {
    this.app = app;
    this.isWorld = which === "world";
    this.defs = which === "world" ? ADVENTURE : PLAYER;
    this.values = opts.values ?? (which === "world" ? app.settings.adventure : app.settings.player);
    this.confirmLabel = opts.confirmLabel;
    this.readOnlyBy = opts.readOnlyBy;
    this.subtitle = opts.subtitle;
    this.romNote = opts.romNote;
    this.backupNote = opts.backupNote;
    this.heading = which === "world" ? "WORLD SETTINGS" : "SETTINGS";
    this.pages = [...new Set(this.defs.map((d) => d.page))];
    if (!this.isWorld) this.pages.push("Saves", "Controls");
    this.page = Math.max(0, this.pages.indexOf(opts.page ?? ""));
    this.build();
  }

  private build(): void {
    const page = this.pages[this.page];
    let items: Item[];
    if (page === "Controls") {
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
    } else if (page === "Saves") {
      items = [
        { label: "Back up all worlds", value: this.backupNote, id: "backup", help: "Downloads every world in one file. Your saves live in this browser, and clearing its site data deletes them." },
        { label: "Restore from a backup", id: "restore", help: "Brings back the worlds in a backup file, here or in another browser. Asks before replacing progress." },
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
      if (!this.isWorld && page === "You") {
        items.unshift({ label: "Name", value: this.app.settings.name, id: "name", fixed: true, help: "What your partner sees you called." });
        items.push({
          label: "Change ROM",
          value: this.romNote ?? "Replace",
          id: "changeRom",
          fixed: true,
          help: "Forget the current Zero Mission ROM and choose another file. Your worlds and saves stay.",
        });
      }
      if (this.isWorld && !this.readOnlyBy) {
        if (this.confirmLabel) {
          items.unshift({ label: this.confirmLabel, id: "confirm", fixed: true, ink: "good", help: "Lock in these World settings and continue." });
        }
        items.push({ label: "Reset to defaults", id: "defaults", fixed: true, help: "Restore all World settings to their default co-op values." });
      }
    }
    const keep = this.list?.index ?? 0;
    this.list = new List(items, 56, 60, 368, 8);
    this.list.adjustable = !this.readOnlyBy && page !== "Controls" && page !== "Saves";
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
      if (id === "defaults") {
        Object.assign(this.values, defaults());
        this.persist();
        app.toast("World settings restored to defaults.");
        this.build();
        return undefined;
      }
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
      if (id === "backup" || id === "restore") return id;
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
