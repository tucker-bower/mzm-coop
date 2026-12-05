// The page: bring your ROM, then the menus. Everything runs in this tab.
import { loadCore, type Core, Key } from "./core.ts";
import { applyPatch, PatchError, type CoopPatch } from "./patch.ts";
import { identify, kvGet, kvSet, kvDelete, sha1 } from "./rom.ts";
import { makeArt, TitleBackdrop } from "./art.ts";
import { App } from "./ui/app.ts";
import { MainMenu, SettingsScreen, HelpScreen, TextEntry, MessageScreen, WaitScreen } from "./ui/screens.ts";
import { load as loadSettings } from "./settings.ts";
import { CoopHost } from "./link/host.ts";
import { localPair, PROTOCOL, type Helo, type Link } from "./link/protocol.ts";
import { hostRoom, joinRoom, newRoomCode, normalizeCode } from "./link/rtc.ts";
import { Session, type Seat } from "./play/session.ts";
import type { Device } from "./ui/input.ts";

const $ = (id: string) => document.getElementById(id)!;

async function getRom(): Promise<{ rom: Uint8Array; note: string }> {
  const stored = await kvGet<Uint8Array>("rom");
  if (stored) {
    const rom = new Uint8Array(stored);
    const id = await identify(rom);
    if (id.kind !== "wrong") return { rom, note: id.kind === "retail" ? "Metroid Zero Mission (USA)" : "Zero Mission (USA), randomized or modified" };
  }
  // First visit: the drop zone.
  const drop = $("drop");
  const msg = $("drop-msg");
  drop.hidden = false;
  return new Promise((resolve) => {
    const take = async (file: File) => {
      msg.textContent = "Checking…";
      const rom = new Uint8Array(await file.arrayBuffer());
      const id = await identify(rom);
      if (id.kind === "wrong") {
        msg.textContent = id.message;
        drop.classList.add("bad");
        return;
      }
      await kvSet("rom", rom);
      drop.hidden = true;
      resolve({ rom, note: id.kind === "retail" ? "Metroid Zero Mission (USA)" : "Zero Mission (USA), randomized or modified" });
    };
    const input = $("file") as HTMLInputElement;
    input.onchange = () => input.files?.[0] && void take(input.files[0]);
    window.addEventListener("dragover", (e) => {
      e.preventDefault();
      drop.classList.add("over");
    });
    window.addEventListener("dragleave", () => drop.classList.remove("over"));
    window.addEventListener("drop", (e) => {
      e.preventDefault();
      drop.classList.remove("over");
      const f = e.dataTransfer?.files?.[0];
      if (f) void take(f);
    });
  });
}

/** Runs the game's own intro and title by itself, to the file select (adventure setting). */
function skipToFileSelect(host: CoopHost): void {
  const g = host.game;
  for (let i = 0; i < 1200 && g.read16(0x03000c70) !== 3; i++) g.runFrame(i % 20 < 2 ? Key.Start : 0);
}

/** Trades HELO on a new link and checks the partner is on the same game. */
function handshake(link: Link, mine: Helo): Promise<Helo> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("Your partner didn't answer.")), 10000);
    link.onReliable = (m) => {
      if (m.t !== "helo") return;
      clearTimeout(t);
      if (m.v !== PROTOCOL) reject(new Error("You and your partner are on different versions. Both of you reload the page."));
      else if (m.rom !== mine.rom) reject(new Error("Your games are different files. For a randomizer, you both need the same seed's ROM."));
      else resolve(m);
    };
    link.onClose = (r) => reject(new Error(r));
    link.sendReliable(mine);
  });
}

