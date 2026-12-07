// npm test: runs harness/tests/*.ts. Each file exports `tests`, a list of { name, run };
// its name is the test's category. A test throws to fail, or throws Skip when this
// machine lacks what it needs (the ROM).
//
//   npm test                      every test not yet passed on this build, files in parallel
//   npm test -- <text>            tests whose name contains <text>
//   npm test -- -c progress       one category (file); -c pure needs no ROM or emulator
//   npm test -- --all             ignore the cache: run everything
//   npm test -- --serial          one file at a time, in this process
//   npm test -- --history         what each test has caught (prune ones that never fail)
//
// A test that passed on this exact build (the hash of the page, harness, patch and core)
// isn't run again until something changes. Every result goes to .env/out/history.jsonl.
import { readdirSync, readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { join, relative, basename } from "node:path";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { cpus } from "node:os";
import { ROOT, OUT } from "./lib.ts";
import { Skip, type Test } from "./test.ts";

interface Result {
  test: string;
  result: "pass" | "fail" | "skip";
  ms: number;
  message?: string;
}

const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const opt = (f: string) => {
  const i = args.indexOf(f);
  return i >= 0 ? args[i + 1] : undefined;
};
const positional = args.filter((a, i) => !a.startsWith("-") && !["-c", "--child", "--skip", "-j"].includes(args[i - 1] ?? ""));
const filter = positional[0];
const TESTS = join(ROOT, "harness", "tests");
const HISTORY = join(OUT, "history.jsonl");
const CACHE = join(OUT, "test-cache.json");

function files(dir: string, ext: RegExp): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p, ext) : ext.test(f) ? [p] : [];
  });
}

/** The build under test: everything a test's outcome depends on. */
function buildHash(): string {
  const h = createHash("sha1");
  const inputs = [
    ...files(join(ROOT, "web", "src"), /\.(ts|json)$/),
    ...files(join(ROOT, "harness"), /\.ts$/),
    ...files(join(ROOT, "module"), /./),
    ...files(join(ROOT, "tools"), /\.ts$/),
    join(ROOT, "patches", "mgba.patch"),
    join(ROOT, "web", "public", "coop.patch.json"),
    join(ROOT, "web", "public", "core", "mzcore.js"),
    join(ROOT, "web", "public", "core", "mzcore.wasm"),
  ].sort();
  for (const f of inputs) if (existsSync(f)) h.update(relative(ROOT, f)).update(readFileSync(f));
  return h.digest("hex").slice(0, 12);
}

async function runFile(file: string, skip: Set<string>, report: (r: Result) => void): Promise<void> {
  const { tests } = (await import(file)) as { tests: Test[] };
  const cat = basename(file, ".ts");
  for (const t of tests) {
    const name = `${cat}: ${t.name}`;
    if (filter && !name.includes(filter)) continue;
    if (skip.has(name)) continue;
    const t0 = performance.now();
    try {
      await t.run();
      report({ test: name, result: "pass", ms: performance.now() - t0 });
    } catch (e) {
      const ms = performance.now() - t0;
      if (e instanceof Skip) report({ test: name, result: "skip", ms, message: e.message });
      else report({ test: name, result: "fail", ms, message: e instanceof Error ? (e.stack ?? e.message).split("\n").slice(0, 5).join("\n") : String(e) });
    }
  }
}

function history(): void {
  if (!existsSync(HISTORY)) return console.log("No history yet.");
  const stats = new Map<string, { runs: number; fails: number; last?: string; ms: number }>();
  for (const line of readFileSync(HISTORY, "utf8").split("\n")) {
    if (!line) continue;
    const r = JSON.parse(line) as Result & { ts: string };
    if (r.result === "skip") continue;
    const s = stats.get(r.test) ?? { runs: 0, fails: 0, ms: 0 };
    s.runs++;
    s.ms += r.ms;
    if (r.result === "fail") {
      s.fails++;
      s.last = r.ts;
    }
    stats.set(r.test, s);
  }
  const N = 30;
  console.log("runs  fails  avg ms  test");
  for (const [t, s] of [...stats].sort((a, b) => b[1].fails - a[1].fails)) {
    const flagged = s.runs >= N && s.fails === 0 ? "   <- never failed in " + s.runs + " runs: a pruning candidate" : "";
    console.log(`${String(s.runs).padStart(4)}  ${String(s.fails).padStart(5)}  ${String(Math.round(s.ms / s.runs)).padStart(6)}  ${t}${flagged}`);
  }
}

