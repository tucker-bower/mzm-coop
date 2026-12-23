// Backing up and restoring every world (D75), from Settings -> Saves. Select World's import
// takes a backup too. The file itself is backup.ts.
import type { App } from "../ui/app.ts";
import { MessageScreen } from "../ui/screens/index.ts";
import { kvGet, kvKeys, kvSet } from "../rom.ts";
import { backupAge, backupName, makeBackup, planRestore, readBackup, type WorldCopy } from "./backup.ts";
import { download, pickFile } from "./saves.ts";
import { loadWorlds, putWorlds, readWorldSram, worldSramKey } from "./worlds.ts";

const BACKED_UP_AT = "backup:at";

export const backupNote = async (): Promise<string> => backupAge(await kvGet<number>(BACKED_UP_AT));

const count = (n: number): string => `${n} world${n === 1 ? "" : "s"}`;

/** Every world here with its saves, or null if one that's stored couldn't be read: a backup
 *  that quietly left it out would be worse than none. */
async function worldsHere(app: App): Promise<WorldCopy[] | null> {
  const worlds = await loadWorlds(app.settings.adventure);
  const keys = new Set(await kvKeys());
  const copies: WorldCopy[] = [];
  for (const world of worlds) {
    const sram = await readWorldSram(world.id, 1), sram2 = await readWorldSram(world.id, 2);
    if ((!sram && keys.has(worldSramKey(world.id, 1))) || (!sram2 && keys.has(worldSramKey(world.id, 2)))) return null;
    copies.push({ world, sram, sram2 });
  }
  return copies;
}

export async function backUpWorlds(app: App): Promise<void> {
  const copies = await worldsHere(app);
  if (!copies) {
    await app.run(new MessageScreen("BACK UP", "This browser couldn't read one of your saves, so no backup was made. Reload the page and try again."));
    return;
  }
  if (!copies.length) {
    app.toast("No worlds to back up yet.");
    return;
  }
  const file = makeBackup(copies);
  const check = readBackup(file); // never hand over one that couldn't be restored
  if ("error" in check || planRestore(copies, check.copies).same.length !== copies.length) {
    await app.run(new MessageScreen("BACK UP", "Something went wrong making the backup, so it wasn't saved. Please export your worlds one by one from Select World."));
    return;
  }
  download(backupName(), file);
  await kvSet(BACKED_UP_AT, Date.now());
  app.toast(`Backed up ${count(copies.length)} to your downloads.`);
}

/** Brings back a backup's worlds: asks for the file, unless it's given one. */
export async function restoreWorlds(app: App, data?: Uint8Array): Promise<void> {
  data ??= (await pickFile(".json"))?.data;
  if (!data) return;
  const read = readBackup(data);
  const here = await worldsHere(app);
  if ("error" in read || !here) {
    await app.run(new MessageScreen("RESTORE", "error" in read ? read.error : "This browser couldn't read your saves. Reload the page and try again."));
    return;
  }
  const plan = planRestore(here, read.copies);
  const bring = [...plan.add];
  if (plan.differ.length) {
    const names = plan.differ.slice(0, 3).map((c) => c.world.name).join(", ") + (plan.differ.length > 3 ? ` and ${plan.differ.length - 3} more` : "");
    const pick = await app.run(new MessageScreen("RESTORE",
      `Different progress here and in the backup: ${names}.\nUsing the backup's replaces the progress here.`,
      ["Keep mine", "Use backup's", "Cancel"]));
    if (pick !== 0 && pick !== 1) return;
    if (pick === 1) bring.push(...plan.differ);
  }
  if (!bring.length) {
    app.toast("Nothing to restore: your worlds are all here.");
    return;
  }
  if (await putWorlds(bring)) app.toast(`Restored ${count(bring.length)}.`);
  else await app.run(new MessageScreen("RESTORE", "This browser couldn't store it all. Free some space and restore again."));
}
