// Shared World Save selection, creation, import, and management flow (#42, D73).
// Used by Host Online, Couch Co-op, and Play Solo so every play mode uses the same mental model.
import type { App } from "../ui/app.ts";
import { MessageScreen, NewWorldScreen, SelectWorldScreen, SettingsScreen, TextEntry } from "../ui/screens/index.ts";
import {
  createWorld, deleteWorld, formatSlotSummary, inspectSave, loadWorlds, readWorldSram,
  saveWorld, worldBadge, writeWorldSram, type WorldSave,
} from "./worlds.ts";
import { checkSave, download, pickFile } from "./saves.ts";
import { looksLikeBackup } from "./backup.ts";
import { restoreWorlds } from "./backup_menu.ts";
import { loadRandoSettings, saveRandoSettings } from "./game_rom.ts";
import { generate, spoiler } from "../rando/fill.ts";
import { worldRulesSummary } from "../settings.ts";

async function loadSramMap(worlds: WorldSave[]): Promise<Map<string, Uint8Array>> {
  const map = new Map<string, Uint8Array>();
  await Promise.all(worlds.map(async (w) => {
    const data = await readWorldSram(w.id, 1);
    if (data) map.set(w.id, data);
  }));
  return map;
}

/** Handles Export .sav, Spoiler log, Rename, and Delete for an existing WorldSave. */
async function manageWorld(app: App, world: WorldSave, sram: Uint8Array | undefined): Promise<void> {
  const choices = [
    ...(sram ? ["Export .sav"] : []),
    ...(world.rando ? ["Download spoiler log"] : []),
    "Rename",
    "Delete",
    "Back",
  ];
  const info = `${worldBadge(world, sram)}\n${worldRulesSummary(world.worldSettings)}` +
    (world.rando ? `\nRandomizer seed: ${world.rando.seed}` : "");
  const pick = choices[await app.run(new MessageScreen(world.name.toUpperCase(), info, choices))];
  if (!pick || pick === "Back") return;
  if (pick === "Export .sav" && sram) {
    const tag = world.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "world";
    download(`mzm-coop-${tag}.sav`, sram);
    app.toast(`Exported ${world.name}.sav`);
  } else if (pick === "Download spoiler log" && world.rando) {
    const s = generate(world.rando.seed, world.rando.settings);
    download(`mzm-coop-spoiler-${s.seed}.txt`, new TextEncoder().encode(spoiler(s)));
    app.toast("Spoiler log downloaded.");
  } else if (pick === "Rename") {
    const typed = await app.run(new TextEntry("RENAME WORLD", world.name, 28, false));
    if (typed?.trim()) {
      world.name = typed.trim().slice(0, 28);
      await saveWorld(world);
      app.toast(`Renamed to ${world.name}.`);
    }
  } else if (pick === "Delete") {
    const sure = await app.run(new MessageScreen("DELETE WORLD",
      `Delete "${world.name}" and its saved progress? Export its .sav first if you might want it back.`,
      ["Delete", "Cancel"]));
    if (sure === 0) {
      await deleteWorld(world.id);
      app.toast(`Deleted ${world.name}.`);
    }
  }
}

/** Imports a 32 KB .sav file as a new WorldSave (prompting for File A/B/C if multiple exist),
 *  or restores a backup's worlds (D75). */
async function importWorldSave(app: App): Promise<void> {
  const file = await pickFile(".sav,.srm,.bin,.json");
  if (!file) return;
  if (looksLikeBackup(file.data)) return restoreWorlds(app, file.data);
  const checked = checkSave(file.data);
  if ("error" in checked) {
    await app.run(new MessageScreen("IMPORT .SAV", checked.error));
    return;
  }
  const slots = inspectSave(checked.save);
  const populated = slots.filter((s) => s.exists);
  let fileSlot: 0 | 1 | 2 = populated[0]?.slot ?? 0;
  if (populated.length > 1) {
    const labels = populated.map((s) => `File ${["A", "B", "C"][s.slot]}: ${formatSlotSummary(s)}`);
    const pick = await app.run(new MessageScreen("CHOOSE FILE SLOT", "This .sav has multiple files. Which one should this world open?", [...labels, "Cancel"]));
    if (pick < 0 || pick >= populated.length) return;
    fileSlot = populated[pick].slot;
  }
  const baseName = file.name.replace(/\.(sav|srm|bin)$/i, "").slice(0, 28) || "Imported World";
  const typed = await app.run(new TextEntry("WORLD NAME", baseName, 28, false));
  if (!typed?.trim()) return;
  const world = createWorld({ name: typed.trim(), worldSettings: app.settings.adventure, fileSlot });
  await writeWorldSram(world.id, checked.save, 1);
  await saveWorld(world);
  app.toast(`Imported "${world.name}".`);
}

/**
 * Full Select World -> [New World] -> World Settings flow.
 * Returns the confirmed WorldSave (already persisted with updated World settings), or null on Cancel.
 */
export async function pickWorld(
  app: App,
  heading: string,
  confirmLabel: string,
  retail: boolean,
): Promise<WorldSave | null> {
  for (;;) {
    const worlds = await loadWorlds(app.settings.adventure);
    const srams = await loadSramMap(worlds);
    const sel = await app.run(new SelectWorldScreen(heading, worlds, srams));
    if (sel.kind === "back") return null;
    if (sel.kind === "import") {
      await importWorldSave(app);
      continue;
    }
    if (sel.kind === "manage") {
      await manageWorld(app, sel.world, srams.get(sel.world.id));
      continue;
    }

    let world: WorldSave;
    if (sel.kind === "new") {
      const defName = `World ${worlds.length + 1}`;
      const randoPref = await loadRandoSettings();
      const cfg = await app.run(new NewWorldScreen(defName, retail, randoPref));
      if (!cfg) continue;
      if (cfg.rando) await saveRandoSettings(cfg.rando.settings);
      world = createWorld({ name: cfg.name, worldSettings: app.settings.adventure, rando: cfg.rando });
    } else {
      world = sel.world;
    }

    // Always show World settings so the player can review/adjust them for this save before playing.
    const draft = { ...world.worldSettings };
    const res = await app.run(new SettingsScreen(app, "world", {
      values: draft,
      confirmLabel,
      subtitle: world.name,
    }));
    if (res !== "confirm") continue;
    world.worldSettings = draft;
    await saveWorld(world);
    return world;
  }
}
