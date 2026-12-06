// Getting two players into a game: solo, couch and online (host or join), then the play
// session. No DOM here beyond the page title, so handshake() is testable with localPair.
import { type Core, Key } from "../core.ts";
import type { App } from "../ui/app.ts";
import { TextEntry, MessageScreen, WaitScreen } from "../ui/screens/index.ts";
import { CoopHost } from "../link/host.ts";
import { localPair, PROTOCOL, type Helo, type Link } from "../link/protocol.ts";
import { hostRoom, joinRoom, newRoomCode, normalizeCode, inviteLink } from "../link/rtc.ts";
import { Session, type Seat } from "./session.ts";
import type { Device } from "../ui/input.ts";
import { keyName, type KeyBindings } from "../controls.ts";
import { gMainGameMode, GM_FILE_SELECT } from "../generated/game.ts";
import { SLOT } from "./saves.ts";

/** "W A S D", as the couch message names a layout's directions. */
function moveKeys(k: KeyBindings): string {
  const names = [k.Up, k.Left, k.Down, k.Right].map((c) => (c[0] ? keyName(c[0]) : "?"));
  return names.join(" ") === "Up Left Down Right" ? "the arrows" : names.join(" ");
}

/** Runs the game's own intro and title by itself, to the file select (adventure setting). */
export function skipToFileSelect(host: CoopHost): void {
  const g = host.game;
  for (let i = 0; i < 1200 && g.read16(gMainGameMode) !== GM_FILE_SELECT; i++) g.runFrame(i % 20 < 2 ? Key.Start : 0);
}

/** Trades HELO on a new link and checks the partner is on the same game. */
export function handshake(link: Link, mine: Helo, timeoutMs = 10000): Promise<Helo> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("Your partner didn't answer.")), timeoutMs);
    link.onReliable = (m) => {
      if (m.t !== "helo") return;
      clearTimeout(t);
      if (m.v !== PROTOCOL) reject(new Error("You and your partner are on different versions. Both of you reload the page."));
      else if (m.rom !== mine.rom) reject(new Error("Your games are different files. For a randomizer, you both need the same seed's ROM."));
      else resolve(m);
    };
    link.onClose = (r) => {
      clearTimeout(t);
      reject(new Error(r));
    };
    link.sendReliable(mine);
  });
}

export class Lobby {
  private app: App;
  private core: Core;
  private coopRom: Uint8Array;
  private romHash: string;

  constructor(app: App, core: Core, coopRom: Uint8Array, romHash: string) {
    this.app = app;
    this.core = core;
    this.coopRom = coopRom;
    this.romHash = romHash;
  }

  private newHost(senior: boolean, suit = this.app.settings.player.suit): CoopHost {
    const h = new CoopHost(this.core.newGame(this.coopRom), { ...this.app.settings.adventure }, senior);
    h.suit = suit;
    return h;
  }

  async play(seats: Seat[], links: Link[], code: string | null): Promise<void> {
    const app = this.app;
    const s = new Session(seats, links, code, app.settings.player.couchAudio);
    s.setLayout(app.settings.player.couchLayout === 1);
    await s.loadSaves();
    if (app.settings.adventure.skipIntro) seats.forEach((seat) => skipToFileSelect(seat.host));
    for (const l of links) l.onClose = (r) => s.partnerLeft(r);
    for (const seat of seats) seat.host.onReliable = (m) => {
      if (m.t === "bye") s.partnerLeft("Your partner left.");
    };
    // Closing or hiding the tab keeps the latest save too.
    const keep = () => s.writeSaves();
    addEventListener("pagehide", keep);
    document.addEventListener("visibilitychange", keep);
    await app.run(s);
    removeEventListener("pagehide", keep);
    document.removeEventListener("visibilitychange", keep);
    s.writeSaves();
    seats.forEach((seat) => seat.host.game.destroy());
  }

  solo(): Promise<void> {
    return this.play([{ host: this.newHost(true), device: { kind: "keyboard" }, saveKey: SLOT.solo.key, label: "You" }], [], null);
  }

