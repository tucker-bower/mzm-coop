// Builds the page into dist/: the bundle, index.html, the core and the co-op patch.
// `--serve` serves dist/ at http://localhost:8080 and rebuilds on change.
import * as esbuild from "esbuild";
import { cpSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const serve = process.argv.includes("--serve");

for (const need of ["web/public/core/mzcore.wasm", "web/public/coop.patch.json"]) {
  if (!existsSync(join(ROOT, need))) {
    console.error(`missing ${need}: run core/build.sh and module/build.sh first`);
    process.exit(1);
  }
}

mkdirSync(DIST, { recursive: true });
const copyStatic = () => {
  cpSync(join(ROOT, "web/index.html"), join(DIST, "index.html"));
  cpSync(join(ROOT, "web/public"), DIST, { recursive: true });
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
  // The relay that emails bug reports (tools/report-relay/), from the repo's MZM_REPORT_RELAY
  // variable in CI: empty, and reports are emailed by hand.
  define: { __REPORT_RELAY__: JSON.stringify(process.env.MZM_REPORT_RELAY ?? "") },
};

if (serve) {
  const ctx = await esbuild.context({ ...options, plugins: [{ name: "static", setup(b) { b.onEnd(copyStatic); } }] });
  await ctx.watch();
  const { port } = await ctx.serve({ servedir: DIST, port: 8080 });
  console.log(`serving http://localhost:${port}`);
} else {
  await esbuild.build(options);
}
