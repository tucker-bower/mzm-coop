// Bug reports (D59, D61): F9 while playing, or "Send a bug report" in the co-op menu. One
// gzipped JSON file with what we need to see, and replay, what went wrong: the version,
// settings, each game's place and link state, the last notes and warnings, a screenshot of
// each game, its save, and its savestates (now, and about 5 and 10 seconds before). It's
// emailed to the project's inbox (as sotn-coop's are, D144 there) through a small relay
// (tools/report-relay/), and saved to the player's downloads too. Without a relay, or when
// sending fails, the player's mail app opens addressed to the inbox, to attach the file.
// The subject says MZM and never "bug report": that inbox is shared with SOTN Co-op, whose
// nightly agent takes the emails whose subjects have those words. tools/open_report.ts
// unpacks a report for the harness.
import type { CoopHost } from "../link/host.ts";
import type { Stored } from "../settings.ts";
import * as G from "../generated/game.ts";

export const ISSUES_URL = "https://github.com/tucker-bower/mzm-coop/issues";
/** The project's inbox, shared with SOTN Co-op. */
export const REPORT_EMAIL = "sotncoop@gmail.com";
/** The relay that emails reports (tools/report-relay/): set at build time, empty without one. */
declare const __REPORT_RELAY__: string;
export const REPORT_RELAY = typeof __REPORT_RELAY__ === "string" ? __REPORT_RELAY__ : "";
/** Resend's sandbox sender, which reaches only the inbox. */
const SEND_FROM = "MZM Co-op <onboarding@resend.dev>";
/** A bigger report is saved, and the player can email it by hand. */
export const MAX_SEND = 9 * 2 ** 20;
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
  /** Savestates from before F9, oldest first, with how many frames before. */
  earlier?: { framesAgo: number; state: Uint8Array }[];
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
    states: {
      now: toBase64(g.saveState()),
      earlier: (seat.earlier ?? []).map((e) => ({ framesAgo: e.framesAgo, state: toBase64(e.state) })),
    },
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

/** The report's name: when it was made. Its file is this and ".json.gz". */
export const reportName = (d = new Date()) => `mzm-coop-report-${d.toISOString().slice(0, 19).replace(/[:T]/g, "-")}`;

export async function gzip(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The email's subject: MZM first, and never the words "bug report" (SOTN Co-op's). */
export const reportSubject = (name: string, version: string) => `[MZM] MZM Co-op player report ${name} (${version})`;

/** The email, as Resend takes it: the note as its text, the report attached. */
export function reportEmail(name: string, version: string, note: string, gz: Uint8Array) {
  return {
    from: SEND_FROM,
    to: [REPORT_EMAIL],
    subject: reportSubject(name, version),
    text: `Project: mzm-coop (Metroid Zero Mission co-op), not SOTN Co-op.\n\n${note || "(no note)"}`,
    attachments: [{ filename: `${name}.json.gz`, content: toBase64(gz) }],
    headers: { "X-Mzm-Coop-Report": name },
    tags: [{ name: "project", value: "mzm-coop" }],
  };
}

/** Emails a report through the relay (the Worker builds the Resend envelope server-side, #23).
 *  Returns null, or what went wrong, for the player. */
export async function sendReport(name: string, version: string, note: string, gz: Uint8Array,
  relay = REPORT_RELAY, post: typeof fetch = fetch): Promise<string | null> {
  if (!relay) return "no relay";
  if (gz.length > MAX_SEND) return "it's too big to send";
  try {
    const r = await post(relay, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain",
        "X-Report-Name": name,
        "X-Report-Version": version,
        "X-Report-Note": encodeURIComponent(note.slice(0, 300)),
      },
      body: toBase64(gz),
    });
    if (!r.ok) {
      logLine(`report: the mail service said ${r.status}: ${(await r.text()).slice(0, 200)}`);
      return `the mail service said ${r.status}`;
    }
    return null;
  } catch (e) {
    logLine(`report: sending: ${String(e)}`);
    return "no connection";
  }
}

/** To email it by hand: the player's mail app, addressed, the file to attach. */
export const mailtoUrl = (name: string, version: string, note: string) =>
  `mailto:${REPORT_EMAIL}?subject=${encodeURIComponent(reportSubject(name, version))}&body=${encodeURIComponent(
    `${note ? `${note}\n\n` : ""}(Please attach ${name}.json.gz from your downloads.)`)}`;
