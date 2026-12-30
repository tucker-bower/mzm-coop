// A shared room's blocks (D42, D45). Players in one room see the same blocks:
// - Arriving: a room changes as it's played (a fight's walls and floor, blocks shot and not
//   yet reformed). The late one, the room's guest, asks its authority for the room's blocks;
//   the authority sends its background and clipdata maps; the guest's host sends its game the
//   blocks that differ (COOP_CMD_BLOCK, module/world.c).
// - Live, while both are there: each host compares its room's maps with the last frame's and
//   sends the cells that changed (a block shot, crumbling, reforming); the partner's host sends
//   them to its game. A cell set from the partner is taken as this game's, so it isn't sent back.
// Hatches are each game's own (they open and close as each Samus passes), except in a boss
// room, whose locked doors are the fight's.
// Whether a tank is there is each game's own too, whatever "Share tanks" says: with it on, the
// partner's tank arrives as an item and the module takes its block away (progress.ts). A hidden
// tank shot open is open for both (#67).
import type { Game } from "../core.ts";
import type { Mailbox, Presence } from "./mailbox.ts";
import * as G from "../generated/game.ts";

export interface BlocksAsk {
  t: "blocks?";
  /** area, room */
  a: number[];
}
export interface BlocksMsg {
  t: "blocks";
  a: number[];
  /** The room's size in blocks, and the first cell this part holds (row by row). */
  w: number;
  h: number;
  at: number;
  /** Background 1's blocks and the clipdata's, from `at`: little-endian u16s, base64. */
  bg1: string;
  clip: string;
}
/** Cells that changed in the sender's room this frame: [cell, bg1, clipdata] for each. */
export interface CellsMsg {
  t: "cells";
  a: number[];
  c: number[];
}
export type BlocksMessage = BlocksAsk | BlocksMsg | CellsMsg;
/** Cells in one live message: a block shot is 1 to 4, a power bomb's blast some dozens. */
export const CELLS_PER_MSG = 512;
/** How long a cell from the partner may take to reach this game (the commands wait for play). */
const PENDING_FRAMES = 120;

/** Cells in one message: 2 maps × 2 bytes each, in base64, keep it under 16 KB. */
export const BLOCKS_PER_MSG = 2048;

interface RoomMaps {
  w: number;
  h: number;
  bg1: Uint16Array;
  clip: Uint16Array;
}

/** This game's background 1 and clipdata maps, if the two are the same size. */
export function readMaps(game: Game): RoomMaps | null {
  const p = G.gBgPointersAndDimensions;
  const bgPtr = game.read32(p + 8), w = game.read16(p + 12), h = game.read16(p + 14);
  const clipPtr = game.read32(p + 24), cw = game.read16(p + 28), ch = game.read16(p + 30);
  if (!w || !h || w !== cw || h !== ch || bgPtr < 0x02000000 || clipPtr < 0x02000000) return null;
  const read = (at: number) => {
    const b = game.readBytes(at, w * h * 2);
    return new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  };
  return { w, h, bg1: read(bgPtr), clip: read(clipPtr) };
}

