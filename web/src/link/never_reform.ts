// Blocks that never reform (D45): broken in either game, broken in both, as the rest of the
// world (D43). The game keeps them per area, as (x, y) pairs under a (0, room) marker, the
// current room's last (module/broken_blocks.c). The host reads its game's lists twice a second
// in play and sends the blocks the partner lacks; the partner's go to its game as
// COOP_CMD_BROKEN, and again whenever a file starts.
import type { Game } from "../core.ts";
import type { Mailbox } from "./mailbox.ts";
import * as G from "../generated/game.ts";

/** [area, room, x, y] */
export type Broken = [number, number, number, number];
export interface BrokenMsg {
  t: "broken";
  b: Broken[];
}
export const validBroken = (b: unknown): b is Broken =>
  Array.isArray(b) && b.length === 4 && b.every((v) => Number.isInteger(v) && v >= 0 && v <= 255) &&
  b[0] < G.WORLD_AREAS && b[2] > 0 && b[3] > 0;
/** Blocks in one message: an area holds at most 256 entries. */
export const BROKEN_PER_MSG = 512;

/** This game's broken blocks, read from its lists (only while it plays: a door merges them). */
export function readBroken(game: Game): Broken[] {
  const out: Broken[] = [];
  const here = game.read8(G.gCurrentArea), room = game.read8(G.gCurrentRoom);
  for (let area = 0; area < G.WORLD_AREAS; area++) {
    const list = game.readBytes(G.NEVER_REFORM_LISTS + area * G.NEVER_REFORM_SIZE, G.NEVER_REFORM_SIZE);
    const n = game.read8(G.gNumberOfNeverReformBlocks + area) * 2;
    let r = -1;
    for (let i = 0; i + 1 < n; i += 2) {
      if (list[i] === 0) r = list[i + 1];
      else if (r >= 0) out.push([area, r, list[i], list[i + 1]]);
    }
    if (area !== here) continue;
    for (let i = n; i + 1 < list.length && list[i] !== 0xff; i += 2) if (list[i] && list[i + 1]) out.push([area, room, list[i], list[i + 1]]);
  }
  return out;
}

const READ_EVERY = 30;
const SAME_FILE = new Set([G.GM_INGAME, G.GM_MAP_SCREEN, G.GM_CUTSCENE]);
const key = (b: Broken) => b.join(":");

export class NeverReform {
  send: (m: BrokenMsg) => void = () => {};
  /** Blocks the partner has: told us, or we told them. */
  private theirs = new Set<string>();
  /** The partner's, given to our game again whenever a file starts. */
  private given = new Map<string, Broken>();
  private lastMode = -1;
  private t = 0;
  stats = { sent: 0, taken: 0 };

  newLink(): void {
    this.theirs.clear();
    this.t = READ_EVERY - 1;
  }

  /** Each frame, after the game ran. */
  step(game: Game, mailbox: Mailbox, mainMode: number, playing: boolean, linked: boolean): void {
    if (mainMode === G.GM_INGAME && !SAME_FILE.has(this.lastMode)) {
      for (const b of this.given.values()) mailbox.command(G.COOP_CMD_BROKEN, ...b);
      this.t = READ_EVERY - 1;
    }
    this.lastMode = mainMode;
    if (!playing || !linked || ++this.t < READ_EVERY) return;
    this.t = 0;
    const out = readBroken(game).filter((b) => !this.theirs.has(key(b)));
    for (const b of out) this.theirs.add(key(b));
    for (let i = 0; i < out.length; i += BROKEN_PER_MSG) {
      this.stats.sent += Math.min(BROKEN_PER_MSG, out.length - i);
      this.send({ t: "broken", b: out.slice(i, i + BROKEN_PER_MSG) });
    }
  }

  receive(m: BrokenMsg, mailbox: Mailbox): void {
    for (const b of m.b) {
      if (b[0] >= 7) continue;
      const k = key(b);
      if (this.theirs.size < 7 * 512) this.theirs.add(k);
      if (this.given.has(k) || this.given.size >= 7 * 256) continue;
      this.given.set(k, b);
      this.stats.taken++;
      mailbox.command(G.COOP_CMD_BROKEN, ...b);
    }
  }
}
