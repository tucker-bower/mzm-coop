// Joint saves (D39, as sotn-coop's D31): saving in either game saves both (module/save.c).
//
// - This player saved at a station (COOP_EV_SAVED): tell the partner ("saved"), and keep
//   this game's save in the browser now.
// - The partner saved: once this game is in play, it saves its own file at the partner's
//   place (COOP_CMD_SAVE, with the partner's presence from that moment in the partner slot).
//   Loading either file then puts you both in that save room.
// Nothing for the player to do: the page keeps each game's save in the browser.
import type { Mailbox, Presence } from "./mailbox.ts";
import * as G from "../generated/game.ts";

export interface SavedMsg {
  t: "saved";
  /** Where: area, room. */
  a: [number, number];
  /** The saver's background layers then: gBg0-3 X and Y (module/save.c). */
  bg: number[];
  /** 1: the saver was filled first ("Saving refills partner"): fill this game too. */
  r: number;
}

export class JointSave {
  send: (m: SavedMsg) => void = () => {};
  notes: string[] = [];
  name = "your partner";
  /** Set when this game's save changed: the session writes it to the browser. */
  saveNow = false;
  stats = { saved: 0, joint: 0 };
  /** The partner's save waiting for this game to be in play, and their presence there. */
  private pending: { area: number; room: number; bg: number[]; refill: number; place: Uint8Array | null } | null = null;
  /** Partner's last valid raw presence per (area, room), in case they leave the save room before `saved` arrives (#38). */
  private roomPlaces = new Map<number, Uint8Array>();
  /** Reads this game's background positions (set by the host). */
  readBg: () => number[] = () => [0, 0, 0, 0, 0, 0, 0, 0];

  newLink(): void {
    this.pending = null;
    this.roomPlaces.clear();
  }

  event(ev: { type: number; args: number[] }): void {
    if (ev.type === G.COOP_EV_SAVED) {
      this.stats.saved++;
      this.saveNow = true;
      this.send({ t: "saved", a: [ev.args[0], ev.args[1]], bg: this.readBg(), r: ev.args[2] ? 1 : 0 });
    } else if (ev.type === G.COOP_EV_JOINT_SAVED) {
      this.stats.joint++;
      this.saveNow = true;
      this.notes.push(`${cap(this.name)} saved: so did you, there with them${ev.args[2] ? ", and you're both refilled" : ""}.`);
    }
  }

  receive(m: SavedMsg): void {
    const key = (m.a[0] << 8) | m.a[1];
    this.pending = { area: m.a[0], room: m.a[1], bg: m.bg, refill: m.r, place: this.roomPlaces.get(key)?.slice() ?? null };
  }

  /** Each frame, after the partner's presence is in. `raw`: its bytes, when one came. */
  step(mailbox: Mailbox, me: Presence, partner: Presence | null, raw: Uint8Array | null): void {
    if (raw && partner && partner.valid && partner.area < 7) {
      const key = (partner.area << 8) | partner.room;
      this.roomPlaces.delete(key);
      this.roomPlaces.set(key, raw.slice());
      if (this.roomPlaces.size > 16) this.roomPlaces.delete(this.roomPlaces.keys().next().value!);
    }
    const p = this.pending;
    if (!p) return;
    // The partner's presence while they're still in the save room is the place to save at.
    if (raw && partner && partner.valid && partner.area === p.area && partner.room === p.room) p.place = raw.slice();
    // Wait until this game is in play and the command outbox is clear so PRES doesn't race with COOP_CMD_SAVE.
    if (!p.place || !me.valid || mailbox.pending > 0) return;
    mailbox.writePartner(p.place);
    mailbox.saveBg = p.bg;
    mailbox.command(G.COOP_CMD_SAVE, p.refill);
    this.pending = null;
  }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
