// The main menu screen (ui/screens/README.md, #42 D73).
import type { App, Screen } from "../app.ts";
import type { Surface } from "../surface.ts";
import type { Action } from "../input.ts";
import { List, prompts, type Item } from "../widgets.ts";
import { VERSION } from "./common.ts";

export type MainChoice = "host" | "join" | "couch" | "solo" | "settings" | "help" | "rom";

export class MainMenu implements Screen<MainChoice> {
  private list: List;
  private romNote: string;

  constructor(romNote: string) {
    this.romNote = romNote;
    const items: Item[] = [
      { label: "Host online", id: "host", help: "Pick a world, set World settings, and get a join link for your partner." },
      { label: "Join online", id: "join", help: "Enter your partner's room code to join their world." },
      { label: "Couch co-op", id: "couch", help: "Two players on this computer: press Confirm on each controller to join." },
      { label: "Play solo", id: "solo", help: "Play alone with your own worlds and saves in this browser." },
      { label: "Settings", id: "settings", help: "Your name, suit colour, display, sound, controls, and rollback netcode." },
      { label: "Help", id: "help", help: "How to play, controls, what's new, and connection trouble." },
      { label: "Change ROM", id: "rom", help: "Use a different Zero Mission (USA) file, such as one randomized elsewhere." },
    ];
    this.list = new List(items, 150, 82, 180, items.length);
    this.list.row = 18;
  }

  update(app: App, actions: Action[]): MainChoice | undefined {
    const ev = this.list.update(app, actions);
    if (ev?.kind === "ok") return this.list.items[ev.index].id as MainChoice;
    return undefined;
  }

  draw(app: App, s: Surface): void {
    app.drawBackdrop(s);
    app.drawLogo(s, 14);
    s.textCentered("CO-OP", s.w / 2, 59, "hot");
    this.list.draw(app, s);
    const help = this.list.focused?.help;
    if (help) s.textCentered(help, s.w / 2, 224, "normal");
    s.text(VERSION, 8, s.h - 15, "dim");
    if (this.romNote) s.text(this.romNote, 8 + s.textWidth(VERSION) + 10, s.h - 15, "dim");
    prompts(s, app.input.promptDevice, [["nav", "Move"], ["ok", "Confirm"]]);
  }
}
