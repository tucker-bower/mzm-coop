// Getting two players into a game: solo, couch and online (host or join), then the play
// session (#42 D73). Every play flow picks/creates a WorldSave, shows World settings (read-only
// for joiners), and auto-skips MZM's title screen and file select straight into gameplay.
// No DOM here beyond the page title and clipboard, so handshake() is testable with localPair.
import type { Core } from "../core.ts";
import type { App } from "../ui/app.ts";
import { CouchJoinScreen, MessageScreen, TextEntry, WaitScreen } from "../ui/screens/index.ts";
import { CoopHost } from "../link/host.ts";
import { localPair, PROTOCOL, type Helo, type Link } from "../link/protocol.ts";
import { PROFILES, wrapLink, type ProfileName } from "../link/netsim.ts";
import { hostRoom, joinRoom, newRoomCode, normalizeCode, inviteLink } from "../link/rtc.ts";
import { Session, type Seat, type SessionWorldMenu } from "./session.ts";
import type { GameRom, RomMaker } from "./game_rom.ts";
import { applyLevel, defaults, sanitizeRules, save as saveAppSettings, worldRulesSummary, type Values } from "../settings.ts";
import { DEFAULT_SETTINGS, isDefaultSettings, sameRandoSettings, settingsSummary, type Settings as RandoSettings } from "../rando/fill.ts";
import { createWorld, findWorldByWorldId, loadWorlds, readWorldSram, saveWorld, worldBadge, worldSramKey, type WorldSave } from "./worlds.ts";
import { pickWorld } from "./world_picker.ts";
import { bootToGameplay } from "./boot.ts";

const NETSIM_CHOICES: (ProfileName | null)[] = [null, "city", "country", "playtest", "wifi"];