async function main(): Promise<void> {
  const [mod, patch] = await Promise.all([
    import(/* @vite-ignore */ new URL("./core/mzcore.js", document.baseURI).href),
    fetch("coop.patch.json").then((r) => r.json() as Promise<CoopPatch>),
  ]);
  const core: Core = await loadCore(mod.default);
  $("loading").hidden = true;

  const { rom, note } = await getRom();
  let coopRom: Uint8Array;
  try {
    coopRom = applyPatch(rom, patch);
  } catch (e) {
    $("drop").hidden = false;
    $("drop-msg").textContent = e instanceof PatchError ? e.message : String(e);
    await kvDelete("rom");
    return;
  }
  const romHash = await sha1(coopRom);
  const art = makeArt(core, rom);
  const settings = loadSettings();
  const canvas = $("screen") as HTMLCanvasElement;
  canvas.hidden = false;
  const app = new App(canvas, art, settings);
  app.audio.volume = settings.player.volume / 100;
  app.backdrop = new TitleBackdrop(core, rom);
  window.addEventListener("pointerdown", () => app.audio.resume());
  window.addEventListener("keydown", () => app.audio.resume());

  const newHost = () => new CoopHost(core.newGame(coopRom), { ...app.settings.adventure });
  const me = () => ({ name: app.settings.name, suit: app.settings.player.suit });

  async function play(seats: Seat[], links: Link[], code: string | null): Promise<void> {
    const s = new Session(seats, links, code, app.settings.player.couchAudio);
    s.setLayout(app.settings.player.couchLayout === 1);
    await s.loadSaves();
    if (app.settings.adventure.skipIntro) seats.forEach((seat) => skipToFileSelect(seat.host));
    for (const l of links) l.onClose = (r) => s.partnerLeft(r);
    for (const seat of seats) seat.host.onReliable = (m) => {
      if (m.t === "bye") s.partnerLeft("Your partner left.");
    };
    await app.run(s);
    s.writeSaves();
    seats.forEach((seat) => seat.host.game.destroy());
  }

  async function online(hosting: boolean): Promise<void> {
    let code: string;
    if (hosting) code = newRoomCode();
    else {
      const typed = await app.run(new TextEntry("ROOM CODE", "", 6));
      if (!typed) return;
      code = normalizeCode(typed);
    }
    const streamer = app.settings.player.streamer === 1;
    const wait = new WaitScreen(hosting ? "HOST ONLINE" : "JOIN ONLINE",
      hosting ? "Send your partner this room code. Waiting for them to join" : "Connecting to the host",
      hosting ? (streamer ? "* * * * * *" : code) : null,
      hosting ? [{ label: "Copy code", id: "copy" }] : []);
    wait.onPick = (id) => {
      if (id === "copy") void navigator.clipboard?.writeText(code).then(() => app.toast("Room code copied."), () => app.toast(code, 400));
    };
    if (hosting) void navigator.clipboard?.writeText(code).catch(() => {});
    const abort = new AbortController();
    let link: Link | null = null;
    let partner: Helo | null = null;
    let failure: string | null = null;
    const host = newHost();
    (async () => {
      try {
        link = await (hosting ? hostRoom(code, abort.signal) : joinRoom(code, abort.signal));
        wait.status = "Linked. Checking your games match";
        partner = await handshake(link, host.helo(romHash, app.settings.name, app.settings.player.suit, hosting));
        if (!hosting && partner.rules) host.rules = { ...host.rules, ...partner.rules };
        host.attach(link);
        host.partner = { name: partner.name, suit: partner.suit };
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
    await play([{ host, device: { kind: "keyboard" }, saveKey: hosting ? "sram:host" : `sram:guest`, label: "You" }],
      [link!], hosting ? code : null);
    document.title = "Zero Mission Co-op";
  }

  async function couch(): Promise<void> {
    const pads = app.input.padCount();
    let devices: [Device, Device];
    if (pads >= 2) devices = [{ kind: "pad", index: 0 }, { kind: "pad", index: 1 }];
    else {
      if (pads === 0) {
        const go = await app.run(new MessageScreen("COUCH CO-OP",
          "Player 2 needs a controller. Plug one in and press a button on it, then choose Continue.", ["Continue", "Back"]));
        if (go !== 0) return;
      }
      devices = [{ kind: "keyboard" }, { kind: "pad", index: 0 }];
    }
    const [la, lb] = localPair();
    const a = newHost(), b = newHost();
    a.attach(la);
    b.attach(lb);
    a.partner = { name: "Player 2", suit: app.settings.player.suit === 2 ? 0 : 2 };
    b.partner = { name: "Player 1", suit: app.settings.player.suit };
    await play([
      { host: a, device: devices[0], saveKey: "sram:couch1", label: "Player 1" },
      { host: b, device: devices[1], saveKey: "sram:couch2", label: "Player 2" },
    ], [la, lb], null);
  }

  for (;;) {
    const choice = await app.run(new MainMenu(note));
    if (choice === "solo") await play([{ host: newHost(), device: { kind: "keyboard" }, saveKey: "sram:solo", label: "You" }], [], null);
    else if (choice === "couch") await couch();
    else if (choice === "host") await online(true);
    else if (choice === "join") await online(false);
    else if (choice === "adventure") await app.run(new SettingsScreen(app, "adventure"));
    else if (choice === "you") {
      await app.run(new SettingsScreen(app, "you"));
      app.audio.volume = app.settings.player.volume / 100;
    } else if (choice === "help") await app.run(new HelpScreen());
    else if (choice === "rom") {
      const sure = await app.run(new MessageScreen("CHANGE ROM", "Forget this ROM and choose another? Your saves stay.", ["Yes", "No"]));
      if (sure === 0) {
        await kvDelete("rom");
        location.reload();
        return;
      }
    }
    void me;
  }
}

main().catch((e) => {
  console.error(e);
  const el = document.getElementById("loading");
  if (el) {
    el.hidden = false;
    el.textContent = `Something went wrong: ${e instanceof Error ? e.message : e}`;
  }
});
