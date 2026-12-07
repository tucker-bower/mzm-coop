// The page's bootstrap: load the core and patch, take the ROM, then the main menu.
// Everything runs in this tab. Getting players into a game is play/lobby.ts.
import { loadCore, type Core } from "./core.ts";
import { applyPatch, PatchError, type CoopPatch } from "./patch.ts";
import { kvDelete, identify } from "./rom.ts";
import { makeArt, TitleBackdrop } from "./art.ts";
import { App } from "./ui/app.ts";
import { getRom } from "./ui/rom_drop.ts";
import { MainMenu, SettingsScreen, HelpScreen, MessageScreen, SavesScreen } from "./ui/screens/index.ts";
import { checkSave, readSlot, writeSlot, download, pickFile } from "./play/saves.ts";
import { romMaker, loadSeedChoice, type GameRom } from "./play/game_rom.ts";
import { randomizer } from "./play/rando_menu.ts";
import { load as loadSettings } from "./settings.ts";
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
      const choice = await loadSeedChoice();
      game = await makeRom(choice?.seed ?? null, choice?.settings).catch(() => makeRom(null));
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
  const lobby = new Lobby(app, core, game, makeRom);

  if (invited) await lobby.online(false, invited);
  invited = null;
  for (;;) {
    const choice = await app.run(new MainMenu(lobby.rom.note));
    if (choice === "solo") await lobby.solo();
    else if (choice === "couch") await lobby.couch();
    else if (choice === "host") await lobby.online(true);
    else if (choice === "join") await lobby.online(false);
    else if (choice === "saves") await saves(app, lobby.rom);
    else if (choice === "rando") await randomizer(app, lobby, isRetail);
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
  }
}

/** Your saves (D41): each one downloaded as a .sav, or replaced by one. A randomizer seed's
 *  are its own (D66): these are the game's being played. */
async function saves(app: App, game: GameRom): Promise<void> {
  const slots = game.slots;
  for (;;) {
    const kept = await Promise.all(slots.map(async (s) => !!(await readSlot(s))));
    const i = await app.run(new SavesScreen(slots.map((s) => s.label), kept));
    if (i < 0) return;
    const slot = slots[i];
    const heading = `${slot.label.toUpperCase()} SAVE`;
    const choices = kept[i] ? ["Download", "Load from a file", "Back"] : ["Load from a file", "Back"];
    const pick = choices[await app.run(new MessageScreen(heading, kept[i] ? "Download this save as a file, or replace it with one?" : "Nothing is saved here yet.", choices))];
    if (pick === "Download") {
      const data = await readSlot(slot);
      if (data) download(slot.file, data);
    } else if (pick === "Load from a file") {
      const file = await pickFile();
      if (!file) continue;
      const checked = checkSave(file.data);
      if ("error" in checked) {
        await app.run(new MessageScreen(heading, checked.error));
        continue;
      }
      if (kept[i]) {
        const sure = await app.run(new MessageScreen(heading, `Replace this save with ${file.name}? Download it first if you might want it back.`, ["Replace", "Back"]));
        if (sure !== 0) continue;
      }
      await writeSlot(slot, checked.save);
      await app.run(new MessageScreen(heading, `Loaded ${file.name}. It's your ${slot.label.toLowerCase()} save now.`));
    }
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
