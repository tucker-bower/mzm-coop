// Getting two players into a game: solo, couch and online (host or join), then the play
// session. No DOM here beyond the page title, so handshake() is testable with localPair.
import { type Core, Key } from "../core.ts";
import type { App } from "../ui/app.ts";
import { TextEntry, MessageScreen, WaitScreen } from "../ui/screens/index.ts";
import { CoopHost } from "../link/host.ts";
import { localPair, PROTOCOL, type Helo, type Link } from "../link/protocol.ts";
import { PROFILES, wrapLink, type ProfileName } from "../link/netsim.ts";
import { hostRoom, joinRoom, newRoomCode, normalizeCode, inviteLink } from "../link/rtc.ts";
import { Session, type Seat } from "./session.ts";
import type { Device } from "../ui/input.ts";
import { keyName, type KeyBindings } from "../controls.ts";
import { gMainGameMode, GM_FILE_SELECT } from "../generated/game.ts";
import { saveRandoSettings, saveSeedChoice, type GameRom, type RomMaker } from "./game_rom.ts";
import { sanitizeRules } from "../settings.ts";
import { DEFAULT_SETTINGS, isDefaultSettings, sameRandoSettings, settingsSummary, type Settings as RandoSettings } from "../rando/fill.ts";

const NETSIM_CHOICES: (ProfileName | null)[] = [null, "city", "country", "playtest", "wifi"];

/** Active simulated network profile from `?netsim=<name>` or the debug player setting (#13). */
function netsimProfile(setting: number): ProfileName | null {
  if (typeof location !== "undefined") {
    const q = new URLSearchParams(location.search).get("netsim");
    if (q && q in PROFILES) return q as ProfileName;
  }
  return NETSIM_CHOICES[setting] ?? null;
}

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

/** A partner playing another randomizer seed, or none (D66): what to do about it. */
export type SeedSwitch = (theirs: Helo) => Promise<Helo | null>;

/** How long a host waits for a joiner deciding whether to switch seeds. */
const SWITCH_WAIT_MS = 5 * 60_000;

/**
 * Trades HELO on a new link and checks the partner is on the same game. On another seed
 * (or the plain game against a seed), a joiner may switch (`switchSeed`: their new HELO,
 * or null for no), and a host waits for the joiner's next HELO.
 */
