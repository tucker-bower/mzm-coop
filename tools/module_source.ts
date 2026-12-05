// A hash of everything the co-op module is built from: module/ (but its README) and the
// tools that turn it into the patch. The patch records it, and test `the committed patch
// is built from these sources` recomputes it, so a stale web/public/coop.patch.json fails
// before it ships (D31).
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function moduleSourceHash(root: string): string {
  const files = readdirSync(join(root, "module")).filter((f) => f !== "README.md").sort().map((f) => `module/${f}`);
  files.push("tools/make_patch.ts", "web/src/generated/game.ts");
  const h = createHash("sha256");
  for (const f of files) h.update(f).update("\0").update(readFileSync(join(root, f))).update("\0");
  return h.digest("hex").slice(0, 16);
}
