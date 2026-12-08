// Couch Co-op controller join screen (#42, D73):
// Press Confirm on a controller to claim Player 1 or Player 2; press Cancel on a joined
// controller to un-join and switch controllers. Also supports Keyboard & Shared Keyboard.
import type { App, Screen } from "../app.ts";
import type { Surface } from "../surface.ts";
import type { Action, Device, PromptDevice } from "../input.ts";
import { drawGlyph } from "../glyphs.ts";
import { prompts } from "../widgets.ts";
import { SUIT_COLOURS } from "../../settings.ts";
import { title } from "./common.ts";

export interface CouchPlayers {
  devices: [Device, Device];
  suits: [number, number];
}

interface JoinedSlot {
  device: Device;
  brand: PromptDevice;
  label: string;
  suit: number;
}

export class CouchJoinScreen implements Screen<CouchPlayers | null> {
  private slots: [JoinedSlot | null, JoinedSlot | null] = [null, null];
  private suits: [number, number];

  constructor(suit1: number, suit2: number) {
    this.suits = [suit1, suit2];
  }

  private isPadJoined(index: number): number {
    return this.slots.findIndex((s) => s?.device.kind === "pad" && s.device.index === index);
  }

  private hasKeyboard(): number {
    return this.slots.findIndex((s) => s?.device.kind === "keyboard");
  }

  private ready(): boolean {
    return this.slots[0] !== null && this.slots[1] !== null;
  }

  private done(): CouchPlayers {
    return {
      devices: [this.slots[0]!.device, this.slots[1]!.device],
      suits: [this.slots[0]!.suit, this.slots[1]!.suit],
    };
  }

  update(app: App, actions: Action[]): CouchPlayers | null | undefined {
    // 1. Handle per-controller join / un-join / suit-cycle / confirm directly from padFrames.
    for (const pf of app.input.padFrames) {
      const seat = this.isPadJoined(pf.index);
      if (seat >= 0) {
        if (pf.back) {
          this.slots[seat] = null;
          return undefined;
        }
        if (pf.left || pf.right) {
          const dir = pf.left ? -1 : 1;
          this.slots[seat]!.suit = (this.slots[seat]!.suit + dir + SUIT_COLOURS.length) % SUIT_COLOURS.length;
          this.suits[seat] = this.slots[seat]!.suit;
          return undefined;
        }
        if ((pf.ok || pf.start) && this.ready()) return this.done();
      } else if (pf.ok) {
        const open: 0 | 1 | null = this.slots[0] === null ? 0 : this.slots[1] === null ? 1 : null;
        if (open !== null) {
          this.slots[open] = { device: { kind: "pad", index: pf.index }, brand: pf.brand, label: pf.label, suit: this.suits[open] };
        }
        return undefined;
      }
    }

    // 2. Handle keyboard actions (only when keyboard triggered them).
    if (app.input.activeKind === "keyboard") {
      for (const a of actions) {
        if (a === "ok") {
          if (this.ready()) return this.done();
          const kbIdx = this.hasKeyboard();
          if (kbIdx < 0) {
            const open = this.slots[0] === null ? 0 : 1;
            this.slots[open] = { device: { kind: "keyboard" }, brand: "keyboard", label: "Keyboard", suit: this.suits[open] };
          } else {
            // One player is already on keyboard and the other slot is empty: share the keyboard!
            this.slots[0] = { device: { kind: "keyboard", layout: "shared1" }, brand: "keyboard", label: "Keyboard (WASD)", suit: this.suits[0] };
            this.slots[1] = { device: { kind: "keyboard", layout: "shared2" }, brand: "keyboard", label: "Keyboard (Arrows)", suit: this.suits[1] };
          }
          return undefined;
        }
        if (a === "back") {
          // If shared keyboard is active, drop player 2 back to single keyboard.
          if (this.slots[0]?.device.kind === "keyboard" && this.slots[1]?.device.kind === "keyboard") {
            this.slots[0] = { device: { kind: "keyboard" }, brand: "keyboard", label: "Keyboard", suit: this.suits[0] };
            this.slots[1] = null;
            return undefined;
          }
          const kbIdx = this.hasKeyboard();
          if (kbIdx >= 0) {
            this.slots[kbIdx] = null;
            return undefined;
          }
          if (!this.slots[0] && !this.slots[1]) return null;
          // If only controllers are joined and user presses Esc on keyboard, leave back to menu.
          return null;
        }
        if (a === "left" || a === "right") {
          const kbIdx = this.hasKeyboard();
          if (kbIdx >= 0) {
            const dir = a === "left" ? -1 : 1;
            this.slots[kbIdx]!.suit = (this.slots[kbIdx]!.suit + dir + SUIT_COLOURS.length) % SUIT_COLOURS.length;
            this.suits[kbIdx] = this.slots[kbIdx]!.suit;
          }
        }
      }
    } else if (actions.includes("back") && !this.slots[0] && !this.slots[1]) {
      return null;
    }

    // Mouse click on the Continue banner once both players are ready.
    const m = app.input.mouse;
    if (m.clicked && this.ready() && m.y >= 198 && m.y <= 226 && m.x >= 140 && m.x <= 340) return this.done();
    return undefined;
  }

