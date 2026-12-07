// Shared progression (M2), on the host's side. Progress is a union that only grows (D26):
// the items each player has taken, by location, and the abilities each has. The module
// reports this player's (COOP_EV_ITEM, COOP_EV_ABILITIES); we send them on, and give the
// partner's to the module as commands, which add each one once, the way the game's own
// pickup code would (module/progress.c). Because adding something twice changes nothing,
// catching up is just sending everything again: to a partner who joins late or
// reconnects (`sync`), and to our own game whenever a file starts.
import type { Values } from "../settings.ts";
import type { Mailbox, RingMsg } from "./mailbox.ts";
import * as G from "../generated/game.ts";

export interface ItemMsg {
  t: "item";
  area: number;
  room: number;
  type: number;
  x: number;
  y: number;
}

export interface AbilMsg {
  t: "abil";
  /** Owned and switched on: beams and bombs, suit and misc (gEquipment's bit sets). */
  bits: [number, number, number, number];
}

export interface SyncMsg {
  t: "sync";
  items: [number, number, number, number, number][];
  bits: [number, number, number, number];
}

export type ProgressMsg = ItemMsg | AbilMsg | SyncMsg;

const BEAM_NAMES = ["Long Beam", "Ice Beam", "Wave Beam", "Plasma Beam", "Charge Beam", "", "", "Bombs"];
const SUIT_NAMES = ["Hi-Jump", "Speed Booster", "Space Jump", "Screw Attack", "Varia Suit", "Gravity Suit", "Morph Ball", "Power Grip"];
const TANK_NAMES: Record<number, string> = {
  [G.ITEM_TYPE_ENERGY]: "Energy Tank",
  [G.ITEM_TYPE_MISSILE]: "Missile Tank",
  [G.ITEM_TYPE_SUPER_MISSILE]: "Super Missile Tank",
  [G.ITEM_TYPE_POWER_BOMB]: "Power Bomb Tank",
};

/** "Long Beam, Morph Ball", for the toast. */
export function abilityNames(beams: number, suit: number): string[] {
  const names: string[] = [];
  for (let i = 0; i < 8; i++) {
    if (beams & (1 << i) && BEAM_NAMES[i]) names.push(BEAM_NAMES[i]);
    if (suit & (1 << i)) names.push(SUIT_NAMES[i]);
  }
  return names;
}

/** Main modes that return to the same file: the pause screen and cutscenes. Anything else, then play, is a new start. */
const SAME_FILE = new Set([G.GM_INGAME, G.GM_MAP_SCREEN, G.GM_CUTSCENE]);

const key = (area: number, room: number, x: number, y: number) => `${area}:${room}:${x}:${y}`;

export class Progress {
  /** Everything the partner has told us of. Given to our game again whenever a file starts. */
  private partnerItems = new Map<string, ItemMsg>();
  private partnerBits: [number, number, number, number] = [0, 0, 0, 0];
  /** Ours, as reported for the file being played, and already sent. */
  private mine = new Map<string, ItemMsg>();
  private myBits: [number, number, number, number] = [0, 0, 0, 0];
  private lastMode = -1;
  /** Called with each message for the partner. */
  send: (m: ProgressMsg) => void = () => {};
  /** Called with what the partner's find gave this game ("Long Beam"), for a toast. */
  onGranted: (what: string) => void = () => {};

  /** Each frame, after the game ran. */
  step(mailbox: Mailbox, mainMode: number, rules: Values, events: RingMsg[] = mailbox.events()): void {
    if (mainMode === G.GM_INGAME && !SAME_FILE.has(this.lastMode)) {
      // A file has started (new, loaded or reloaded): the module reports it all afresh,
      // and the partner's finds go in again.
      this.mine.clear();
      this.myBits = [0, 0, 0, 0];
      mailbox.command(G.COOP_CMD_SESSION);
      this.giveAll(mailbox, rules);
    }
    this.lastMode = mainMode;
    for (const ev of events) this.event(ev, rules);
    mailbox.flush();
  }

  private event(ev: RingMsg, rules: Values): void {
    const a = ev.args;
    if (ev.type === G.COOP_EV_ITEM) {
      const m: ItemMsg = { t: "item", area: a[0], room: a[1], type: a[2], x: a[3], y: a[4] };
      const k = key(m.area, m.room, m.x, m.y);
      if (this.mine.has(k)) return;
      this.mine.set(k, m);
      if (rules.shareTanks && !this.partnerItems.has(k)) this.send(m);
    } else if (ev.type === G.COOP_EV_ABILITIES) {
      const bits = [a[0], a[1], a[2], a[3]] as [number, number, number, number];
      const grew = bits.some((b, i) => b & ~this.myBits[i]);
      this.myBits = bits;
      if (grew && rules.shareAbilities) this.send({ t: "abil", bits });
    } else if (ev.type === G.COOP_EV_GRANTED) {
      const what = a[0] === 1 ? TANK_NAMES[a[1]] : a[0] === 2 ? abilityNames(a[1], a[2]).join(", ") : "";
      if (what) this.onGranted(what);
    }
  }

  /** What we have, for a partner who has just linked. */
  syncMessage(rules: Values): SyncMsg {
    return {
      t: "sync",
      items: rules.shareTanks ? [...this.mine.values()].map((m) => [m.area, m.room, m.type, m.x, m.y]) : [],
      bits: rules.shareAbilities ? this.myBits : [0, 0, 0, 0],
    };
  }

  /** A partner's message. Applied by the module when this game is next in play. */
  receive(m: ProgressMsg, mailbox: Mailbox, rules: Values): void {
    if (m.t === "item") this.takeItem(m, mailbox, rules);
    else if (m.t === "abil") this.takeBits(m.bits, mailbox, rules);
    else {
      for (const [area, room, type, x, y] of m.items) this.takeItem({ t: "item", area, room, type, x, y }, mailbox, rules);
      this.takeBits(m.bits, mailbox, rules);
    }
  }

  private takeItem(m: ItemMsg, mailbox: Mailbox, rules: Values): void {
    if (m.area >= 7) return;
    const k = key(m.area, m.room, m.x, m.y);
    if (!rules.shareTanks || this.partnerItems.has(k) || this.partnerItems.size >= 7 * 64) return;
    this.partnerItems.set(k, m);
    this.giveItem(m, mailbox, rules);
  }

  private takeBits(bits: number[], mailbox: Mailbox, rules: Values): void {
    if (!rules.shareAbilities) return;
    const grew = bits.some((b, i) => b & ~this.partnerBits[i]);
    this.partnerBits = this.partnerBits.map((b, i) => b | bits[i]) as [number, number, number, number];
    if (grew) mailbox.command(G.COOP_CMD_ABILITIES, ...this.partnerBits);
  }

  private giveItem(m: ItemMsg, mailbox: Mailbox, rules: Values): void {
    mailbox.command(G.COOP_CMD_ITEM, m.area, m.room, m.type, m.x, m.y, rules.refillBoth ? G.COOP_ITEM_REFILL : 0);
  }

  private giveAll(mailbox: Mailbox, rules: Values): void {
    if (rules.shareTanks) for (const m of this.partnerItems.values()) this.giveItem(m, mailbox, rules);
    if (rules.shareAbilities && this.partnerBits.some((b) => b)) mailbox.command(G.COOP_CMD_ABILITIES, ...this.partnerBits);
  }

  /** For tests: what the partner has given us, and what we've reported. */
  get counts(): { partner: number; mine: number } {
    return { partner: this.partnerItems.size, mine: this.mine.size };
  }
}
