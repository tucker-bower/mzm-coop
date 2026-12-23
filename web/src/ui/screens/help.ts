// The help screen (ui/screens/README.md, #42 D73).
import type { App, Screen } from "../app.ts";
import type { Surface } from "../surface.ts";
import type { Action } from "../input.ts";
import { prompts, wrap } from "../widgets.ts";
import { drawGlyph, glyphWidth, type PromptAction } from "../glyphs.ts";
import { title, VERSION } from "./common.ts";
import { formatWhatsNew } from "./changelog.ts";

const HELP: Record<string, string> = {
  "How to play":
    "Each of you explores Zebes on your own screen. When you're in the same room, you see each other.\n" +
    "The finder in the corner says where your partner is when they're out of sight.\n" +
    "Upgrades and tanks either of you finds are both of yours, and a tank one of you takes is gone for the other (World settings, Co-op page).\n" +
    "The world is one: what either of you explores is on both maps, and hatches opened and bosses beaten are so for both.",
  "Together":
    "Walk into a boss's room and your partner is brought in: you fight one boss together.\n" +
    "On the map, your partner is the blue head; press L to go to them.\n" +
    "If you fall, you get up beside your partner. In a boss fight you stay down until they win it.\n" +
    "Saving at a station saves you both, there. Saves are kept in this browser, and clearing its site data deletes them: Settings, Saves backs up every world in one file, and restores it here or in another browser.",
  Controls:
    "Keyboard: arrows to move, X jump (A), Z shoot (B), A and S for L and R, Enter is Start, Backspace is Select.\n" +
    "Controllers work by button position. Esc, F2 or a controller's Home button opens the co-op menu.\n" +
    "Two on one keyboard (couch, no controller): player 1 on WASD with F and G, player 2 on the arrows with K and L. Settings -> Controls rebinds any key.",
  Online:
    "The host picks a world, confirms World settings, and gets a join link to send (or a room code to type in). Play goes directly between you, with no server of ours.\n" +
    "If you can't connect: both of you try another network (a phone's hotspot works), or turn off a VPN. Some workplace and school networks block direct connections.",
  "What's new": formatWhatsNew(),
  About:
    "Zero Mission Co-op " + VERSION + " (AGPL-3.0, github.com/tucker-bower/mzm-coop). Built on the metroidret decompilation of Metroid Zero Mission, mGBA (MPL-2.0) by endrift, and randomizer data from Archipelago MZM and MZMR (MIT). Third-party notices: /licenses/.\n" +
    "Something wrong? Press F9 while playing, say what happened, and press Enter: the bug report is sent to us (or your mail app opens to send it). " +
    "Your ROM never leaves your browser. Metroid is a trademark of Nintendo; this project is not affiliated with Nintendo. Buy the game.",
};

interface Line {
  text: string;
  ink: "normal" | "hot";
}

const VISIBLE_ROWS = 10;

export class HelpScreen implements Screen<"done"> {
  private pages = Object.keys(HELP);
  private page = 0;
  private scroll = 0;
  private maxScroll = 0;

  update(app: App, actions: Action[]): "done" | undefined {
    for (const a of actions) {
      if (a === "back" || a === "ok") return "done";
      if (a === "right" || a === "pageR") {
        this.page = (this.page + 1) % this.pages.length;
        this.scroll = 0;
      }
      if (a === "left" || a === "pageL") {
        this.page = (this.page + this.pages.length - 1) % this.pages.length;
        this.scroll = 0;
      }
      if (a === "down") this.scroll = Math.min(this.maxScroll, this.scroll + 1);
      if (a === "up") this.scroll = Math.max(0, this.scroll - 1);
    }
    if (app.input.mouse.clicked) {
      this.page = (this.page + 1) % this.pages.length;
      this.scroll = 0;
    }
    return undefined;
  }

  draw(app: App, s: Surface): void {
    const dev = app.input.promptDevice;
    title(app, s, "HELP");
    const name = this.pages[this.page];
    const label = `${name}  (${this.page + 1}/${this.pages.length})`;
    const tw = s.textWidth(label), lw = glyphWidth("pageL", dev);
    const lx = Math.round(s.w / 2 - tw / 2 - lw - 10);
    drawGlyph(s, "pageL", dev, lx, 38);
    s.textCentered(label, s.w / 2, 36, "hot");
    drawGlyph(s, "pageR", dev, Math.round(s.w / 2 + tw / 2 + 10), 38);

    s.panel(30, 58, 420, 180);
    const lines: Line[] = [];
    for (const para of HELP[name].split("\n")) {
      const heading = /^v\d+\.\d+\.\d+ /.test(para);
      for (const line of wrap(s, para, 400)) lines.push({ text: line, ink: heading ? "hot" : "normal" });
    }
    this.maxScroll = Math.max(0, lines.length - VISIBLE_ROWS);
    if (this.scroll > this.maxScroll) this.scroll = this.maxScroll;
    let y = 66;
    for (const line of lines.slice(this.scroll, this.scroll + VISIBLE_ROWS)) {
      s.text(line.text, 40, y, line.ink);
      y += 16;
    }
    const bar: [PromptAction, string][] = [["page", "Page"]];
    if (this.maxScroll > 0) bar.push(["nav", "Scroll"]);
    bar.push(["back", "Back"]);
    prompts(s, dev, bar);
  }
}
