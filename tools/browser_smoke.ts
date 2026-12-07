// Drives the built page in headless Chromium and saves screenshots to .env/out/web/.
// Needs dist/ (npm run build), roms/mzm_us.gba, and `npx playwright install chromium`.
// `--online` also links two tabs through the real signalling server.
// `--site <url>` tests a published site (the live one: https://tucker-bower.github.io/mzm-coop/)
// instead of dist/.
import { chromium, type Page } from "playwright";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { core, coopRom, ready, loadCheckpoint } from "../harness/lib.ts";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const OUT = join(ROOT, ".env/out/web");
const ROM = join(ROOT, "roms/mzm_us.gba");
mkdirSync(OUT, { recursive: true });
const at = process.argv.indexOf("--site");
const SITE = at > 0 ? process.argv[at + 1] : null;
if (!SITE && !existsSync(join(DIST, "main.js"))) throw new Error("run npm run build first");

const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".json": "application/json", ".map": "application/json" };
const server = createServer((req, res) => {
  const path = join(DIST, decodeURIComponent((req.url ?? "/").split("?")[0]).replace(/\/$/, "/index.html"));
  if (!path.startsWith(DIST) || !existsSync(path)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" }).end(readFileSync(path));
});
if (!SITE) await new Promise<void>((r) => server.listen(8091, r));
const URL = SITE ?? "http://localhost:8091/";

const browser = await chromium.launch();
const errors: string[] = [];

async function open(url = URL): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
  await page.goto(url);
  await page.waitForSelector("#drop:not([hidden])", { timeout: 20000 });
  const invited = await page.textContent("#drop-msg");
  if (url.includes("#") && !invited?.includes("invited")) errors.push(`join link: the drop page says "${invited}"`);
  await page.setInputFiles("#file", ROM);
  await page.waitForSelector("#screen:not([hidden])", { timeout: 20000 });
  await page.waitForTimeout(1500);
  return page;
}
const shot = (page: Page, name: string) => page.locator("#screen").screenshot({ path: join(OUT, `${name}.png`) });
async function keys(page: Page, ...codes: string[]): Promise<void> {
  for (const c of codes) {
    await page.keyboard.press(c);
    await page.waitForTimeout(120);
  }
}

