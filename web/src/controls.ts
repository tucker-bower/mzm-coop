// Which keys and buttons play (D56): four layouts, each rebindable on the Controls page.
//   keys     the keyboard, for a player who has it to themselves (mGBA's defaults)
//   shared1  the keyboard's left half, for player 1 when two share it on the couch
//   shared2  its right half, for player 2
//   pad      any standard controller, by button position
// Pure: no DOM, so the harness checks it without a browser.
import type { KeyName } from "./core.ts";

export type KeyBindings = Record<KeyName, string[]>;
export type PadBindings = Record<KeyName, number[]>;
export type KeyLayout = "keys" | "shared1" | "shared2";
export type Layout = KeyLayout | "pad";

export interface Controls {
  keys: KeyBindings;
  shared1: KeyBindings;
  shared2: KeyBindings;
  pad: PadBindings;
}

/** The GBA's keys, in the order the Controls page lists them, with what each does in the game. */
export const GBA_KEYS: { key: KeyName; label: string }[] = [
  { key: "Up", label: "Up" }, { key: "Down", label: "Down" }, { key: "Left", label: "Left" }, { key: "Right", label: "Right" },
  { key: "A", label: "A (jump)" }, { key: "B", label: "B (shoot)" }, { key: "L", label: "L (aim)" }, { key: "R", label: "R (missiles)" },
  { key: "Start", label: "Start (pause)" }, { key: "Select", label: "Select (weapon)" },
];

/** mGBA's keyboard defaults, which many GBA players already know. */
export const DEFAULT_KEYS: KeyBindings = {
  A: ["KeyX"], B: ["KeyZ"], L: ["KeyA"], R: ["KeyS"], Start: ["Enter"], Select: ["Backspace", "ShiftRight"],
  Up: ["ArrowUp"], Down: ["ArrowDown"], Left: ["ArrowLeft"], Right: ["ArrowRight"],
};

/** Two on one keyboard (agent-default): player 1 on WASD with the keys around it... */
export const DEFAULT_SHARED1: KeyBindings = {
  Up: ["KeyW"], Down: ["KeyS"], Left: ["KeyA"], Right: ["KeyD"],
  A: ["KeyG"], B: ["KeyF"], L: ["KeyQ"], R: ["KeyE"], Start: ["Digit1"], Select: ["Digit2"],
};

/** ...and player 2 on the arrows, with the keys left of them. */
export const DEFAULT_SHARED2: KeyBindings = {
  Up: ["ArrowUp"], Down: ["ArrowDown"], Left: ["ArrowLeft"], Right: ["ArrowRight"],
  A: ["KeyL"], B: ["KeyK"], L: ["KeyI"], R: ["KeyO"], Start: ["Enter"], Select: ["Backspace"],
};

/** The standard controller layout, read by button position (SOTN Co-op D202). */
export const DEFAULT_PAD: PadBindings = {
  A: [0], B: [2, 1], L: [4, 6], R: [5, 7], Start: [9], Select: [8],
  Up: [12], Down: [13], Left: [14], Right: [15],
};

/** Keys that can't be bound: the co-op menu's, and ones the browser keeps. */
export const RESERVED_CODES = new Set(["Escape", "F2", "F1", "F9", "F5", "F11", "F12", "Tab", "MetaLeft", "MetaRight"]);
/** The controller's Home button opens the co-op menu. */
export const RESERVED_BUTTONS = new Set([16]);

const copyKeys = (b: KeyBindings): KeyBindings => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, [...v]])) as KeyBindings;
const copyPad = (b: PadBindings): PadBindings => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, [...v]])) as PadBindings;

export function defaultControls(): Controls {
  return { keys: copyKeys(DEFAULT_KEYS), shared1: copyKeys(DEFAULT_SHARED1), shared2: copyKeys(DEFAULT_SHARED2), pad: copyPad(DEFAULT_PAD) };
}

