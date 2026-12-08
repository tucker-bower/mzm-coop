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
// 1. Settings (5th item on the 7-item main menu: renamed from "Your settings", #42).
await keys(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "Enter");
await page.waitForTimeout(300);
await shot(page, "02-settings");
await keys(page, "KeyE"); // dynamic Q/E tab switch
await shot(page, "02b-settings-picture");
await keys(page, "KeyQ", "KeyQ"); // Controls page
await shot(page, "02c-settings-controls");
await keys(page, "Escape");
await page.waitForTimeout(300);

// 2. Help (6th item).
await keys(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "Enter");
await page.waitForTimeout(300);
await shot(page, "03-help");
await keys(page, "KeyE");
await shot(page, "03b-help-together");
await keys(page, "Escape");
await page.waitForTimeout(300);

// 3. Couch co-op (3rd item): interactive join/un-join screen (#42).
await keys(page, "ArrowDown", "ArrowDown", "Enter");
await page.waitForTimeout(300);
await shot(page, "04-couch-join-empty");
await keys(page, "Enter"); // Keyboard P1 joins
await page.waitForTimeout(200);
await shot(page, "04b-couch-join-p1");
await keys(page, "Enter"); // Shared keyboard P1 + P2 ready
await page.waitForTimeout(200);
await shot(page, "04c-couch-join-ready");
await keys(page, "Escape", "Escape", "Escape"); // Un-join P2, un-join P1, back to main menu
await page.waitForTimeout(300);

// 4. Play solo (4th item): Select World -> Import bad/good .sav -> New Randomizer world -> World settings -> auto-skip into gameplay!
{
  const g = (await core()).newGame(coopRom());
  loadCheckpoint(g, await ready());
  const sav = g.saveData();
  g.destroy();
  writeFileSync(join(OUT, "test.sav"), sav);
  writeFileSync(join(OUT, "not-a-save.sav"), new Uint8Array(0x8000));

  await keys(page, "ArrowDown", "ArrowDown", "ArrowDown", "Enter"); // Play solo -> Select World
  await page.waitForTimeout(300);
  await shot(page, "05-select-world");

  // Import a bad .sav (second item when no saves exist yet: + New game, Import .sav file, Back).
  await keys(page, "ArrowDown");
  {
    const chooser = page.waitForEvent("filechooser");
    await keys(page, "Enter");
    await (await chooser).setFiles(join(OUT, "not-a-save.sav"));
    await page.waitForTimeout(400);
  }
  await shot(page, "05b-bad-save");
  await keys(page, "Enter"); // OK
  await page.waitForTimeout(300);

  // Create a new Randomizer world (+ New game -> Game mode: Randomizer -> Continue to World settings -> Start game).
  await keys(page, "Enter"); // + New game
  await page.waitForTimeout(300);
  await shot(page, "05c-new-world-standard");
  await keys(page, "ArrowDown", "ArrowRight"); // Game mode -> Randomizer
  await page.waitForTimeout(300);
  await shot(page, "05d-new-world-rando");
  await keys(page, "ArrowDown", "ArrowDown", "Enter"); // Randomizer settings
  await page.waitForTimeout(300);
  await shot(page, "05e-rando-settings");
  await keys(page, "Escape");
  await page.waitForTimeout(300);
  await keys(page, "ArrowDown", "Enter"); // Continue to World settings (opens directly on Co-op tab, Start game at row 0)
  await page.waitForTimeout(300);
  await shot(page, "06-world-settings");
  await keys(page, "KeyE"); // Challenge tab
  await shot(page, "06b-world-settings-challenge");
  await keys(page, "Enter"); // Start game (row 0 on both tabs) -> auto-skips straight into gameplay!
  await page.waitForTimeout(3000);
  await shot(page, "07-solo-gameplay");
  console.log("solo & rando: new randomizer world -> World settings -> auto-skipped straight into gameplay");
}

// 5. F9 bug report in gameplay, then co-op menu (with World settings item!).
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
}
await keys(page, "Escape");
await page.waitForTimeout(300);
await shot(page, "08-solo-menu");

if (process.argv.includes("--online")) {
  // Quit solo back to main menu (Resume, World settings, Bug report, Quit to menu = 3 downs).
  await keys(page, "ArrowDown", "ArrowDown", "ArrowDown", "Enter");
  await page.waitForTimeout(500);
  // Host online (1st item): pick the Randomizer world we just made (row 1) -> World settings -> Continue to Lobby!
  // This proves a joiner with only the original ROM quietly generates the matching randomized ROM with zero prompts.
  await keys(page, "Enter"); // Host online -> Select World
  await page.waitForTimeout(300);
  await shot(page, "09-host-select-world");
  await keys(page, "ArrowDown", "Enter"); // Select the Randomizer world
  await page.waitForTimeout(300);
  await keys(page, "Enter"); // Continue to Lobby
  await page.waitForTimeout(1500);
  await shot(page, "10-host-lobby");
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
  await keys(page, "Enter"); // Start -> both auto-skip straight into gameplay!
  await page.waitForTimeout(4000);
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
