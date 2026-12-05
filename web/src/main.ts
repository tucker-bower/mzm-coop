// The page's bootstrap: load the core and patch, take the ROM, then the main menu.
// Everything runs in this tab. Getting players into a game is play/lobby.ts.
import { loadCore, type Core } from "./core.ts";
import { applyPatch, PatchError, type CoopPatch } from "./patch.ts";
import { kvDelete, sha1 } from "./rom.ts";
import { makeArt, TitleBackdrop } from "./art.ts";
import { App } from "./ui/app.ts";
import { getRom } from "./ui/rom_drop.ts";
import { MainMenu, SettingsScreen, HelpScreen, MessageScreen } from "./ui/screens/index.ts";
import { load as loadSettings } from "./settings.ts";
import { Lobby } from "./play/lobby.ts";
import { codeFromHash } from "./link/rtc.ts";

const $ = (id: string) => document.getElementById(id)!;

async function main(): Promise<void> {
  const [mod, patch] = await Promise.all([
    import(/* @vite-ignore */ new URL("./core/mzcore.js", document.baseURI).href),
    fetch("coop.patch.json").then((r) => r.json() as Promise<CoopPatch>),
  ]);
  const core: Core = await loadCore(mod.default);
  $("loading").hidden = true;

  // A join link (`#K7QX2M`): straight into the partner's room once the ROM is in.
  let invited = codeFromHash(location.hash);
  if (invited) history.replaceState(null, "", location.pathname + location.search);
  const { rom, note } = await getRom(invited !== null);
  let coopRom: Uint8Array;
  try {
    coopRom = applyPatch(rom, patch);
  } catch (e) {
    $("drop").hidden = false;
    $("drop-msg").textContent = e instanceof PatchError ? e.message : String(e);
    await kvDelete("rom");
    return;
  }
  const settings = loadSettings();
  const canvas = $("screen") as HTMLCanvasElement;
  canvas.hidden = false;
  const app = new App(canvas, makeArt(core, rom), settings);
  app.audio.volume = settings.player.volume / 100;
  app.backdrop = new TitleBackdrop(core, rom);
  window.addEventListener("pointerdown", () => app.audio.resume());
  window.addEventListener("keydown", () => app.audio.resume());
  const lobby = new Lobby(app, core, coopRom, await sha1(coopRom));

  if (invited) await lobby.online(false, invited);
  invited = null;
  for (;;) {
    const choice = await app.run(new MainMenu(note));
    if (choice === "solo") await lobby.solo();
    else if (choice === "couch") await lobby.couch();
    else if (choice === "host") await lobby.online(true);
    else if (choice === "join") await lobby.online(false);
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

main().catch((e) => {
  console.error(e);
  const el = document.getElementById("loading");
  if (el) {
    el.hidden = false;
    el.textContent = `Something went wrong: ${e instanceof Error ? e.message : e}`;
  }
});
