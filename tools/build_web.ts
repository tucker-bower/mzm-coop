// Builds the page into dist/ (or --out <dir>): the bundle, index.html, the core and the co-op patch.
// `--serve` serves dist/ at http://localhost:8080 and rebuilds on change.
import * as esbuild from "esbuild";
import { cpSync, mkdirSync, existsSync, readFileSync, rmSync } from "node:fs";
import { join, dirname, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const outIdx = process.argv.indexOf("--out");
const DIST = outIdx > 0 && process.argv[outIdx + 1] ? resolve(process.argv[outIdx + 1]) : join(ROOT, "dist");
const serve = process.argv.includes("--serve");
const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version?: string };
const VERSION = process.env.MZM_VERSION || pkg.version || "0.1.0-dev";

for (const need of ["web/public/core/mzcore.wasm", "web/public/coop.patch.json"]) {
  if (!existsSync(join(ROOT, need))) {
    console.error(`missing ${need}: run core/build.sh and module/build.sh first`);
    process.exit(1);
  }
}

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });
const copyStatic = () => {
  cpSync(join(ROOT, "web/index.html"), join(DIST, "index.html"));
  cpSync(join(ROOT, "web/public"), DIST, {
    recursive: true,
    filter: (src) => basename(src) !== "README.md",
  });
  if (existsSync(join(ROOT, "licenses"))) {
    cpSync(join(ROOT, "licenses"), join(DIST, "licenses"), {
      recursive: true,
      filter: (src) => basename(src) !== "README.md",
    });
  }
};
copyStatic();

const options: esbuild.BuildOptions = {
  entryPoints: [join(ROOT, "web/src/main.ts")],
  bundle: true,
  format: "esm",
  target: "es2022",
  outfile: join(DIST, "main.js"),
  sourcemap: true,
  // The core is loaded at run time from dist/core/, not bundled.
  external: ["./core/mzcore.js"],
  logLevel: "info",
  // Build-time config: version (package.json or MZM_VERSION) and bug-report relay URL.
  define: {
    __APP_VERSION__: JSON.stringify(VERSION),
    __REPORT_RELAY__: JSON.stringify(process.env.MZM_REPORT_RELAY ?? ""),
    __SIGNAL_RELAY__: JSON.stringify(process.env.MZM_SIGNAL_RELAY ?? ""),
  },
};

if (serve) {
  const ctx = await esbuild.context({ ...options, plugins: [{ name: "static", setup(b) { b.onEnd(copyStatic); } }] });
  await ctx.watch();
  const { port } = await ctx.serve({ servedir: DIST, port: 8080 });
  console.log(`serving http://localhost:${port} (${VERSION})`);
} else {
  await esbuild.build(options);
}