/** Controls as stored, made whole: anything missing or malformed is the default. */
export function loadControls(raw: unknown): Controls {
  const out = defaultControls();
  if (!raw || typeof raw !== "object") return out;
  const r = raw as Record<string, unknown>;
  for (const layout of ["keys", "shared1", "shared2", "pad"] as const) {
    const l = r[layout];
    if (!l || typeof l !== "object") continue;
    for (const { key } of GBA_KEYS) {
      const v = (l as Record<string, unknown>)[key];
      if (!Array.isArray(v)) continue;
      if (layout === "pad") {
        const buttons = v.filter((b): b is number => Number.isInteger(b) && b >= 0 && b < 32 && !RESERVED_BUTTONS.has(b));
        out.pad[key] = buttons.slice(0, 4);
      } else {
        const codes = v.filter((c): c is string => typeof c === "string" && c.length > 0 && c.length < 32 && !RESERVED_CODES.has(c));
        out[layout][key] = codes.slice(0, 4);
      }
    }
  }
  return out;
}

/** The layouts that are played at once with `layout`, so mustn't share a key with it. */
const together = (layout: KeyLayout): KeyLayout[] => (layout === "keys" ? ["keys"] : ["shared1", "shared2"]);

/**
 * Binds `key` in `layout` to just this key code or button. It comes off any other GBA key
 * that had it, in this layout and in one played beside it (the other half of a shared
 * keyboard). Returns false for a reserved key or button.
 */
export function bind(c: Controls, layout: Layout, key: KeyName, input: string | number): boolean {
  if (layout === "pad") {
    if (typeof input !== "number" || RESERVED_BUTTONS.has(input)) return false;
    for (const k in c.pad) c.pad[k as KeyName] = c.pad[k as KeyName].filter((b) => b !== input);
    c.pad[key] = [input];
    return true;
  }
  if (typeof input !== "string" || RESERVED_CODES.has(input)) return false;
  for (const l of together(layout)) for (const k in c[l]) c[l][k as KeyName] = c[l][k as KeyName].filter((x) => x !== input);
  c[layout][key] = [input];
  return true;
}

/** A layout back to its defaults. */
export function resetLayout(c: Controls, layout: Layout): void {
  const d = defaultControls();
  if (layout === "pad") c.pad = d.pad;
  else c[layout] = d[layout];
}

const NAMES: Record<string, string> = {
  ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right", Backspace: "Bksp", Enter: "Enter",
  Space: "Space", ShiftLeft: "L.Shift", ShiftRight: "R.Shift", ControlLeft: "L.Ctrl", ControlRight: "R.Ctrl",
  AltLeft: "L.Alt", AltRight: "R.Alt", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/",
  BracketLeft: "[", BracketRight: "]", Backslash: "\\", Minus: "-", Equal: "=", Backquote: "`", CapsLock: "Caps",
};
const PAD_NAMES = ["Bottom", "Right", "Left", "Top", "LB", "RB", "LT", "RT", "Back", "Start", "L3", "R3", "D-Up", "D-Down", "D-Left", "D-Right"];

/** A key code as a player reads it: "KeyX" is X, "ArrowUp" is Up. */
export function keyName(code: string): string {
  if (NAMES[code]) return NAMES[code];
  const m = /^(?:Key|Digit)(.)$/.exec(code) ?? /^Numpad(.+)$/.exec(code);
  if (m) return code.startsWith("Numpad") ? `Num ${m[1]}` : m[1];
  return code;
}

export function buttonName(b: number): string {
  return PAD_NAMES[b] ?? `Button ${b}`;
}

/** What a GBA key is on in a layout, for the Controls page. */
export function describeBinding(c: Controls, layout: Layout, key: KeyName): string {
  const names = layout === "pad" ? c.pad[key].map(buttonName) : c[layout][key].map(keyName);
  return names.length ? names.join(" or ") : "(none)";
}
