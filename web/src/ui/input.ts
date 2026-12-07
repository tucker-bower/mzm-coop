// One place for input: keyboard, controllers and the mouse (SOTN Co-op's widgets.py idea).
// Menus read actions; games read each player's GBA keys from their own device and buttons.
import { Key, type KeyName } from "../core.ts";
import { defaultControls, type Controls, type KeyLayout } from "../controls.ts";

export type Action = "up" | "down" | "left" | "right" | "ok" | "back" | "pageL" | "pageR" | "menu";

/** A player's device: the keyboard (a layout of it: all of it, or one half when two share
 * it), or a controller by its index. */
export type Device = { kind: "keyboard"; layout?: KeyLayout } | { kind: "pad"; index: number };

const MENU_KEYS: Record<string, Action> = {
  ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
  Enter: "ok", KeyX: "ok", Space: "ok", Escape: "back", KeyZ: "back", Backspace: "back",
  KeyQ: "pageL", KeyE: "pageR", KeyA: "pageL", KeyS: "pageR", F2: "menu",
};

export class Input {
  private down = new Set<string>();
  private pressedQueue: Action[] = [];
  private padPrev: boolean[][] = [];
  private repeat = new Map<Action, number>();
  /** The last text typed, for text fields (room codes, names). */
  typed: string[] = [];
  mouse = { x: -1, y: -1, clicked: false, moved: false, wheel: 0 };
  /** Set while a text field has focus: keys type instead of steering. */
  textMode = false;
  /** Presses of the co-op menu key (Escape, F2, or a controller's Home button) since last read. */
  private menuPresses = 0;
  /** Keys and controller buttons pressed since last taken, for binding them (Controls page). */
  private codes: string[] = [];
  /** Keys pressed since the last poll, and in the frame poll() last made: one-shot keys (F9). */
  private fresh = new Set<string>();
  private edges = new Set<string>();
  private buttons: number[] = [];

  constructor(target: Window) {
    target.addEventListener("keydown", (e) => {
      if (e.repeat) {
        if (this.textMode && e.key.length === 1) this.typed.push(e.key);
        return;
      }
      this.down.add(e.code);
      this.codes.push(e.code);
      this.fresh.add(e.code);
      if (this.codes.length > 8) this.codes.shift();
      if (e.code === "Escape" || e.code === "F2") this.menuPresses++;
      if (this.textMode && (e.key.length === 1 || e.key === "Backspace" || e.key === "Enter")) {
        this.typed.push(e.key === "Backspace" ? "\b" : e.key === "Enter" ? "\n" : e.key);
        if (e.key === "Backspace") e.preventDefault();
        return;
      }
      const a = MENU_KEYS[e.code];
      if (a) this.pressedQueue.push(a);
      if (e.code.startsWith("Arrow") || e.code === "Space" || e.code === "Backspace" || e.code === "Tab") e.preventDefault();
    });
    target.addEventListener("keyup", (e) => this.down.delete(e.code));
    target.addEventListener("blur", () => this.down.clear());
  }

  /** Wires the mouse to a canvas whose pixels are `scale` screen pixels each. */
  attachMouse(canvas: HTMLCanvasElement, toCanvas: (cx: number, cy: number) => [number, number]): void {
    canvas.addEventListener("mousemove", (e) => {
      const [x, y] = toCanvas(e.offsetX, e.offsetY);
      if (x !== this.mouse.x || y !== this.mouse.y) this.mouse.moved = true;
      this.mouse.x = x;
      this.mouse.y = y;
    });
    canvas.addEventListener("click", () => (this.mouse.clicked = true));
    canvas.addEventListener("wheel", (e) => {
      this.mouse.wheel += Math.sign(e.deltaY);
      e.preventDefault();
    }, { passive: false });
  }

  /** True once per press of the co-op menu key. */
  takeMenuPress(): boolean {
    const was = this.menuThisFrame;
    this.menuThisFrame = false;
    return was;
  }

  /** Set by poll() for the frame the menu key was pressed in, so old presses don't linger. */
  private menuThisFrame = false;

