// The menus, one class per screen. Each returns what the player chose (SOTN Co-op D192):
// drawn in the game's own font, over the game's own title screen.
import type { App, Screen } from "./app.ts";
import type { Surface } from "./surface.ts";
import type { Action } from "./input.ts";
import { List, helpBar, hints, wrap, type Item } from "./widgets.ts";
import {
  ADVENTURE, PLAYER, BUILT_IN_PRESETS, describe, step, presetCode, presetFromCode, save,
  type SettingDef, type Values, type Preset,
} from "../settings.ts";

export const VERSION = "0.1.0-prototype";

function title(app: App, s: Surface, text: string): void {
  app.drawBackdrop(s);
  s.textCentered(text, s.w / 2, 10, "title");
  s.fill(s.w / 2 - 90, 28, 180, 1, [56, 176, 232]);
}

// ---------------------------------------------------------------- main menu

export type MainChoice = "host" | "join" | "couch" | "solo" | "adventure" | "you" | "help" | "rom";

export class MainMenu implements Screen<MainChoice> {
  private list: List;
  private romNote: string;

  constructor(romNote: string) {
    this.romNote = romNote;
    const items: Item[] = [
      { label: "Host online", id: "host", help: "Get a room code to send your partner." },
      { label: "Join online", id: "join", help: "Type in your partner's room code." },
      { label: "Couch co-op", id: "couch", help: "Two players on this computer: two controllers, or keys and one." },
      { label: "Play solo", id: "solo", help: "Just you. Your saves are kept in this browser." },
      { label: "Adventure settings", id: "adventure", help: "What is shared and how tough it is. Make and share presets." },
      { label: "Your settings", id: "you", help: "Your name, suit colour, picture and sound." },
      { label: "Help", id: "help", help: "How to play, the controls, and connection trouble." },
      { label: "Change ROM", id: "rom", help: "Use a different Zero Mission file, such as a randomized one." },
    ];
    this.list = new List(items, 160, 84, 160, items.length);
  }

  update(app: App, actions: Action[]): MainChoice | undefined {
    const ev = this.list.update(app, actions);
    if (ev?.kind === "ok") return this.list.items[ev.index].id as MainChoice;
    return undefined;
  }

  draw(app: App, s: Surface): void {
    app.drawBackdrop(s);
    app.drawLogo(s, 14);
    s.textCentered("CO-OP", s.w / 2, 64, "hot");
    this.list.draw(app, s);
    const help = this.list.focused?.help;
    if (help) s.textCentered(help, s.w / 2, 237, "normal");
    s.text(VERSION, 8, s.h - 18, "dim");
    s.textRight(this.romNote, s.w - 8, s.h - 18, "dim");
  }
}

// ---------------------------------------------------------------- settings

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
      items = this.defs.filter((d) => d.page === page).map((d) => ({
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
    if (page === "Presets") this.list.adjustable = false;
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
    s.textCentered("Type, or pick letters. Enter or R when done.", s.w / 2, 196, "dim");
    hints(s, [["L", "Delete"], ["R", "Done"], ["ESC", "Cancel"]]);
  }
}

// ---------------------------------------------------------------- messages and help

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
    this.list.y = Math.max(170, 74 + lines.length * 16);
    this.list.draw(app, s);
  }
}

/** A screen that shows progress while something runs, and can be cancelled. */
export class WaitScreen implements Screen<"cancel" | "done"> {
  /** Set from outside (when the thing waited for happens) to leave the screen. */
  force: "cancel" | "done" | undefined;
  heading: string;
  status: string;
  big: string | null;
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
    wrap(s, this.status + dots, 400).forEach((l, i) => s.textCentered(l, s.w / 2, 112 + i * 16));
    this.list.draw(app, s);
  }
}

const HELP: Record<string, string> = {
  "How to play":
    "Each of you explores Zebes on your own screen. When you're in the same room, you see each other.\n" +
    "The finder in the corner says where your partner is when they're out of sight.\n" +
    "Upgrades and tanks either of you finds are both of yours, and a tank one of you takes is gone for the other (Adventure settings, Co-op page). Coming next: bosses together and warping to your partner.",
  Controls:
    "Keyboard: arrows to move, X jump (A), Z shoot (B), A and S for L and R, Enter is Start, Backspace is Select.\n" +
    "Controllers work by button position. Esc, F2 or a controller's Home button opens the co-op menu.",
  Online:
    "The host gets a room code; the partner types it in. Play goes directly between you, with no server of ours.\n" +
    "If you can't connect: both of you try another network (a phone's hotspot works), or turn off a VPN. Some workplace and school networks block direct connections.",
  About:
    "Zero Mission Co-op " + VERSION + ". Built on the metroidret decompilation of Metroid Zero Mission, and mGBA by endrift. " +
    "Your ROM never leaves your browser. Metroid is a trademark of Nintendo; this project is not affiliated with Nintendo. Buy the game.",
};

export class HelpScreen implements Screen<"done"> {
  private pages = Object.keys(HELP);
  private page = 0;

  update(app: App, actions: Action[]): "done" | undefined {
    for (const a of actions) {
      if (a === "back" || a === "ok") return "done";
      if (a === "right" || a === "pageR") this.page = (this.page + 1) % this.pages.length;
      if (a === "left" || a === "pageL") this.page = (this.page + this.pages.length - 1) % this.pages.length;
    }
    if (app.input.mouse.clicked) this.page = (this.page + 1) % this.pages.length;
    return undefined;
  }

  draw(app: App, s: Surface): void {
    title(app, s, "HELP");
    const name = this.pages[this.page];
    s.textCentered(`${name}  (${this.page + 1}/${this.pages.length})`, s.w / 2, 36, "hot");
    s.panel(30, 58, 420, 180);
    let y = 64;
    for (const para of HELP[name].split("\n")) {
      for (const line of wrap(s, para, 400)) {
        s.text(line, 40, y);
        y += 16;
      }
      y += 6;
    }
    hints(s, [["◀▶", "Page"], ["Z", "Back"]]);
  }
}
