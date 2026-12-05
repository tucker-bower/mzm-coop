// npm test: runs every harness/tests/*.ts. Each file exports `tests`, a list of
// { name, run }. A test throws to fail. Tests that need the ROM or a fixture the
// machine doesn't have are skipped, not failed, and say so.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./lib.ts";
import { Skip, type Test } from "./test.ts";

const only = process.argv[2];
const dir = join(ROOT, "harness", "tests");
let pass = 0, fail = 0, skip = 0;
for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts")).sort()) {
  const { tests } = (await import(join(dir, file))) as { tests: Test[] };
  for (const t of tests) {
    const name = `${file.replace(/\.ts$/, "")}: ${t.name}`;
    if (only && !name.includes(only)) continue;
    const t0 = performance.now();
    try {
      await t.run();
      pass++;
      console.log(`  ok    ${name} (${(performance.now() - t0).toFixed(0)} ms)`);
    } catch (e) {
      if (e instanceof Skip) {
        skip++;
        console.log(`  skip  ${name}: ${e.message}`);
      } else {
        fail++;
        console.log(`  FAIL  ${name}\n        ${e instanceof Error ? (e.stack ?? e.message).split("\n").slice(0, 4).join("\n        ") : e}`);
      }
    }
  }
}
console.log(`\n${pass} passed, ${fail} failed, ${skip} skipped`);
process.exit(fail ? 1 : 0);