async function main(): Promise<void> {
  if (flag("--history")) return history();

  // A child runs one file and reports each result as a line of JSON.
  const child = opt("--child");
  if (child) {
    const skip = new Set<string>(JSON.parse(opt("--skip") ?? "[]"));
    await runFile(child, skip, (r) => process.stdout.write("@@" + JSON.stringify(r) + "\n"));
    process.exit(0);
  }

  mkdirSync(OUT, { recursive: true });
  const build = buildHash();
  const cache = existsSync(CACHE) ? (JSON.parse(readFileSync(CACHE, "utf8")) as { build: string; passed: string[] }) : null;
  const category = opt("-c");
  const prior = cache?.build === build ? cache.passed : [];
  const passed = new Set(flag("--all") ? (category ? prior.filter((t) => !t.startsWith(`${category}: `)) : []) : prior);
  const list = files(TESTS, /\.ts$/).filter((f) => !category || basename(f, ".ts") === category).sort();
  const results: Result[] = [];
  const report = (r: Result) => {
    results.push(r);
    appendFileSync(HISTORY, JSON.stringify({ ts: new Date().toISOString(), build, ...r }) + "\n");
    if (r.result === "pass") passed.add(r.test);
    else passed.delete(r.test);
    const ms = `(${r.ms.toFixed(0)} ms)`;
    if (r.result === "pass") console.log(`  ok    ${r.test} ${ms}`);
    else if (r.result === "skip") console.log(`  skip  ${r.test}: ${r.message}`);
    else console.log(`  FAIL  ${r.test} ${ms}\n        ${r.message?.split("\n").join("\n        ")}`);
  };
  const t0 = performance.now();
  if (flag("--serial")) {
    for (const f of list) await runFile(f, passed, report);
  } else {
    const jobs = Number(opt("-j") ?? Math.max(1, Math.min(list.length, cpus().length - 1)));
    const queue = [...list];
    const worker = async () => {
      for (let f = queue.shift(); f; f = queue.shift()) {
        const file = f;
        await new Promise<void>((resolve) => {
          const p = spawn(process.execPath, [join(ROOT, "harness", "run.ts"), "--child", file, "--skip", JSON.stringify([...passed]), ...(filter ? [filter] : [])], { stdio: ["ignore", "pipe", "inherit"] });
          let buf = "";
          let got = 0;
          p.stdout.on("data", (d: Buffer) => {
            buf += d.toString();
            let i;
            while ((i = buf.indexOf("\n")) >= 0) {
              const line = buf.slice(0, i);
              buf = buf.slice(i + 1);
              if (line.startsWith("@@")) {
                got++;
                report(JSON.parse(line.slice(2)) as Result);
              } else if (line) console.log(line);
            }
          });
          p.on("close", (code) => {
            if (code !== 0) report({ test: `${basename(file, ".ts")}: (the file crashed)`, result: "fail", ms: 0, message: `exit ${code} after ${got} results` });
            resolve();
          });
        });
      }
    };
    await Promise.all(Array.from({ length: jobs }, worker));
  }
  writeFileSync(CACHE, JSON.stringify({ build, passed: [...passed] }));
  const n = (k: Result["result"]) => results.filter((r) => r.result === k).length;
  const cached = cache?.build === build && !flag("--all") ? ` (tests already passed on build ${build} not re-run; --all to force)` : "";
  console.log(`\n${n("pass")} passed, ${n("fail")} failed, ${n("skip")} skipped in ${((performance.now() - t0) / 1000).toFixed(1)} s${cached}`);
  process.exit(n("fail") ? 1 : 0);
}

await main();
