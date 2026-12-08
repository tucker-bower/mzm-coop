// The wire protocol (docs/link-protocol.md). Two channels between a pair of players:
// - fast: unordered, never resent. Presence, 60 times a second, and pings.
// - reliable: ordered and resent. HELO, START, events (M2) and BYE, as JSON.
// Nothing from the network is trusted: a malformed or oversized message is dropped.

import type { ProgressMsg } from "./progress.ts";
import type { HitMsg } from "./enemies.ts";
import { ON_THE_WAY, type TogetherMsg } from "./together.ts";
import type { SavedMsg } from "./joint_save.ts";
import { CELLS_PER_MSG, type BlocksMessage } from "./room_blocks.ts";
import { validBroken, BROKEN_PER_MSG, type BrokenMsg } from "./never_reform.ts";
import { validEscape, type EscapeMsg } from "./escape.ts";
import { validWord, type WorldMsg } from "./world.ts";
import { sanitizeRules, SUIT_COLOURS } from "../settings.ts";
import { sanitizeRandoSettings, type Settings as RandoSettings } from "../rando/fill.ts";

export const PROTOCOL = 14;

/** Fast messages: the first byte is the type. */
export const Fast = { PRES: 1, PING: 2, PONG: 3, SNAP: 4 } as const;
/** PRES: type, u32 sequence, u16 frames in this room, u8 enemies verdict (enemies.ts), u8 the
 *  scene playing (together.ts), CoopSamus, then PRES_INPT_FRAMES u16 GBA button masks (newest first). */
export const PRES_HEAD = 9;
export const PRES_INPT_FRAMES = 8;
export const PRES_INPT_BYTES = PRES_INPT_FRAMES * 2;

export interface Helo {
  t: "helo";
  v: number;
  /** SHA-1 of the co-op ROM: partners must run the same one (a randomized seed included). */
  rom: string;
  name: string;
  suit: number;
  /** The host's adventure settings; a joiner's are ignored. */
  rules?: Record<string, number>;
  host: boolean;
  /** The randomizer seed this game is (D66), if it is one: a joiner can switch to it. */
  rando?: string;
  /** The randomizer seed's settings (#28), sent with `rando` so partners generate the same ROM. */
  randoSettings?: RandoSettings;
  /** Shared World identifier & name (#42) so returning joiners auto-match their local save. */
  worldId?: string;
  worldName?: string;
}

export type Reliable =
  | Helo
  | { t: "start" }
  | { t: "rules"; rules: Record<string, number> }
  | { t: "chat"; text: string }
  | { t: "bye"; reason?: string }
  | ProgressMsg
  | HitMsg
  | TogetherMsg
  | SavedMsg
  | BlocksMessage
  | WorldMsg
  | BrokenMsg
  | EscapeMsg;

/** A link to one partner, whatever carries it. */
export interface Link {
  sendReliable(msg: Reliable): void;
  sendFast(data: Uint8Array): void;
  onReliable: (msg: Reliable) => void;
  onFast: (data: Uint8Array) => void;
  onClose: (reason: string) => void;
  close(reason?: string): void;
  readonly open: boolean;
}

const MAX_RELIABLE = 16 * 1024;

const KNOWN = new Set(["helo", "start", "rules", "chat", "bye", "item", "abil", "sync", "hit", "pull", "pulled", "saved", "blocks?", "blocks", "cells", "world", "broken", "escape"]);
const ITEM_FIELDS = ["area", "room", "type", "x", "y"] as const;
const isInt = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;

