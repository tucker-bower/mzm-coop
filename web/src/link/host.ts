// The host: runs once per frame beside each game, between frames. It reads the game's
// mailbox, sends this player's presence, and writes the partner's in. It also trades
// finds (progress.ts), which is the one place it writes the game's own state. The game
// never touches the network.
import { Progress, describeGain } from "./progress.ts";
import type { Game } from "../core.ts";
import { Mailbox, type Presence } from "./mailbox.ts";
import { Fast, PROTOCOL, type Helo, type Link, type Reliable } from "./protocol.ts";
import { SUIT_COLOURS, type Values } from "../settings.ts";

export interface PartnerInfo {
  name: string;
  suit: number;
}

export class CoopHost {
  readonly game: Game;
  readonly mailbox: Mailbox;
  link: Link | null = null;
  partner: PartnerInfo | null = null;
  /** The partner's last presence, decoded, and how many frames ago it came. */
  partnerPresence: Presence | null = null;
  partnerAge = Infinity;
  rules: Values;
  rttMs = 0;
  private latest: Uint8Array | null = null;
  private latestFrame = -1;
  private pingSent = 0;
  frames = 0;
  onReliable: (m: Reliable) => void = () => {};
  readonly progress: Progress;
  /** Things to tell the player ("Partner found the Long Beam"), taken by the session. */
  notes: string[] = [];

  constructor(game: Game, rules: Values) {
    this.game = game;
    this.mailbox = Mailbox.of(game);
    this.rules = rules;
    this.progress = new Progress(game);
    this.progress.send = (m) => {
      if (this.link?.open) this.link.sendReliable(m);
    };
    this.progress.onApplied = (g) => {
      const what = describeGain(g);
      if (what) this.notes.push(`${this.partner?.name ?? "Your partner"} found: ${what}`);
    };
  }

  attach(link: Link): void {
    this.link = link;
    link.onFast = (d) => this.receiveFast(d);
    link.onReliable = (m) => {
      if (m.t === "helo") this.partner = { name: m.name, suit: m.suit };
      if (m.t === "rules") this.rules = { ...this.rules, ...m.rules };
      if (m.t === "gain" || m.t === "loc") this.progress.receive(m);
      this.onReliable(m);
    };
  }

  helo(rom: string, name: string, suit: number, host: boolean): Helo {
    return { t: "helo", v: PROTOCOL, rom, name, suit, host, rules: host ? this.rules : undefined };
  }

  private receiveFast(d: Uint8Array): void {
    if (d.length < 1) return;
    if (d[0] === Fast.PRES) {
      const n = this.mailbox.layout.samusSize;
      if (d.length !== 5 + n) return;
      const frame = (d[1] | (d[2] << 8) | (d[3] << 16) | (d[4] << 24)) >>> 0;
      // Unordered channel: keep only the newest.
      if (frame <= this.latestFrame && this.latestFrame - frame < 1 << 30) return;
      this.latestFrame = frame;
      this.latest = d.slice(5);
      this.partnerAge = 0;
    } else if (d[0] === Fast.PING && d.length === 9) {
      const pong = d.slice();
      pong[0] = Fast.PONG;
      this.link?.sendFast(pong);
    } else if (d[0] === Fast.PONG && d.length === 9) {
      const sent = new DataView(d.buffer, d.byteOffset + 1, 8).getFloat64(0, true);
      this.rttMs = performance.now() - sent;
    }
  }

  /** Runs the game one frame, then trades presence. */
  step(keys: number): void {
    this.game.runFrame(keys);
    this.frames++;
    this.progress.step(this.rules);
    this.partnerAge++;
    if (!this.mailbox.ready) return;
    this.mailbox.options = this.rules.showPartner ? 1 : 0;

    const link = this.link;
    if (link?.open) {
      const self = this.mailbox.readSelf();
      const pkt = new Uint8Array(5 + self.length);
      pkt[0] = Fast.PRES;
      const f = this.mailbox.frame;
      pkt[1] = f & 0xff; pkt[2] = (f >>> 8) & 0xff; pkt[3] = (f >>> 16) & 0xff; pkt[4] = (f >>> 24) & 0xff;
      pkt.set(self, 5);
      link.sendFast(pkt);
      if (this.frames - this.pingSent >= 60) {
        this.pingSent = this.frames;
        const ping = new Uint8Array(9);
        ping[0] = Fast.PING;
        new DataView(ping.buffer, 1, 8).setFloat64(0, performance.now(), true);
        link.sendFast(ping);
      }
    }

    // A partner unheard for two seconds is gone from view.
    if (this.latest && this.partnerAge < 120) {
      const p = this.latest.slice();
      this.mailbox.tint(p, SUIT_COLOURS[this.partner?.suit ?? 0]?.hue ?? 0);
      this.mailbox.writePartner(p);
      this.partnerPresence = this.mailbox.presence(p);
    } else {
      this.mailbox.clearPartner();
      this.partnerPresence = null;
    }
  }

  /** This player's own presence, decoded (for the finder and tests). */
  self(): Presence {
    return this.mailbox.presence(this.mailbox.readSelf());
  }
}

export const AREA_NAMES = ["Brinstar", "Kraid", "Norfair", "Ridley", "Tourian", "Crateria", "Chozodia"];