const page = await open();
await shot(page, "01-main-menu");
// Your saves, fifth (D41): a file that isn't a save is refused; a real one loads into Solo,
// and downloads back the same.
{
  const g = (await core()).newGame(coopRom());
  loadCheckpoint(g, await ready());
  const sav = g.saveData();
  g.destroy();
  writeFileSync(join(OUT, "test.sav"), sav);
  writeFileSync(join(OUT, "not-a-save.sav"), new Uint8Array(0x8000));
  const load = async (file: string) => {
    const chooser = page.waitForEvent("filechooser");
    await keys(page, "Enter");
    await (await chooser).setFiles(join(OUT, file));
    await page.waitForTimeout(400);
  };
  await keys(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "Enter");
  await page.waitForTimeout(300);
  await shot(page, "01b-your-saves");
  await keys(page, "ArrowDown", "Enter"); // Solo
  await page.waitForTimeout(300);
  const kept = await page.evaluate(() => new Promise<boolean>((ok) => {
    const r = indexedDB.open("mzm-coop");
    r.onsuccess = () => { try { const q = r.result.transaction("kv").objectStore("kv").get("sram:solo"); q.onsuccess = () => ok(!!q.result); } catch { ok(false); } };
    r.onerror = () => ok(false);
  }));
  if (kept) await keys(page, "ArrowDown"); // Download is first when there's a save
  await load("not-a-save.sav");
  await shot(page, "01c-not-a-save");
  await keys(page, "Enter"); // OK: back to the saves
  await page.waitForTimeout(300);
  await keys(page, "ArrowDown", "Enter");
  await page.waitForTimeout(300);
  if (kept) await keys(page, "ArrowDown");
  await load("test.sav");
  if (kept) {
    await keys(page, "Enter"); // Replace
    await page.waitForTimeout(400);
  }
  await shot(page, "01d-save-loaded");
  await keys(page, "Enter");
  await page.waitForTimeout(300);
  await shot(page, "01e-saves-after");
  await keys(page, "ArrowDown", "Enter"); // Solo: Download
  await page.waitForTimeout(300);
  const dl = page.waitForEvent("download");
  await keys(page, "Enter");
  const got = readFileSync(await (await dl).path());
  if (!Buffer.from(sav).equals(got)) throw new Error(`the downloaded save differs from the one loaded (${got.length} bytes)`);
  console.log("saves: a bad file refused, a .sav loaded into Solo and downloaded back the same");
  await keys(page, "Escape");
  await page.waitForTimeout(300);
  await keys(page, "Escape");
  await page.waitForTimeout(300);
}
// The randomizer, sixth (D66): a new random seed on the player's ROM, its spoiler log, then off again.
await keys(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "Enter");
await page.waitForTimeout(300);
await shot(page, "01f-randomizer");
await keys(page, "Enter"); // New random seed
await page.waitForTimeout(1500);
await shot(page, "01g-randomizer-on");
{
  // Open Randomizer Settings, screenshot it, then close back to Randomizer menu (#28).
  await keys(page, "ArrowDown", "ArrowDown", "Enter"); // Settings
  await page.waitForTimeout(300);
  await shot(page, "01h-randomizer-settings");
  await keys(page, "Escape");
  await page.waitForTimeout(300);
  const dl = page.waitForEvent("download");
  await keys(page, "ArrowDown", "ArrowDown", "ArrowDown", "Enter"); // Spoiler log
  const log = readFileSync(await (await dl).path(), "utf8");
  if (!/^Zero Mission Co-op randomizer \d+, seed \S+/.test(log) || !log.includes("Morph Ball") || !log.includes("Settings:")) {
    throw new Error(`the spoiler log isn't one: ${log.slice(0, 80)}`);
  }
  await page.waitForTimeout(300);
  await keys(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "Enter"); // Turn off
  await page.waitForTimeout(1500);
  await keys(page, "ArrowDown", "ArrowDown", "ArrowDown", "Enter"); // Back
  await page.waitForTimeout(300);
  console.log("randomizer: a seed made from the ROM, settings screen checked, its spoiler log downloaded, and turned off");
}
// Adventure settings: six down, ok.
await keys(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "Enter");
await page.waitForTimeout(300);
await shot(page, "02-adventure-presets");
await keys(page, "KeyS");
await shot(page, "03-adventure-coop");
await keys(page, "KeyS");
await shot(page, "04-adventure-challenge");
await keys(page, "Escape", "Escape");
await page.waitForTimeout(300);
// The main menu opens at the top each time. Your settings is eighth.
await keys(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "Enter");
await page.waitForTimeout(300);
await shot(page, "05-your-settings");
await keys(page, "KeyS");
await shot(page, "05b-your-picture");
// Controls, the last page: rebind A (jump) to C, then put the keyboard back.
await keys(page, "KeyA", "KeyA");
await shot(page, "05c-controls");
await keys(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "Enter");
await keys(page, "KeyC");
await shot(page, "05d-controls-rebound");
await keys(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "Enter");
await keys(page, "Escape", "Escape");
// Help, ninth.
await keys(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "Enter");
await page.waitForTimeout(300);
await shot(page, "06-help");
await keys(page, "ArrowRight");
await shot(page, "06b-help-together");
await keys(page, "Escape", "Escape");
// Couch with no controller: the offer to share the keyboard (D56), then back.
await keys(page, "ArrowDown", "ArrowDown", "Enter");
await page.waitForTimeout(300);
await shot(page, "06c-couch-share");
await keys(page, "Escape");
await page.waitForTimeout(300);
// Play solo, fourth.
await keys(page, "ArrowDown", "ArrowDown", "ArrowDown", "Enter");
await page.waitForTimeout(6000);
await shot(page, "07-solo");
// F9: a bug report (D59, D61): a note typed, then saved (and, with no relay built in, the
// mail app opened), with this game and its savestate in it.
{
  await keys(page, "F9");
  await page.waitForTimeout(200);
  await page.keyboard.type("Door stuck");
  await shot(page, "07b-report-note");
  const dl = page.waitForEvent("download");
  await keys(page, "Enter");
  const report = JSON.parse(gunzipSync(readFileSync(await (await dl).path())).toString("utf8"));
  if (report.kind !== "mzm-coop bug report" || report.seats?.length !== 1 || !String(report.seats[0].screenshot).startsWith("data:image/png")
    || !report.seats[0].states?.now || report.what !== "Door stuck")
    errors.push("F9 didn't save a whole bug report, with its note and savestate");
  else console.log(`report: F9 saved one (${report.seats[0].game.area}:${report.seats[0].game.room}, mode ${report.mode}, ${report.seats[0].states.earlier.length} earlier states)`);
  await page.waitForTimeout(200);
  await shot(page, "07c-report-saved");
}
await keys(page, "Escape");
await page.waitForTimeout(300);
await shot(page, "08-solo-menu");

if (process.argv.includes("--online")) {
  // Host in this tab, join from a second one, through the real signalling server.
  await keys(page, "ArrowDown", "ArrowDown");
  await shot(page, "08b-quit-focused");
  await keys(page, "Enter"); // Quit to menu
  await page.waitForTimeout(500);
  await shot(page, "08c-after-quit");
  await keys(page, "Enter"); // Host online
  await page.waitForTimeout(1500);
  await shot(page, "09-host-wait");
  // The host copies a join link; the partner just opens it (and drops their ROM).
  const invite: string = await page.evaluate(() => navigator.clipboard.readText());
  console.log("join link:", invite);
  if (!/#[A-HJ-NP-Z2-9]{6}$/.test(invite)) errors.push(`the host copied "${invite}", not a join link`);
  const guest = await open(invite);
  if (await guest.evaluate(() => location.hash)) errors.push("the join link's code stayed in the address bar");
  const t0 = Date.now();
  await guest.waitForTimeout(2000);
  await shot(guest, "11-join-wait");
  // Wait for the host to show Start (up to 30 s), then press it.
  let started = false;
  for (let i = 0; i < 30 && !started; i++) {
    await page.waitForTimeout(1000);
    started = await page.evaluate(() => document.title.includes("joined"));
  }
  if (started) console.log(`partner joined in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  else errors.push("online: partner didn't show as joined within 30 s");
  await shot(page, "12-host-joined");
  await keys(page, "Enter");
  await page.waitForTimeout(5000);
  await shot(page, "13-host-playing");
  await shot(guest, "14-guest-playing");
  const lag = await page.evaluate(() => document.title);
  console.log("host title:", lag);
}

await browser.close();
if (!SITE) server.close();
console.log(errors.length ? `errors:\n${errors.join("\n")}` : "no page errors");
console.log(`screenshots in ${OUT}`);
if (errors.length) process.exit(1);
