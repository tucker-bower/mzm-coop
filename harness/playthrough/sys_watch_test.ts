// Proves watch.ts's partner-place check both ways: a partner drawn where they are passes, standing,
// running and jumping; one drawn elsewhere fails, though your own Samus stands where they should be.
//   node harness/playthrough/sys_watch_test.ts
import { linkedPair, warp, G, Key } from "../lib.ts";
import { Watch, partnerOff } from "./watch.ts";
import { EXT_OAM, EXT_BASE } from "../ext.ts";

const p = await linkedPair();
for (const g of [p.a.game, p.b.game]) { warp(g, 0, 4, 0xff, () => p.step()); p.run(30); }
const place = (w: Watch) => w.report().filter((r) => r.includes("partner-place"));
const good = new Watch(p.a, p.b);
for (let i = 0; i < 900; i++) {
  const k = [Key.Left, Key.Left | Key.A, 0, Key.Right, Key.Right | Key.A, 0][Math.floor(i / 50) % 6];
  p.step(0, k);
  good.step();
}
console.log(`in place: ${place(good).length} failures, most off ${good.stats.maxPartnerOff} px, drawn ${good.stats.partnerDrawn} frames`);
// Both Samuses on one spot; then A's game draws B 80 px away (the bank's objects moved, after the frame).
p.a.game.write16(G.gSamusData + G.SD_X, p.b.game.read16(G.gSamusData + G.SD_X));
p.a.game.write16(G.gSamusData + G.SD_Y, p.b.game.read16(G.gSamusData + G.SD_Y));
p.run(20);
const bad = new Watch(p.a, p.b);
for (let i = 0; i < 60; i++) {
  p.step();
  const n = p.a.mailbox.partnerOamCount;
  for (let o = 0; o < n; o++) {
    const at = EXT_BASE + EXT_OAM + o * 8 + 2, a1 = p.a.game.read16(at);
    p.a.game.write16(at, (a1 & 0xfe00) | (((a1 & 0x1ff) + 80) & 0x1ff));
  }
  bad.step();
}
console.log(`misplaced: ${place(bad).join("; ") || "NOT CAUGHT"} (Samuses ${Math.abs(p.a.game.read16(G.gSamusData + G.SD_X) - p.b.game.read16(G.gSamusData + G.SD_X)) / 4} px apart)`);
const ok = place(good).length === 0 && good.stats.partnerDrawn > 300 && place(bad).some((r) => r.includes("[both]")) && place(bad).length === 1;
console.log(ok ? "ok" : "FAIL");
process.exit(ok ? 0 : 1);
