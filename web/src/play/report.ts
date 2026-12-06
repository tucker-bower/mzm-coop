// Bug reports (D59): F9 while playing, or "Save a bug report" in the co-op menu, saves one
// file to attach to a GitHub issue. It holds what we need to see what went wrong, and
// nothing of the game's: the version, settings, each game's place and link state, the last
// notes and warnings, a screenshot of each game, and each game's save (.sav, the player's
// own). No savestates: they carry the game's graphics.
import type { CoopHost } from "../link/host.ts";
import type { Stored } from "../settings.ts";
import * as G from "../generated/game.ts";

export const ISSUES_URL = "https://github.com/tucker-bower/mzm-coop/issues";
const LOG_MAX = 300;
const log: string[] = [];

/** A line for the next report: notes shown to players, warnings, a link closing. */
export function logLine(line: string): void {
  log.push(`${new Date().toISOString().slice(11, 23)} ${line}`);
  if (log.length > LOG_MAX) log.splice(0, log.length - LOG_MAX);
}

/** The page's own warnings and errors go into reports too. */
export function captureConsole(c: Console = console): void {
  for (const level of ["warn", "error"] as const) {
    const was = c[level].bind(c);
    c[level] = (...args: unknown[]) => {
      logLine(`${level}: ${args.map((a) => (a instanceof Error ? a.stack ?? a.message : String(a))).join(" ")}`);
      was(...args);
    };
  }
  if (typeof window !== "undefined") {
    window.addEventListener("error", (e) => logLine(`uncaught: ${e.message} at ${e.filename}:${e.lineno}`));
    window.addEventListener("unhandledrejection", (e) => logLine(`unhandled rejection: ${String(e.reason)}`));
  }
}

export function toBase64(data: Uint8Array): string {
  let s = "";
  for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return btoa(s);
}

const hex = (data: Uint8Array) => Array.from(data, (b) => b.toString(16).padStart(2, "0")).join("");

export interface ReportSeat {
  label: string;
  host: CoopHost;
}

/** One game's state, as far as a report needs it. */
function seatReport(seat: ReportSeat, png: (rgba: Uint8Array) => string) {
  const h = seat.host, g = h.game, mb = h.mailbox;
  const ready = mb.ready;
  return {
    label: seat.label,
    senior: h.senior,
    partner: h.partner?.name ?? null,
    linked: h.link !== null,
    game: {
      mainMode: g.read16(G.gMainGameMode),
      subMode: g.read8(G.gSubGameMode1),
      area: g.read8(G.gCurrentArea),
      room: g.read8(G.gCurrentRoom),
      samus: { x: g.read16(G.gSamusData + G.SD_X), y: g.read16(G.gSamusData + G.SD_Y), pose: g.read8(G.gSamusData + G.SD_POSE) },
      equipment: hex(g.readBytes(G.gEquipment, G.EQUIPMENT_SIZE)),
    },
    module: ready ? { frame: mb.frame, options: mb.options, role: h.enemies.role, sharedMask: mb.sharedMask, boss: mb.boss } : null,
    partnerPresence: h.partnerPresence,
    stats: {
      enemies: h.enemies.stats, together: h.together.stats, revive: h.revive.stats, world: h.world.stats,
      held: h.together.held,
    },
    screenshot: png(g.video()),
    save: toBase64(g.saveData()),
  };
}

export function buildReport(seats: ReportSeat[], settings: Stored, version: string, mode: string,
  png: (rgba: Uint8Array) => string, what = ""): string {
  return JSON.stringify({
    kind: "mzm-coop bug report",
    version,
    time: new Date().toISOString(),
    mode,
    what,
    browser: typeof navigator !== "undefined" ? navigator.userAgent : "node",
    settings: { player: settings.player, adventure: settings.adventure, preset: settings.presetName },
    seats: seats.map((s) => seatReport(s, png)),
    log: [...log],
  }, null, 1);
}

/** A game's picture as a PNG data URL, in the browser (empty elsewhere). */
export function pngOf(rgba: Uint8Array): string {
  if (typeof document === "undefined") return "";
  const c = document.createElement("canvas");
  c.width = 240;
  c.height = 160;
  const ctx = c.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(240, 160);
  for (let i = 0; i < 240 * 160; i++) {
    img.data[i * 4] = rgba[i * 4];
    img.data[i * 4 + 1] = rgba[i * 4 + 1];
    img.data[i * 4 + 2] = rgba[i * 4 + 2];
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL("image/png");
}

/** The report's file name: when it was made. */
export const reportName = (d = new Date()) => `mzm-coop-report-${d.toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`;
