// The page's bootstrap: load the core and patch, take the ROM, then the main menu (#42 D73).
// Everything runs in this tab. Getting players into a game is play/lobby.ts.
import { loadCore, type Core } from "./core.ts";
import { PatchError, type CoopPatch } from "./patch.ts";
import { kvDelete, identify } from "./rom.ts";
import { makeArt, TitleBackdrop } from "./art.ts";
import { App } from "./ui/app.ts";
import { getRom } from "./ui/rom_drop.ts";
import { MainMenu, SettingsScreen, HelpScreen, MessageScreen } from "./ui/screens/index.ts";
import { romMaker, type GameRom } from "./play/game_rom.ts";
import { load as loadSettings } from "./settings.ts";
import { backUpWorlds, backupNote, restoreWorlds } from "./play/backup_menu.ts";
import { Lobby } from "./play/lobby.ts";
import { codeFromHash } from "./link/rtc.ts";
import { captureConsole } from "./play/report.ts";

const $ = (id: string) => document.getElementById(id)!;

captureConsole();

async function main(): Promise<void> {
  const [mod, patch] = await Promise.all([
    import(/* @vite-ignore */ new URL("./core/mzcore.js", document.baseURI).href),
    fetch("coop.patch.json").then((r) => {
      if (!r.ok) throw new Error(`Couldn't load co-op patch (HTTP ${r.status}).`);
      return r.json() as Promise<CoopPatch>;
    }),
  ]);
  const core: Core = await loadCore(mod.default);
  $("loading").hidden = true;

  // A join link (`#K7QX2M`): straight into the partner's room once the ROM is in.
  let invited = codeFromHash(location.hash);
  if (invited) history.replaceState(null, "", location.pathname + location.search);
  let rom!: Uint8Array, note!: string, isRetail = false, makeRom!: ReturnType<typeof romMaker>, game!: GameRom;
  let prompt: string | undefined;
  for (;;) {
    ({ rom, note } = await getRom(invited !== null, prompt));
    isRetail = (await identify(rom)).kind === "retail";
    makeRom = romMaker(rom, isRetail, patch, note);
    try {
      game = await makeRom(null);
      break;
    } catch (e) {
      await kvDelete("rom");
      prompt = e instanceof PatchError ? e.message : String(e);
    }
  }
  const settings = loadSettings();
  const canvas = $("screen") as HTMLCanvasElement;
  canvas.hidden = false;
  const app = new App(canvas, makeArt(core, rom), settings);
  app.audio.volume = settings.player.volume / 100;
  app.backdrop = new TitleBackdrop(core, rom);
  window.addEventListener("pointerdown", () => app.audio.resume());
  window.addEventListener("keydown", () => app.audio.resume());
  const lobby = new Lobby(app, core, game, makeRom, isRetail);

  if (invited) await lobby.online(false, invited);
  invited = null;
  for (;;) {
    const choice = await app.run(new MainMenu());
    if (choice === "host") await lobby.online(true);
    else if (choice === "join") await lobby.online(false);
    else if (choice === "couch") await lobby.couch();
    else if (choice === "solo") await lobby.solo();
    else if (choice === "settings") {
      let res = await app.run(new SettingsScreen(app, "you", { romNote: note, backupNote: await backupNote() }));
      while (res === "backup" || res === "restore") {
        await (res === "backup" ? backUpWorlds : restoreWorlds)(app);
        res = await app.run(new SettingsScreen(app, "you", { romNote: note, backupNote: await backupNote(), page: "Saves" }));
      }
      app.audio.volume = app.settings.player.volume / 100;
      if (res === "changeRom") {
        const sure = await app.run(new MessageScreen("CHANGE ROM", "Forget this ROM and choose another? Your worlds and saves stay.", ["Yes", "No"]));
        if (sure === 0) {
          await kvDelete("rom");
          location.reload();
          return;
        }
      }
    } else if (choice === "help") await app.run(new HelpScreen());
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