  /** True in the frame a key went down (once per press). */
  pressed(code: string): boolean {
    return this.edges.has(code);
  }

  isDown(code: string): boolean {
    return this.down.has(code);
  }

  pads(): (Gamepad | null)[] {
    return typeof navigator !== "undefined" && navigator.getGamepads ? [...navigator.getGamepads()] : [];
  }

  /** Called once per display frame: turns controller presses and held repeats into actions. */
  poll(): Action[] {
    const out = this.pressedQueue;
    this.pressedQueue = [];
    this.menuThisFrame = false;
    this.edges = this.fresh;
    this.fresh = new Set();
    const pads = this.pads();
    pads.forEach((p, i) => {
      if (!p) return;
      const prev = this.padPrev[i] ?? [];
      const now = p.buttons.map((b) => b.pressed);
      const ax = p.axes[0] ?? 0, ay = p.axes[1] ?? 0;
      now[12] ||= ay < -0.6; now[13] ||= ay > 0.6; now[14] ||= ax < -0.6; now[15] ||= ax > 0.6;
      const edge = (b: number) => now[b] && !prev[b];
      p.buttons.forEach((b, n) => b.pressed && !prev[n] && this.buttons.push(n));
      if (this.buttons.length > 8) this.buttons.splice(0, this.buttons.length - 8);
      if (edge(12)) out.push("up");
      if (edge(13)) out.push("down");
      if (edge(14)) out.push("left");
      if (edge(15)) out.push("right");
      if (edge(0)) out.push("ok");
      if (edge(1)) out.push("back");
      if (edge(4)) out.push("pageL");
      if (edge(5)) out.push("pageR");
      if (edge(16) || (now[8] && now[9] && (edge(8) || edge(9)))) {
        out.push("menu");
        this.menuPresses++;
      }
      this.padPrev[i] = now;
    });
    this.menuThisFrame = this.menuPresses > 0;
    this.menuPresses = 0;
    // Held directions repeat after a pause, as in the game's own menus.
    for (const [a, codes, padBtn] of [["up", "ArrowUp", 12], ["down", "ArrowDown", 13], ["left", "ArrowLeft", 14], ["right", "ArrowRight", 15]] as const) {
      const held = (!this.textMode && this.down.has(codes)) || pads.some((p, i) => p && this.padPrev[i]?.[padBtn]);
      const n = held ? (this.repeat.get(a) ?? 0) + 1 : 0;
      this.repeat.set(a, n);
      if (n > 18 && n % 5 === 0) out.push(a);
    }
    return out;
  }

  /** Keys pressed since the last call (key codes), and controller buttons: for binding. */
  takePresses(): { codes: string[]; buttons: number[] } {
    const out = { codes: this.codes, buttons: this.buttons };
    this.codes = [];
    this.buttons = [];
    return out;
  }

  /** A player's GBA keys this frame. */
  gbaKeys(device: Device, controls: Controls = defaultControls()): number {
    let bits = 0;
    if (device.kind === "keyboard") {
      const keys = controls[device.layout ?? "keys"];
      for (const k in keys) if (keys[k as KeyName].some((c) => this.down.has(c))) bits |= Key[k as KeyName];
      return bits;
    }
    const p = this.pads()[device.index];
    if (!p) return 0;
    const pad = controls.pad;
    for (const k in pad) if (pad[k as KeyName].some((b) => p.buttons[b]?.pressed)) bits |= Key[k as KeyName];
    const ax = p.axes[0] ?? 0, ay = p.axes[1] ?? 0;
    if (ax < -0.5) bits |= Key.Left;
    if (ax > 0.5) bits |= Key.Right;
    if (ay < -0.5) bits |= Key.Up;
    if (ay > 0.5) bits |= Key.Down;
    return bits;
  }

  /** Indices of connected controllers (may be sparse if one was unplugged). */
  padIndices(): number[] {
    return this.pads().flatMap((p, i) => (p ? [i] : []));
  }

  /** How many controllers are plugged in. */
  padCount(): number {
    return this.padIndices().length;
  }
}
