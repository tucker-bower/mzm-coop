// The Randomizer, on the main menu (D66; Tucker: "upload a normal rom and get it randomized
// right there, like in sotn coop's mods menu"). A seed is a name: a new random one, or one
// typed (a partner's, or a race's). The game is then that seed until it's turned off, in
// every mode; online, a joiner on another seed is offered the host's (lobby.ts). Each seed
// keeps its own saves. The spoiler log says where everything is.
import type { App } from "../ui/app.ts";
import { MessageScreen, TextEntry } from "../ui/screens/index.ts";
import type { Lobby } from "./lobby.ts";
import { newSeedName, spoiler } from "../rando/fill.ts";
import { download } from "./saves.ts";

const HEADING = "RANDOMIZER";

export async function randomizer(app: App, lobby: Lobby, retail: boolean): Promise<void> {
  if (!retail) {
    await app.run(new MessageScreen(HEADING, "The randomizer starts from the original Metroid Zero Mission (USA) ROM, and yours is " +
      "already modified or randomized. Change ROM to the original to use it."));
    return;
  }
  for (;;) {
    const seed = lobby.rom.seed;
    const about = seed
      ? `Playing seed ${seed.seed}. Every ability is at another ability's place, and every tank at another tank's. ` +
        "Its saves are its own. Online, your partner gets the same seed when they join."
      : "Every ability moves to another ability's place, and every tank to another tank's, always so the game can be " +
        "finished. Choose a seed: a new one, or type the one your partner or race is playing.";
    const choices = seed
      ? ["New random seed", "Type a seed", "Spoiler log", "Turn off", "Back"]
      : ["New random seed", "Type a seed", "Back"];
    const pick = choices[await app.run(new MessageScreen(HEADING, about, choices))];
    if (!pick || pick === "Back") return;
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
      await lobby.useSeed(next);
      app.toast(next ? `Seed ${next}: new places for everything.` : "Randomizer off: the game as it is.");
    } catch (e) {
      await app.run(new MessageScreen(HEADING, e instanceof Error ? e.message : String(e)));
    }
  }
}
