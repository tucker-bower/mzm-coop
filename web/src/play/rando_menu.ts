// The Randomizer, on the main menu (D66, #28; Tucker: "upload a normal rom and get it randomized
// right there, like in sotn coop's mods menu"). A seed is a name plus its logic/starting-item
// settings: a new random one, or one typed (a partner's, or a race's). The game is then that
// seed until it's turned off, in every mode; online, a joiner on another seed or settings is
// offered the host's (lobby.ts). Each seed keeps its own saves. The spoiler log says where everything is.
import type { App } from "../ui/app.ts";
import { MessageScreen, RandoSettingsScreen, TextEntry } from "../ui/screens/index.ts";
import type { Lobby } from "./lobby.ts";
import { newSeedName, sameRandoSettings, settingsSummary, spoiler } from "../rando/fill.ts";
import { loadRandoSettings, saveRandoSettings } from "./game_rom.ts";
import { download } from "./saves.ts";

const HEADING = "RANDOMIZER";

export async function randomizer(app: App, lobby: Lobby, retail: boolean): Promise<void> {
  if (!retail) {
    await app.run(new MessageScreen(HEADING, "The randomizer starts from the original Metroid Zero Mission (USA) ROM, and yours is " +
      "already modified or randomized. Change ROM to the original to use it."));
    return;
  }
  let opts = lobby.rom.seed ? { ...lobby.rom.seed.settings } : await loadRandoSettings();
  for (;;) {
    const seed = lobby.rom.seed;
    const activeOpts = seed ? seed.settings : opts;
    const about = seed
      ? `Playing seed ${seed.seed}. ${settingsSummary(activeOpts)}. ` +
        "Its saves are its own. Online, your partner gets the same seed and settings when they join."
      : `Every ability moves to another ability's place, and every tank to another tank's, always beatable. ` +
        `Settings: ${settingsSummary(activeOpts)}.`;
    const choices = seed
      ? ["New random seed", "Type a seed", "Settings", "Spoiler log", "Turn off", "Back"]
      : ["New random seed", "Type a seed", "Settings", "Back"];
    const pick = choices[await app.run(new MessageScreen(HEADING, about, choices))];
    if (!pick || pick === "Back") return;
    if (pick === "Settings") {
      const nextOpts = await app.run(new RandoSettingsScreen(activeOpts));
      opts = nextOpts;
      await saveRandoSettings(opts);
      if (seed && !sameRandoSettings(seed.settings, opts)) {
        try {
          await lobby.useSeed(seed.seed, opts);
          app.toast(`Updated seed ${seed.seed} with new settings.`);
        } catch (e) {
          await app.run(new MessageScreen(HEADING, e instanceof Error ? e.message : String(e)));
        }
      }
      continue;
    }
    if (pick === "Spoiler log" && seed) {
      download(`mzm-coop-spoiler-${seed.seed}.txt`, new TextEncoder().encode(spoiler(seed)));
      continue;
    }
    let next: string | null;
    if (pick === "Turn off") next = null;
    else if (pick === "New random seed") next = newSeedName();
    else {
      const typed = await app.run(new TextEntry("SEED", "", 40, false));
      if (!typed?.trim()) continue;
      next = typed.trim();
    }
    try {
      await lobby.useSeed(next, next ? opts : undefined);
      app.toast(next ? `Seed ${next}: new places for everything.` : "Randomizer off: the game as it is.");
    } catch (e) {
      await app.run(new MessageScreen(HEADING, e instanceof Error ? e.message : String(e)));
    }
  }
}