const toB64 = (a: Uint16Array) => {
  const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
export const fromB64 = (s: string): Uint16Array | null => {
  try {
    const t = atob(s);
    if (t.length % 2) return null;
    const out = new Uint16Array(t.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = t.charCodeAt(2 * i) | (t.charCodeAt(2 * i + 1) << 8);
    return out;
  } catch {
    return null;
  }
};

/** The cells of this room's hatches (each 1 × 4): each game's own. */
export function hatchCells(game: Game, w: number): Set<number> {
  const out = new Set<number>();
  for (let i = 0; i < G.HATCH_SLOTS; i++) {
    const at = G.gHatchData + i * G.HATCH_SIZE;
    if (!(game.read8(at) & 1)) continue;
    const x = game.read8(at + G.HATCH_X), y = game.read8(at + G.HATCH_Y);
    for (let j = 0; j < 4; j++) out.add((y + j) * w + x);
  }
  return out;
}

/** Whether a clipdata value is a tank's: hidden, in the open or underwater. */
export function isTankClip(game: Game, clip: number): boolean {
  // The game's behaviours run hidden, open, underwater, each with the same kinds in one order.
  const kinds = G.CLIP_BEHAVIOR_POWER_BOMB_TANK - G.CLIP_BEHAVIOR_ENERGY_TANK + 1;
  const b = game.read16(game.read32(G.gTilemapAndClipPointers + G.TC_CLIP_BEHAVIORS) + 2 * clip);
  return b >= G.CLIP_BEHAVIOR_ENERGY_TANK - kinds && b <= G.CLIP_BEHAVIOR_POWER_BOMB_TANK + kinds;
}

export class RoomBlocks {
  send: (m: BlocksMessage) => void = () => {};
  stats = { asked: 0, answered: 0, set: 0, sentCells: 0 };
  /** The room this game is in (area << 8 | room), and whether it has asked there. */
  private roomKey = -1;
  private asked = false;
  /** This room's maps as last sent or set, while the partner is here too. */
  private last: RoomMaps | null = null;
  /** Cells sent to this game from the partner's and not yet in it: not ours to send. */
  private pending = new Map<number, number>();
  private lastAnswer = -100;
  private frames = 0;

  newLink(): void {
    this.asked = false;
    this.last = null;
    this.pending.clear();
    this.lastAnswer = -100;
  }

  /** Each frame: the late one asks for the room's blocks; both send what changed. */
  step(game: Game, me: Presence, partner: Presence | null, role: number, playing: boolean): void {
    this.frames++;
    if (!me.valid) return;
    const key = (me.area << 8) | me.room;
    if (key !== this.roomKey) {
      this.roomKey = key;
      this.asked = false;
      this.last = null;
      this.pending.clear();
    }
    if (!partner?.valid || partner.area !== me.area || partner.room !== me.room) {
      this.last = null;
      return;
    }
    if (!this.asked && role === G.COOP_ROLE_GUEST) {
      this.asked = true;
      this.stats.asked++;
      this.send({ t: "blocks?", a: [me.area, me.room] });
    }
    if (!playing) return;
    const maps = readMaps(game);
    if (!maps) return;
    const last = this.last;
    this.last = maps;
    if (!last || last.w !== maps.w || last.h !== maps.h) return;
    const hatches = me.boss ? null : hatchCells(game, maps.w);
    let c: number[] = [];
    for (const [i, left] of this.pending) {
      // The partner's, on its way in: in, it's this game's; not yet, it's not a change of ours.
      if (maps.bg1[i] === last.bg1[i] && maps.clip[i] === last.clip[i]) this.pending.delete(i);
      else if (left > 1) {
        this.pending.set(i, left - 1);
        maps.bg1[i] = last.bg1[i];
        maps.clip[i] = last.clip[i];
      } else this.pending.delete(i);
    }
    for (let i = 0; i < maps.bg1.length; i++) {
      if (maps.bg1[i] === last.bg1[i] && maps.clip[i] === last.clip[i]) continue;
      if (hatches?.has(i)) continue;
      c.push(i, maps.bg1[i], maps.clip[i]);
      if (c.length === CELLS_PER_MSG * 3) {
        this.sendCells(me, c);
        c = [];
      }
    }
    if (c.length) this.sendCells(me, c);
  }

  private sendCells(me: Presence, c: number[]): void {
    this.stats.sentCells += c.length / 3;
    this.send({ t: "cells", a: [me.area, me.room], c });
  }

  /** A cell from the partner: to this game, if it differs, and taken as ours. */
  private set(game: Game, mailbox: Mailbox, maps: RoomMaps, room: number, c: number, bg1: number, clip: number): void {
    // A tank taken in one game only: each keeps its own.
    if (clip !== maps.clip[c] && isTankClip(game, clip) !== isTankClip(game, maps.clip[c])) return;
    if (this.last && this.last.w === maps.w && this.last.h === maps.h) {
      this.last.bg1[c] = bg1;
      this.last.clip[c] = clip;
    }
    if (bg1 === maps.bg1[c] && clip === maps.clip[c]) return;
    this.pending.set(c, PENDING_FRAMES);
    const x = c % maps.w, y = Math.floor(c / maps.w);
    if (x > 255 || y > 255) return;
    mailbox.command(G.COOP_CMD_BLOCK, x, y, bg1 & 0xff, bg1 >> 8, clip & 0xff, clip >> 8, room);
    this.stats.set++;
  }

  /** The partner's question (answered with this game's maps, if it's in that room), answer or cells. */
  receive(m: BlocksMessage, game: Game, mailbox: Mailbox, me: Presence | null, role: number = G.COOP_ROLE_GUEST): void {
    if (!me?.valid || m.a[0] !== me.area || m.a[1] !== me.room) return;
    const maps = readMaps(game);
    if (!maps) return;
    if (m.t === "cells") {
      const hatches = me.boss ? null : hatchCells(game, maps.w);
      for (let i = 0; i + 2 < m.c.length; i += 3) {
        if (m.c[i] < maps.bg1.length && !hatches?.has(m.c[i])) this.set(game, mailbox, maps, me.room, m.c[i], m.c[i + 1], m.c[i + 2]);
      }
      return;
    }
    if (m.t === "blocks?") {
      if (this.frames - this.lastAnswer < 30) return;
      this.lastAnswer = this.frames;
      this.stats.answered++;
      for (let at = 0; at < maps.w * maps.h; at += BLOCKS_PER_MSG) {
        const end = Math.min(at + BLOCKS_PER_MSG, maps.w * maps.h);
        this.send({ t: "blocks", a: [me.area, me.room], w: maps.w, h: maps.h, at,
          bg1: toB64(maps.bg1.subarray(at, end)), clip: toB64(maps.clip.subarray(at, end)) });
      }
      return;
    }
    if (role !== G.COOP_ROLE_GUEST) return;
    if (m.w !== maps.w || m.h !== maps.h) return;
    const bg1 = fromB64(m.bg1), clip = fromB64(m.clip);
    if (!bg1 || !clip || bg1.length !== clip.length || m.at + bg1.length > maps.w * maps.h) return;
    const hatches = me.boss ? null : hatchCells(game, maps.w);
    for (let i = 0; i < bg1.length; i++) {
      if (!hatches?.has(m.at + i)) this.set(game, mailbox, maps, me.room, m.at + i, bg1[i], clip[i]);
    }
  }
}