/** Active simulated network profile from `?netsim=<name>` or the debug player setting (#13). */
function netsimProfile(setting: number): ProfileName | null {
  if (typeof location !== "undefined") {
    const q = new URLSearchParams(location.search).get("netsim");
    if (q && q in PROFILES) return q as ProfileName;
  }
  return NETSIM_CHOICES[setting] ?? null;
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
  /** Default (non-randomized) ROM used for initial joiner handshake & note. */
  rom: GameRom;
  private makeRom: RomMaker;
  private retail: boolean;

  constructor(app: App, core: Core, rom: GameRom, makeRom: RomMaker, retail = true) {
    this.app = app;
    this.core = core;
    this.rom = rom;
    this.makeRom = makeRom;
    this.retail = retail;
  }

  private async romFor(rando: { seed: string; settings: RandoSettings } | null): Promise<GameRom> {
    if (!rando) return this.rom.seed ? this.makeRom(null) : this.rom;
    return this.makeRom(rando.seed, rando.settings);
  }

  private newHost(rom: GameRom, rules: Values, senior: boolean, suit = this.app.settings.player.suit): CoopHost {
    const h = new CoopHost(this.core.newGame(rom.coop), applyLevel({ ...defaults(), ...rules }), senior);
    h.suit = suit;
    return h;
  }

  async play(
    seats: Seat[],
    links: Link[],
    code: string | null,
    fileSlot: 0 | 1 | 2,
    worldMenu: SessionWorldMenu,
  ): Promise<void> {
    const app = this.app;
    const s = new Session(seats, links, code, app.settings.player.couchAudio, worldMenu);
    s.setLayout(app.settings.player.couchLayout === 1);
    await s.loadSaves();
    // Skip MZM's own title screen, file select, and opening cutscene straight into gameplay (#42).
    for (const seat of seats) bootToGameplay(seat.host.game, { fileSlot });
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

  async solo(): Promise<void> {
    const world = await pickWorld(this.app, "PLAY SOLO", "Start game", this.retail);
    if (!world) return;
    let rom: GameRom;
    try {
      rom = await this.romFor(world.rando);
    } catch (e) {
      await this.app.run(new MessageScreen("PLAY SOLO", e instanceof Error ? e.message : String(e)));
      return;
    }
    const host = this.newHost(rom, world.worldSettings, true);
    await this.play(
      [{ host, device: { kind: "keyboard" }, saveKey: worldSramKey(world.id, 1), label: "You" }],
      [],
      null,
      world.fileSlot,
      {
        isHost: true,
        worldName: world.name,
        onSaveRules: (rules) => { world.worldSettings = rules; void saveWorld(world); },
      },
    );
  }

  async couch(): Promise<void> {
    const app = this.app;
    const p = app.settings.player;
    const joined = await app.run(new CouchJoinScreen(p.suit, p.suit2));
    if (!joined) return;
    p.suit = joined.suits[0];
    p.suit2 = joined.suits[1];
    saveAppSettings(app.settings);

    const world = await pickWorld(app, "COUCH CO-OP", "Start game", this.retail);
    if (!world) return;
    let rom: GameRom;
    try {
      rom = await this.romFor(world.rando);
    } catch (e) {
      await app.run(new MessageScreen("COUCH CO-OP", e instanceof Error ? e.message : String(e)));
      return;
    }
    const [rawA, lb] = localPair();
    const prof = netsimProfile(p.netsim ?? 0);
    const la = prof ? wrapLink(rawA, prof) : rawA;
    const a = this.newHost(rom, world.worldSettings, true, p.suit);
    const b = this.newHost(rom, world.worldSettings, false, p.suit2);
    a.partner = { name: "Player 2", suit: p.suit2 };
    b.partner = { name: "Player 1", suit: p.suit };
    a.attach(la);
    b.attach(lb);
    await this.play(
      [
        { host: a, device: joined.devices[0], saveKey: worldSramKey(world.id, 1), label: "Player 1" },
        { host: b, device: joined.devices[1], saveKey: worldSramKey(world.id, 2), label: "Player 2" },
      ],
      [la, lb],
      null,
      world.fileSlot,
      {
        isHost: true,
        worldName: world.name,
        onSaveRules: (rules) => { world.worldSettings = rules; void saveWorld(world); },
      },
    );
  }

  /** Host or join online. `invited`: the code from a join link, so there's nothing to type. */
  async online(hosting: boolean, invited: string | null = null): Promise<void> {
    const app = this.app;
    let world: WorldSave | null = null;
    let activeRom = this.rom;

    if (hosting) {
      world = await pickWorld(app, "HOST ONLINE", "Continue to Lobby", this.retail);
      if (!world) return;
      try {
        activeRom = await this.romFor(world.rando);
      } catch (e) {
        await app.run(new MessageScreen("HOST ONLINE", e instanceof Error ? e.message : String(e)));
        return;
      }
    }

    let code: string;
    if (hosting) code = newRoomCode();
    else if (invited) code = invited;
    else {
      const typed = await app.run(new TextEntry("ROOM CODE", "", 6));
      if (!typed) return;
      code = normalizeCode(typed);
    }

    const streamer = app.settings.player.streamer === 1;
    const wait = new WaitScreen(
      hosting ? "HOST LOBBY" : "JOIN ONLINE",
      hosting ? "Join link copied: send it to your partner. Waiting for them" : "Connecting to the host",
      hosting ? (streamer ? "* * * * * *" : code) : null,
      hosting ? [{ label: "Copy link", id: "link" }, { label: "Copy code", id: "copy" }] : [],
    );
    if (hosting && world) {
      wait.subtitle = `${world.name} - ${worldRulesSummary(world.worldSettings)}${world.rando ? " (Rando)" : ""}`;
    }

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
    let host = this.newHost(activeRom, world?.worldSettings ?? defaults(), hosting);
    const helo = () => host.helo(
      activeRom.hash,
      app.settings.name,
      app.settings.player.suit,
      hosting,
      activeRom.seed?.seed,
      activeRom.seed?.settings,
      world ? { id: world.worldId, name: world.name } : undefined,
    );

    // Joiner on a different randomizer seed: show Host's world + seed and match their ROM cleanly.
    const switchSeed: SeedSwitch = (theirs) => new Promise((resolve, reject) => {
      const done = (v: Helo | null) => {
        abort.signal.removeEventListener("abort", onAbort);
        resolve(v);
      };
      const onAbort = () => done(null);
      abort.signal.addEventListener("abort", onAbort, { once: true });
      const theirsOpts = theirs.randoSettings ?? DEFAULT_SETTINGS;
      const rulesText = theirs.rules ? worldRulesSummary(theirs.rules) : "";
      const optsNote = theirs.rando && !isDefaultSettings(theirsOpts) ? ` (${settingsSummary(theirsOpts)})` : "";
      wait.status = theirs.rando
        ? `${theirs.name} is hosting Randomizer seed ${theirs.rando}${optsNote}`
        : `${theirs.name} is hosting Standard Zero Mission`;
      wait.subtitle = rulesText ? `World settings (by ${theirs.name}): ${rulesText}` : null;
      wait.setItems([{ label: theirs.rando ? "Join this randomizer world" : "Join standard world", id: "switch" }], "Leave");
      wait.onPick = (id) => {
        if (id !== "switch") return;
        wait.setItems([], "Leave");
        wait.status = "Making the same game";
        this.romFor(theirs.rando ? { seed: theirs.rando, settings: theirsOpts } : null).then((nextRom) => {
          if (abort.signal.aborted) return done(null);
          activeRom = nextRom;
          host.game.destroy();
          host = this.newHost(activeRom, theirs.rules ?? defaults(), hosting);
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
          wait.status = `${partner.name} joined! Start when you're both ready`;
          document.title = `${partner.name} joined · Zero Mission Co-op`;
          wait.setItems([{ label: "Start", id: "start" }, { label: "Copy link", id: "link" }], "Leave");
          wait.onPick = (id) => {
            if (id === "start") {
              link!.sendReliable({ t: "start" });
              wait.force = "done";
            } else if (id === "link") copy(invite, "Join link");
          };
        } else {
          // Joiner: auto-match existing save for this host worldId, or prepare a fresh local save!
          const hostRules = host.rules;
          const hostRando = partner.rando ? { seed: partner.rando, settings: partner.randoSettings ?? DEFAULT_SETTINGS } : null;
          const existing = partner.worldId ? await findWorldByWorldId(partner.worldId) : undefined;
          let chosen: WorldSave = existing ?? createWorld({
            name: partner.worldName || `${partner.name}'s World`,
            worldSettings: hostRules,
            rando: hostRando,
            worldId: partner.worldId,
          });
          chosen.worldSettings = { ...hostRules };
          chosen.rando = hostRando;
          world = chosen;
          await saveWorld(chosen);

          const sram = await readWorldSram(chosen.id, 1);
          const saveDesc = existing ? `Save: ${chosen.name} (${worldBadge(chosen, sram)})` : "Save: New save";
          wait.status = `Joined ${partner.name}'s world - Waiting for them to start`;
          wait.subtitle = `${worldRulesSummary(hostRules)} - ${saveDesc}`;
          // Allow cycling among compatible local saves (or fresh save) while waiting for host!
          const allWorlds = await loadWorlds(hostRules);
          const compatible = allWorlds.filter((w) =>
            (w.rando?.seed ?? "") === (hostRando?.seed ?? "") && w.id !== chosen.id);
          if (compatible.length > 0 || existing) {
            let pickIdx = 0;
            const options: (WorldSave | "fresh")[] = [chosen, ...(existing ? ["fresh" as const] : []), ...compatible];
            const updateLabel = async () => {
              const cur = options[pickIdx];
              if (cur === "fresh") {
                world = createWorld({
                  name: partner!.worldName || `${partner!.name}'s World`,
                  worldSettings: hostRules,
                  rando: hostRando,
                  worldId: partner!.worldId,
                });
                wait.subtitle = `${worldRulesSummary(hostRules)} - Save: New save`;
              } else {
                world = cur;
                world.worldSettings = { ...hostRules };
                const d = await readWorldSram(cur.id, 1);
                wait.subtitle = `${worldRulesSummary(hostRules)} - Save: ${cur.name} (${worldBadge(cur, d)})`;
              }
            };
            wait.setItems([{ label: "Switch local save", id: "cycleSave" }], "Leave");
            wait.onPick = (id) => {
              if (id === "cycleSave") {
                pickIdx = (pickIdx + 1) % options.length;
                void updateLabel();
              }
            };
          } else {
            wait.setItems([], "Leave");
          }

          host.onReliable = (m) => {
            if (m.t === "start") {
              if (world) void saveWorld(world);
              wait.force = "done";
            }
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
    if (r === "cancel" || !world) {
      abort.abort();
      (link as Link | null)?.close("left");
      host.game.destroy();
      if (failure) await app.run(new MessageScreen("COULDN'T CONNECT", failure));
      return;
    }

    document.title = `With ${partner!.name} · Zero Mission Co-op`;
    const activeWorld = world;
    await this.play(
      [{ host, device: { kind: "keyboard" }, saveKey: worldSramKey(activeWorld.id, 1), label: "You" }],
      [link!],
      hosting ? code : null,
      activeWorld.fileSlot,
      {
        isHost: hosting,
        hostName: hosting ? app.settings.name : partner!.name,
        worldName: activeWorld.name,
        onSaveRules: hosting ? (rules) => { activeWorld.worldSettings = rules; void saveWorld(activeWorld); } : undefined,
      },
    );
    document.title = "Zero Mission Co-op";
  }
}
