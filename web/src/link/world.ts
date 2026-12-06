// The shared world (D43, as sotn-coop's D21): the story's events, the scenes seen, the explored
// map, the maps downloaded at map stations and the hatches opened. Each is a bit set in the
// game's memory, and a union that only grows (D26), so this host reads its game's twice a
// second and sends the partner whatever bits they don't have yet; the partner's come in as
// COOP_CMD_WORLD, a word at a time (module/shared_world.c). Sending a word twice changes
// nothing, so catching up is sending everything again: on a new link, and to our own game
// whenever a file starts. Always on: two games that disagree about the world can't be
// played together (sotn-coop's D190).
import type { Game } from "../core.ts";
import type { Mailbox } from "./mailbox.ts";
import * as G from "../generated/game.ts";

/** Words of each kind, as [kind, word, bits]: the bits are "on" (for hatches: opened). */
export type Word = [number, number, number];
export interface WorldMsg {
  t: "world";
  w: Word[];
}

/** Each kind's words, where they are, and how they're read as "on". */
interface Kind {
  kind: number;
  words: number;
  at: number;
  read: (g: Game, at: number) => number;
}
const u32 = (g: Game, at: number) => g.read32(at) >>> 0;
export const KINDS: Kind[] = [
  { kind: G.COOP_WORLD_EVENTS, words: 8, at: G.gEventsTriggered, read: u32 },
  { kind: G.COOP_WORLD_SCENES, words: 1, at: G.gInGameCutscenesTriggered, read: u32 },
  { kind: G.COOP_WORLD_MAP, words: G.WORLD_AREAS * G.MINIMAP_SIZE, at: G.VISITED_MINIMAP_TILES, read: u32 },
  // The game's hatch bits are cleared when opened: ours are set.
  { kind: G.COOP_WORLD_HATCHES, words: G.WORLD_AREAS * G.HATCH_WORDS, at: G.HATCHES_OPENED, read: (g, at) => ~g.read32(at) >>> 0 },
  { kind: G.COOP_WORLD_MAP_STATIONS, words: 1, at: G.gEquipment + G.EQ_MAP_STATUS, read: (g, at) => g.read8(at) & ((1 << G.WORLD_AREAS) - 1) },
];
/** Events that are each file's own: its difficulty, and where Deorem is (module/shared_world.c). */
export const PRIVATE_EVENTS = [0, G.EVENT_EASY, G.EVENT_HARD, G.EVENT_DEOREM_FIRST, G.EVENT_DEOREM_SECOND]
  .reduce((m, e) => m | (1 << e), 0) >>> 0;
const kindOf = new Map(KINDS.map((k) => [k.kind, k]));

/** Whether a word from the wire names a real word of a real kind. */
export const validWord = (w: unknown): w is Word =>
  Array.isArray(w) && w.length === 3 && w.every((v) => Number.isInteger(v)) &&
  kindOf.has(w[0]) && w[1] >= 0 && w[1] < kindOf.get(w[0])!.words && w[2] >= 0 && w[2] <= 0xffffffff;

const READ_EVERY = 30;
const SAME_FILE = new Set([G.GM_INGAME, G.GM_MAP_SCREEN, G.GM_CUTSCENE]);

export class SharedWorld {
  send: (m: WorldMsg) => void = () => {};
  /** Bits the partner has: told us, or we told them. Ours to send are the rest. */
  private theirs = new Map<string, number>();
  /** The partner's, given to our game again whenever a file starts. */
  private given = new Map<string, number>();
  private lastMode = -1;
  private t = 0;
  stats = { sent: 0, taken: 0 };
  /** Bits not to give the partner yet (an escape's "escaped" events, D46). */
  withheld: (kind: number, word: number) => number = () => 0;

  /** A new link: tell the partner everything, as they may have nothing (or a different file). */
  newLink(): void {
    this.theirs.clear();
    this.t = READ_EVERY - 1;
  }

  /** Each frame, after the game ran. */
  step(game: Game, mailbox: Mailbox, mainMode: number, linked: boolean): void {
    if (mainMode === G.GM_INGAME && !SAME_FILE.has(this.lastMode)) {
      // A file has started: the partner's world goes into it again.
      for (const [k, bits] of this.given) {
        const [kind, word] = k.split(":").map(Number);
        mailbox.command(G.COOP_CMD_WORLD, kind, word, ...le(bits));
      }
      this.t = READ_EVERY - 1;
    }
    this.lastMode = mainMode;
    if (mainMode !== G.GM_INGAME || !linked || ++this.t < READ_EVERY) return;
    this.t = 0;
    const out: Word[] = [];
    for (const k of KINDS) {
      for (let i = 0; i < k.words; i++) {
        let bits = k.read(game, k.at + 4 * i);
        if (k.kind === G.COOP_WORLD_EVENTS && i === 0) bits = (bits & ~PRIVATE_EVENTS) >>> 0;
        bits = (bits & ~this.withheld(k.kind, i)) >>> 0;
        const key = `${k.kind}:${i}`;
        const fresh = (bits & ~(this.theirs.get(key) ?? 0)) >>> 0;
        if (!fresh) continue;
        this.theirs.set(key, ((this.theirs.get(key) ?? 0) | fresh) >>> 0);
        out.push([k.kind, i, fresh]);
      }
    }
    if (out.length) {
      this.stats.sent += out.length;
      this.send({ t: "world", w: out });
    }
  }

  /** The partner's: into our game, when it's next in play. */
  receive(m: WorldMsg, mailbox: Mailbox): void {
    for (const [kind, word, bits] of m.w) {
      const key = `${kind}:${word}`;
      const fresh = (bits & ~(this.given.get(key) ?? 0)) >>> 0;
      this.theirs.set(key, ((this.theirs.get(key) ?? 0) | bits) >>> 0);
      if (!fresh) continue;
      this.given.set(key, ((this.given.get(key) ?? 0) | bits) >>> 0);
      this.stats.taken++;
      mailbox.command(G.COOP_CMD_WORLD, kind, word, ...le(fresh));
    }
  }
}

const le = (v: number) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
