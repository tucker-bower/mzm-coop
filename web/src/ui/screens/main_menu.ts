// The main menu screen (ui/screens/README.md).
import type { App, Screen } from "../app.ts";
import type { Surface } from "../surface.ts";
import type { Action } from "../input.ts";
import { List, type Item } from "../widgets.ts";
import { VERSION } from "./common.ts";

export type MainChoice = "host" | "join" | "couch" | "solo" | "saves" | "adventure" | "you" | "help" | "rom";

export class MainMenu implements Screen<MainChoice> {
  private list: List;
  private romNote: string;

  constructor(romNote: string) {
    this.romNote = romNote;
    const items: Item[] = [
      { label: "Host online", id: "host", help: "Get a room code to send your partner." },
      { label: "Join online", id: "join", help: "Type in your partner's room code." },
      { label: "Couch co-op", id: "couch", help: "Two players on this computer: controllers, or sharing the keyboard." },
      { label: "Play solo", id: "solo", help: "Just you. Your saves are kept in this browser." },
      { label: "Your saves", id: "saves", help: "Download your saves as files, or load one in." },
      { label: "Adventure settings", id: "adventure", help: "What is shared and how tough it is. Make and share presets." },
      { label: "Your settings", id: "you", help: "Your name, suit colour, picture, sound and controls." },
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
