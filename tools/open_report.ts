// Unpacks a bug report (web/src/play/report.ts) for a look and for the harness:
//   node tools/open_report.ts <report.json.gz> [out dir]
// writes into out/reports/<name>/: about.json (everything but the big parts), log.txt, and for
// each game <label>.png, <label>.sav, <label>-now.state and <label>-<seconds>s.state (the
// savestates from before F9). A state loads in the harness: gameAt(readFileSync(path)), with
// the co-op ROM the report's version built. A report holds the game's state: never commit one.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { basename, join } from "node:path";

export interface Unpacked { dir: string; states: string[] }

export function openReport(path: string, outRoot = "out/reports"): Unpacked {
  const raw = readFileSync(path);
  const json = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw).toString("utf8") : raw.toString("utf8");
  const r = JSON.parse(json);
  if (r.kind !== "mzm-coop bug report") throw new Error(`${path}: not an mzm-coop bug report`);
  const dir = join(outRoot, basename(path).replace(/\.json(\.gz)?$/, ""));
  mkdirSync(dir, { recursive: true });
  const states: string[] = [];
  const about = { ...r, seats: [] as unknown[], log: undefined };
  r.seats.forEach((seat: any, i: number) => {
    const label = String(seat.label || `seat${i}`).replace(/\W+/g, "-");
    if (String(seat.screenshot).startsWith("data:image/png;base64,"))
      writeFileSync(join(dir, `${label}.png`), Buffer.from(seat.screenshot.slice(22), "base64"));
    writeFileSync(join(dir, `${label}.sav`), Buffer.from(seat.save, "base64"));
    const write = (name: string, b64: string) => {
      const p = join(dir, `${label}-${name}.state`);
      writeFileSync(p, Buffer.from(b64, "base64"));
      states.push(p);
    };
    if (seat.states?.now) write("now", seat.states.now);
    for (const e of seat.states?.earlier ?? []) write(`${Math.round(e.framesAgo / 60)}s`, e.state);
    about.seats.push({ ...seat, screenshot: undefined, save: undefined, states: undefined });
  });
  writeFileSync(join(dir, "about.json"), JSON.stringify(about, null, 1));
  writeFileSync(join(dir, "log.txt"), (r.log ?? []).join("\n") + "\n");
  return { dir, states };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [path, out] = process.argv.slice(2);
  if (!path) {
    console.error("usage: node tools/open_report.ts <report.json.gz> [out dir]");
    process.exit(1);
  }
  const { dir, states } = openReport(path, out);
  console.log(`${dir}: ${states.length} savestate(s)`);
}