export function handshake(link: Link, mine: Helo, timeoutMs = 10000, switchSeed?: SeedSwitch): Promise<Helo> {
  return new Promise((resolve, reject) => {
    let t = setTimeout(() => reject(new Error("Your partner didn't answer.")), timeoutMs);
    link.onReliable = (m) => {
      if (m.t !== "helo") return;
      clearTimeout(t);
      const otherSeed = (m.rando ?? "") !== (mine.rando ?? "") ||
        (Boolean(m.rando) && !sameRandoSettings(m.randoSettings ?? DEFAULT_SETTINGS, mine.randoSettings ?? DEFAULT_SETTINGS));
      if (m.v !== PROTOCOL) reject(new Error("You and your partner are on different versions. Both of you reload the page."));
      else if (m.rom === mine.rom) resolve(m);
      else if (otherSeed && switchSeed) {
        switchSeed(m).then((next) => {
          if (!next) return reject(new Error(m.rando ? `${m.name} is playing randomizer seed ${m.rando}.` : `${m.name} is playing the game without the randomizer.`));
          mine = next;
          link.sendReliable(next);
          if (next.rom !== m.rom) return reject(new Error("Your games are different files. For a randomized ROM made elsewhere, you both need the same file."));
          resolve(m);
        }, reject);
      } else if (otherSeed && mine.host) {
        // The joiner may switch to ours: wait for their next HELO.
        t = setTimeout(() => reject(new Error(`${m.name} is on another randomizer seed.`)), SWITCH_WAIT_MS);
      } else reject(new Error("Your games are different files. For a randomized ROM made elsewhere, you both need the same file."));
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
  /** The game being played: the player's ROM, randomized or not (game_rom.ts). */
  rom: GameRom;
  private makeRom: RomMaker;

  constructor(app: App, core: Core, rom: GameRom, makeRom: RomMaker) {
    this.app = app;
    this.core = core;
    this.rom = rom;
    this.makeRom = makeRom;
  }

  /** Plays seed `seed` (null: the game as it is) under `settings` from now on, and remembers it. */
  async useSeed(seed: string | null, settings?: RandoSettings): Promise<void> {
    this.rom = await this.makeRom(seed, settings);
    await saveSeedChoice(this.rom.seed ? { seed: this.rom.seed.seed, settings: this.rom.seed.settings } : null);
    if (settings) await saveRandoSettings(settings);
  }

  private newHost(senior: boolean, suit = this.app.settings.player.suit): CoopHost {
    const h = new CoopHost(this.core.newGame(this.rom.coop), { ...this.app.settings.adventure }, senior);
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
    const keep = () => void s.writeSaves();
    addEventListener("pagehide", keep);
    document.addEventListener("visibilitychange", keep);
    await app.run(s);
    removeEventListener("pagehide", keep);
    document.removeEventListener("visibilitychange", keep);
    await s.writeSaves();
    seats.forEach((seat) => seat.host.game.destroy());
  }

  solo(): Promise<void> {
    return this.play([{ host: this.newHost(true), device: { kind: "keyboard" }, saveKey: this.rom.slots[1].key, label: "You" }], [], null);
  }

  async couch(): Promise<void> {
    const app = this.app;
    const pads = app.input.padIndices();
    let devices: [Device, Device];
    if (pads.length >= 2) devices = [{ kind: "pad", index: pads[0] }, { kind: "pad", index: pads[1] }];
    else if (pads.length === 1) devices = [{ kind: "keyboard" }, { kind: "pad", index: pads[0] }];
    else {
      // No controller: two on the keyboard, a half each (D56), or plug one in for player 2.
      const c = app.settings.controls;
      const go = await app.run(new MessageScreen("COUCH CO-OP",
        `No controller found. Share the keyboard: player 1 moves with ${moveKeys(c.shared1)}, player 2 with ${moveKeys(c.shared2)} ` +
        "(Your settings, Controls). Or plug a controller in for player 2 and press a button on it.", ["Share the keyboard", "I plugged one in", "Back"]));
      if (go === 0) devices = [{ kind: "keyboard", layout: "shared1" }, { kind: "keyboard", layout: "shared2" }];
      else if (go === 1) devices = [{ kind: "keyboard" }, { kind: "pad", index: app.input.padIndices()[0] ?? 0 }];
      else return;
    }
    const [rawA, lb] = localPair();
    const prof = netsimProfile(app.settings.player.netsim ?? 0);
    const la = prof ? wrapLink(rawA, prof) : rawA;
    const p = app.settings.player;
    const a = this.newHost(true, p.suit), b = this.newHost(false, p.suit2);
    a.partner = { name: "Player 2", suit: p.suit2 };
    b.partner = { name: "Player 1", suit: p.suit };
    a.attach(la);
    b.attach(lb);
    await this.play([
      { host: a, device: devices[0], saveKey: this.rom.slots[2].key, label: "Player 1" },
      { host: b, device: devices[1], saveKey: this.rom.slots[3].key, label: "Player 2" },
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
    let host = this.newHost(hosting);
    const helo = () => host.helo(this.rom.hash, app.settings.name, app.settings.player.suit, hosting, this.rom.seed?.seed, this.rom.seed?.settings);
    // Joining a partner on another seed or settings (or none): offer to play theirs (D66, #28).
    const switchSeed: SeedSwitch = (theirs) => new Promise((resolve, reject) => {
      const done = (v: Helo | null) => {
        abort.signal.removeEventListener("abort", onAbort);
        resolve(v);
      };
      const onAbort = () => done(null);
      abort.signal.addEventListener("abort", onAbort, { once: true });
      const theirsOpts = theirs.randoSettings ?? DEFAULT_SETTINGS;
      const optsNote = theirs.rando && !isDefaultSettings(theirsOpts) ? ` (${settingsSummary(theirsOpts)})` : "";
      wait.status = theirs.rando ? `${theirs.name} is playing randomizer seed ${theirs.rando}${optsNote}` : `${theirs.name} is playing without the randomizer`;
      wait.setItems([{ label: theirs.rando ? "Play that seed" : "Play without it", id: "switch" }], "Leave");
      wait.onPick = (id) => {
        if (id !== "switch") return;
        wait.setItems([], "Leave");
        wait.status = "Making the same game";
        this.useSeed(theirs.rando ?? null, theirs.rando ? theirsOpts : undefined).then(() => {
          if (abort.signal.aborted) return done(null);
          host.game.destroy();
          host = this.newHost(hosting);
          done(helo());
        }, (e) => {
          abort.signal.removeEventListener("abort", onAbort);
          reject(e instanceof Error ? e : new Error(String(e)));
        });
      };
    });
    (async () => {
      try {
        link = await (hosting ? hostRoom(code, abort.signal) : joinRoom(code, abort.signal));
        wait.status = "Linked. Checking your games match";
        partner = await handshake(link, helo(), 10000, hosting ? undefined : switchSeed);
        if (!hosting && partner.rules) {
          const clean = sanitizeRules(partner.rules);
          if (clean) host.rules = { ...host.rules, ...clean };
        }
        host.partner = { name: partner.name, suit: partner.suit };
        const prof = netsimProfile(app.settings.player.netsim ?? 0);
        if (prof) link = wrapLink(link, prof);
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
    const online = this.rom.slots[0];
    const oldKeys = online.oldKeys ? (hosting ? ["sram:host", "sram:guest"] : ["sram:guest", "sram:host"]) : undefined;
    await this.play([{ host, device: { kind: "keyboard" }, saveKey: online.key, oldKeys, label: "You" }],
      [link!], hosting ? code : null);
    document.title = "Zero Mission Co-op";
  }
}