  private drawSlot(app: App, s: Surface, idx: 0 | 1, x: number): void {
    const slot = this.slots[idx];
    const w = 206, y = 52, h = 136;
    s.panel(x, y, w, h, slot !== null);
    s.textCentered(`PLAYER ${idx + 1}`, x + w / 2, y + 10, slot ? "hot" : "title");
    s.fill(x + 14, y + 28, w - 28, 1, slot ? [240, 184, 64] : [32, 80, 128]);

    const dev = slot ? slot.brand : app.input.promptDevice;
    if (slot) {
      s.textCentered("JOINED", x + w / 2, y + 40, "good");
      s.textCentered(slot.label, x + w / 2, y + 60, "normal");
      const suitName = SUIT_COLOURS[slot.suit]?.label ?? "Power";
      s.textCentered(`Suit: ${suitName}`, x + w / 2, y + 80, "title");
      // Un-join prompt inside the card using this player's exact Cancel button!
      const gx = x + 36, gy = y + 108;
      const gw = drawGlyph(s, "back", dev, gx, gy + 2);
      s.text("to leave / switch", gx + gw + 5, gy, "dim");
    } else {
      const promptDev = app.input.padCount() > 0 ? app.input.padBrand : app.input.promptDevice;
      s.textCentered("Waiting for player", x + w / 2, y + 42, "dim");
      const line1 = "Press";
      const line2 = "to join";
      const total = s.textWidth(line1) + 4 + (promptDev === "keyboard" ? 31 : 11) + 4 + s.textWidth(line2);
      let cx = Math.round(x + (w - total) / 2);
      s.text(line1, cx, y + 68, "normal");
      cx += s.textWidth(line1) + 4;
      cx += drawGlyph(s, "ok", promptDev, cx, y + 70) + 4;
      s.text(line2, cx, y + 68, "normal");
      const kbHint = this.hasKeyboard() >= 0
        ? "Enter: share keyboard"
        : promptDev === "keyboard" ? "or plug in a controller" : "or Enter for keyboard";
      s.textCentered(kbHint, x + w / 2, y + 104, "dim");
    }
  }

  draw(app: App, s: Surface): void {
    title(app, s, "COUCH CO-OP");
    this.drawSlot(app, s, 0, 26);
    this.drawSlot(app, s, 1, 248);

    if (this.ready()) {
      s.panel(130, 198, 220, 28, true);
      const pulse = Math.floor(app.t / 20) % 2 === 0 ? "hot" : "good";
      s.textCentered("Both ready! Confirm to continue", s.w / 2, 205, pulse);
    } else {
      const pads = app.input.padCount();
      const note = pads > 0
        ? `${pads} controller${pads === 1 ? "" : "s"} detected. Any player can un-join to swap.`
        : "Plug in controllers, or press Enter twice to share the keyboard.";
      s.textCentered(note, s.w / 2, 206, "dim");
    }

    const bar: [import("../glyphs.ts").PromptAction, string][] = this.ready()
      ? [["step", "Suit"], ["ok", "Continue"], ["back", "Leave"]]
      : [["ok", "Join"], ["back", this.slots[0] || this.slots[1] ? "Leave" : "Cancel"]];
    prompts(s, app.input.promptDevice, bar);
  }
}