  async couch(): Promise<void> {
    const app = this.app;
    const pads = app.input.padCount();
    let devices: [Device, Device];
    if (pads >= 2) devices = [{ kind: "pad", index: 0 }, { kind: "pad", index: 1 }];
    else if (pads === 1) devices = [{ kind: "keyboard" }, { kind: "pad", index: 0 }];
    else {
      // No controller: two on the keyboard, a half each (D56), or plug one in for player 2.
      const c = app.settings.controls;
      const go = await app.run(new MessageScreen("COUCH CO-OP",
        `No controller found. Share the keyboard: player 1 moves with ${moveKeys(c.shared1)}, player 2 with ${moveKeys(c.shared2)} ` +
        "(Your settings, Controls). Or plug a controller in for player 2 and press a button on it.", ["Share the keyboard", "I plugged one in", "Back"]));
      if (go === 0) devices = [{ kind: "keyboard", layout: "shared1" }, { kind: "keyboard", layout: "shared2" }];
      else if (go === 1) devices = [{ kind: "keyboard" }, { kind: "pad", index: 0 }];
      else return;
    }
    const [la, lb] = localPair();
    const p = app.settings.player;
    const a = this.newHost(true, p.suit), b = this.newHost(false, p.suit2);
    a.partner = { name: "Player 2", suit: p.suit2 };
    b.partner = { name: "Player 1", suit: p.suit };
    a.attach(la);
    b.attach(lb);
    await this.play([
      { host: a, device: devices[0], saveKey: SLOT.couch1.key, label: "Player 1" },
      { host: b, device: devices[1], saveKey: SLOT.couch2.key, label: "Player 2" },
    ], [la, lb], null);
  }

  /** Host or join online. `invited`: the code from a join link, so there's nothing to type. */
  async online(hosting: boolean, invited: string | null = null): Promise<void> {
    const app = this.app;
    let code: string;
    if (hosting) code = newRoomCode();
    else if (invited) code = invited;
    else {
      const typed = await app.run(new TextEntry("ROOM CODE", "", 6));
      if (!typed) return;
      code = normalizeCode(typed);
    }
    const streamer = app.settings.player.streamer === 1;
    const wait = new WaitScreen(hosting ? "HOST ONLINE" : "JOIN ONLINE",
      hosting ? "Join link copied: send it to your partner. Waiting for them" : "Connecting to the host",
      hosting ? (streamer ? "* * * * * *" : code) : null,
      hosting ? [{ label: "Copy link", id: "link" }, { label: "Copy code", id: "copy" }] : []);
    const invite = inviteLink(code, location.href);
    const copy = (text: string, what: string) =>
      void navigator.clipboard?.writeText(text).then(() => app.toast(`${what} copied.`), () => app.toast(streamer ? "Couldn't copy." : text, 400));
    wait.onPick = (id) => {
      if (id === "link") copy(invite, "Join link");
      if (id === "copy") copy(code, "Room code");
    };
    if (hosting) void navigator.clipboard?.writeText(invite).catch(() => {});
    const abort = new AbortController();
    let link: Link | null = null;
    let partner: Helo | null = null;
    let failure: string | null = null;
    const host = this.newHost(hosting);
    (async () => {
      try {
        link = await (hosting ? hostRoom(code, abort.signal) : joinRoom(code, abort.signal));
        wait.status = "Linked. Checking your games match";
        partner = await handshake(link, host.helo(this.romHash, app.settings.name, app.settings.player.suit, hosting));
        if (!hosting && partner.rules) host.rules = { ...host.rules, ...partner.rules };
        host.partner = { name: partner.name, suit: partner.suit };
        host.attach(link);
        if (hosting) {
          wait.status = `${partner.name} joined. Start when you're both ready`;
          document.title = `${partner.name} joined · Zero Mission Co-op`;
          wait.setItems([{ label: "Start", id: "start" }], "Leave");
          wait.onPick = (id) => {
            if (id === "start") {
              link!.sendReliable({ t: "start" });
              wait.force = "done";
            }
          };
        } else {
          wait.status = `Joined ${partner.name}'s room. Waiting for them to start`;
          host.onReliable = (m) => {
            if (m.t === "start") wait.force = "done";
          };
        }
        link.onClose = (r) => {
          failure = r;
          wait.force = "cancel";
        };
      } catch (e) {
        if (abort.signal.aborted) return;
        failure = e instanceof Error ? e.message : String(e);
        wait.force = "cancel";
      }
    })();
    const r = await app.run(wait);
    document.title = "Zero Mission Co-op";
    if (r === "cancel") {
      abort.abort();
      (link as Link | null)?.close("left");
      host.game.destroy();
      if (failure) await app.run(new MessageScreen("COULDN'T CONNECT", failure));
      return;
    }
    document.title = `With ${partner!.name} · Zero Mission Co-op`;
    // One save online, hosting or joining: your adventure is yours, whoever hosts (D39).
    await this.play([{ host, device: { kind: "keyboard" }, saveKey: SLOT.online.key, oldKeys: hosting ? ["sram:host", "sram:guest"] : ["sram:guest", "sram:host"], label: "You" }],
      [link!], hosting ? code : null);
    document.title = "Zero Mission Co-op";
  }
}