export function parseReliable(text: string): Reliable | null {
  if (text.length > MAX_RELIABLE) return null;
  try {
    const m = JSON.parse(text) as Reliable;
    if (!m || typeof m !== "object" || Array.isArray(m) || !KNOWN.has((m as { t: unknown }).t as string)) return null;
    if (m.t === "chat" && (typeof m.text !== "string" || m.text.length > 200)) return null;
    if (m.t === "bye" && m.reason !== undefined && (typeof m.reason !== "string" || m.reason.length > 120)) return null;
    if (m.t === "rules") {
      const clean = sanitizeRules(m.rules);
      if (!clean) return null;
      m.rules = clean;
    }
    const bytes = (a: unknown, n: number) => Array.isArray(a) && a.length === n && a.every((v) => isInt(v, 0, 255));
    if (m.t === "item" && (!ITEM_FIELDS.every((f) => isInt(m[f], 0, 255)) || m.area >= 7)) return null;
    if (m.t === "abil" && !bytes(m.bits, 4)) return null;
    if (m.t === "hit" && !bytes(m.a, 7)) return null;
    if (m.t === "pull" && (!bytes(m.a, 3) || m.a[0] >= 7 || (m.a[2] !== 0 && !ON_THE_WAY.has(m.a[2])))) return null;
    if (m.t === "pulled" && typeof m.ok !== "boolean") return null;
    if (m.t === "saved" && (!bytes(m.a, 2) || m.a[0] >= 7 || !isInt(m.r, 0, 1) || !Array.isArray(m.bg) || m.bg.length !== 8 || !m.bg.every((v) => isInt(v, 0, 0xffff)))) return null;
    if (m.t === "world" && (!Array.isArray(m.w) || m.w.length > 512 || !m.w.every(validWord))) return null;
    if (m.t === "escape" && !validEscape(m)) return null;
    if (m.t === "broken" && (!Array.isArray(m.b) || m.b.length > BROKEN_PER_MSG || !m.b.every(validBroken))) return null;
    if (m.t === "blocks?" && (!bytes(m.a, 2) || m.a[0] >= 7)) return null;
    if (m.t === "cells" && (!bytes(m.a, 2) || m.a[0] >= 7 || !Array.isArray(m.c) || m.c.length % 3 || m.c.length > 3 * CELLS_PER_MSG ||
      !m.c.every((v) => isInt(v, 0, 0xffff)))) return null;
    if (m.t === "blocks" && (!bytes(m.a, 2) || m.a[0] >= 7 || !isInt(m.w, 1, 255) || !isInt(m.h, 1, 255) || !isInt(m.at, 0, 255 * 255) ||
      typeof m.bg1 !== "string" || typeof m.clip !== "string" || m.bg1.length > 12000 || m.clip.length > 12000)) return null;
    if (m.t === "sync" && (!bytes(m.bits, 4) || !Array.isArray(m.items) || m.items.length > 7 * 64 || !m.items.every((i) => bytes(i, 5) && i[0] < 7))) return null;
    if (m.t === "helo") {
      if (!isInt(m.v, 0, 1000) || typeof m.rom !== "string" || m.rom.length > 128 || typeof m.name !== "string" ||
        !isInt(m.suit, 0, SUIT_COLOURS.length - 1) || typeof m.host !== "boolean") return null;
      if (m.rules !== undefined) {
        const clean = sanitizeRules(m.rules);
        if (!clean) return null;
        m.rules = clean;
      }
      if (m.rando !== undefined && (typeof m.rando !== "string" || m.rando.length > 64)) return null;
      if (m.randoSettings !== undefined) {
        const clean = sanitizeRandoSettings(m.randoSettings);
        if (!clean || !m.rando) return null;
        m.randoSettings = clean;
      }
      if (m.worldId !== undefined && (typeof m.worldId !== "string" || m.worldId.length === 0 || m.worldId.length > 64)) return null;
      if (m.worldName !== undefined && (typeof m.worldName !== "string" || m.worldName.length > 32)) return null;
      m.name = m.name.slice(0, 12);
    }
    return m;
  } catch {
    return null;
  }
}

/** Two links joined in one page: the couch, and the harness. Messages arrive on the next
 *  frame, or `delay` frames after that (the harness's stand-in for a slow connection). */
export function localPair(delay = 0): [Link, Link] {
  class Local implements Link {
    peer!: Local;
    open = true;
    inbox: { wait: number; f: () => void }[] = [];
    onReliable: (m: Reliable) => void = () => {};
    onFast: (d: Uint8Array) => void = () => {};
    onClose: (r: string) => void = () => {};
    sendReliable(m: Reliable) {
      const text = JSON.stringify(m);
      this.peer.inbox.push({ wait: delay, f: () => {
        const p = parseReliable(text);
        if (p) this.peer.onReliable(p);
      } });
    }
    sendFast(d: Uint8Array) {
      const copy = d.slice();
      this.peer.inbox.push({ wait: delay, f: () => this.peer.onFast(copy) });
    }
    close(reason = "closed") {
      if (!this.open) return;
      this.open = false;
      this.peer.open = false;
      this.peer.onClose(reason);
    }
  }
  const a = new Local(), b = new Local();
  a.peer = b;
  b.peer = a;
  return [a, b];
}

/** Delivers what a local link has queued. Call once a frame. */
export function pump(link: Link): void {
  const l = link as unknown as { inbox?: { wait: number; f: () => void }[]; pump?: () => void };
  if (l.pump) return l.pump();
  if (!l.inbox) return;
  const due = l.inbox.filter((m) => m.wait-- <= 0);
  l.inbox = l.inbox.filter((m) => m.wait >= 0);
  for (const m of due) m.f();
}
