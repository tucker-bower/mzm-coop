// Escapes together (D46, module/escape.c): each host tells the other its game's escape four
// times a second (time left, running, failed, which ships it has boarded); the partner's go to
// this game as COOP_CMD_ESCAPE. While the partner's escape runs, our "escaped" events aren't
// theirs yet: the shared world (D43) holds them back, or their timer would stop with them
// still inside.
import type { Game } from "../core.ts";
import type { Mailbox } from "./mailbox.ts";
import * as G from "../generated/game.ts";

export interface EscapeMsg {
  t: "escape";
  /** Time left, in hundredths of a second. */
  l: number;
  /** COOP_ESCAPE_* bits. */
  s: number;
}
export const MAX_LEFT = ((99 * 60 + 99) * 100 + 99);
export const validEscape = (m: { l?: unknown; s?: unknown }) =>
  Number.isInteger(m.l) && (m.l as number) >= 0 && (m.l as number) <= MAX_LEFT && Number.isInteger(m.s) && (m.s as number) >= 0 && (m.s as number) <= 0x7f;

const event = (g: Game, e: number) => ((g.read32(G.gEventsTriggered + (e >> 5) * 4) >>> (e & 31)) & 1) === 1;

/** This game's escape: time left and its COOP_ESCAPE_* bits (as the module's CoopEscapeState). */
export function readEscape(g: Game): { left: number; bits: number } {
  const d = Array.from({ length: 6 }, (_, i) => g.read8(G.gEscapeTimerDigits + i)); // hundredths, tenths, s, 10 s, min, 10 min
  const left = ((d[5] * 10 + d[4]) * 60 + d[3] * 10 + d[2]) * 100 + d[1] * 10 + d[0];
  const zebes = event(g, G.EVENT_ESCAPED_ZEBES), chozodia = event(g, G.EVENT_ESCAPED_CHOZODIA);
  const timed = zebes ? !chozodia && event(g, G.EVENT_MECHA_RIDLEY_KILLED) : event(g, G.EVENT_MOTHER_BRAIN_KILLED);
  const status = g.read8(G.gCurrentEscapeStatus);
  let bits = 0;
  if (status === G.ESCAPE_STATUS_HAPPENING && timed) bits |= G.COOP_ESCAPE_RUNNING;
  if (status === G.ESCAPE_STATUS_FAILED || g.read8(G.COOP_STATE + G.COOP_STATE_ESCAPE_FAILED)) bits |= G.COOP_ESCAPE_FAILED;
  if (zebes) bits |= G.COOP_ESCAPE_OUT_OF_ZEBES;
  if (chozodia) bits |= G.COOP_ESCAPE_OUT_OF_CHOZODIA;
  return { left: Math.min(left, MAX_LEFT), bits };
}

const SEND_EVERY = 15;
/** The events held back while the partner's escape runs: [word, mask]. */
const ESCAPED = [G.EVENT_ESCAPED_ZEBES, G.EVENT_ESCAPED_CHOZODIA];

export class EscapeSync {
  send: (m: EscapeMsg) => void = () => {};
  /** The partner's last bits (0: none heard on this link). */
  partner = 0;
  private t = 0;
  /** Our bits as last sent ("": nothing sent on this link). */
  private last = "";

  newLink(): void {
    this.partner = 0;
    this.last = "";
    this.t = SEND_EVERY - 1;
  }

  /** Each frame, after the game ran: ours when it changes, and four times a second while either
   *  escape runs (the timers keep each other honest). */
  step(game: Game, linked: boolean, inGame = true): void {
    if (!linked || !inGame) return;
    const { left, bits } = readEscape(game);
    const changed = `${bits}` !== this.last;
    const live = (bits | this.partner) & (G.COOP_ESCAPE_RUNNING | G.COOP_ESCAPE_FAILED);
    if (++this.t < SEND_EVERY && !changed) return;
    if (!changed && !live) return;
    if (changed && !bits && !this.last) return;
    this.t = 0;
    this.last = `${bits}`;
    this.send({ t: "escape", l: left, s: bits });
  }

  receive(m: EscapeMsg, mailbox: Mailbox): void {
    this.partner = m.s;
    mailbox.command(G.COOP_CMD_ESCAPE, m.l & 0xff, (m.l >> 8) & 0xff, (m.l >> 16) & 0xff, m.s);
  }

  /** Event bits our world mustn't give the partner yet, in `word`. */
  withheld(word: number): number {
    if (!(this.partner & G.COOP_ESCAPE_RUNNING)) return 0;
    return ESCAPED.filter((e) => e >> 5 === word).reduce((m, e) => m | (1 << (e & 31)), 0) >>> 0;
  }
}
