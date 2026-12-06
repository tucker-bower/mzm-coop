// A boss room's blocks (D42): a fight changes its room (the Acid Worm's pit floor, Deorem's
// walls). A partner who arrives mid-fight (going to their partner from the map, D40) loaded
// the room as it was. So the late one, the room's guest, asks its authority for the room's
// blocks; the authority sends its background and clipdata maps; the guest's host sends the
// blocks that differ to its game (COOP_CMD_BLOCK, module/world.c). Players who come in
// together (D35) have the same room, and nothing differs.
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
export type BlocksMessage = BlocksAsk | BlocksMsg;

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

export class RoomBlocks {
  send: (m: BlocksMessage) => void = () => {};
  stats = { asked: 0, answered: 0, set: 0 };
  /** The room this game is in (area << 8 | room), and whether it has asked there. */
  private roomKey = -1;
  private asked = false;

  newLink(): void {
    this.asked = false;
  }

  /** Each frame: the late one in a boss room asks for its blocks. */
  step(me: Presence, partner: Presence | null, role: number): void {
    if (!me.valid) return;
    const key = (me.area << 8) | me.room;
    if (key !== this.roomKey) {
      this.roomKey = key;
      this.asked = false;
    }
    if (this.asked || role !== G.COOP_ROLE_GUEST || !partner?.valid || !partner.boss) return;
    if (partner.area !== me.area || partner.room !== me.room) return;
    this.asked = true;
    this.stats.asked++;
    this.send({ t: "blocks?", a: [me.area, me.room] });
  }

  /** The partner's question (answered with this game's maps, if it's in that room) or answer. */
  receive(m: BlocksMessage, game: Game, mailbox: Mailbox, me: Presence | null): void {
    if (!me?.valid || m.a[0] !== me.area || m.a[1] !== me.room) return;
    const maps = readMaps(game);
    if (!maps) return;
    if (m.t === "blocks?") {
      this.stats.answered++;
      for (let at = 0; at < maps.w * maps.h; at += BLOCKS_PER_MSG) {
        const end = Math.min(at + BLOCKS_PER_MSG, maps.w * maps.h);
        this.send({ t: "blocks", a: [me.area, me.room], w: maps.w, h: maps.h, at,
          bg1: toB64(maps.bg1.subarray(at, end)), clip: toB64(maps.clip.subarray(at, end)) });
      }
      return;
    }
    if (m.w !== maps.w || m.h !== maps.h) return;
    const bg1 = fromB64(m.bg1), clip = fromB64(m.clip);
    if (!bg1 || !clip || bg1.length !== clip.length || m.at + bg1.length > maps.w * maps.h) return;
    for (let i = 0; i < bg1.length; i++) {
      const c = m.at + i;
      if (bg1[i] === maps.bg1[c] && clip[i] === maps.clip[c]) continue;
      const x = c % maps.w, y = Math.floor(c / maps.w);
      if (x > 255 || y > 255) continue;
      mailbox.command(G.COOP_CMD_BLOCK, x, y, bg1[i] & 0xff, bg1[i] >> 8, clip[i] & 0xff, clip[i] >> 8, me.room);
      this.stats.set++;
    }
  }
}
