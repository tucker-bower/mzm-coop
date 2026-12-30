// Control for boss_deorem.ts: Deorem fought by ONE game alone (no partner), same bot.
//   node harness/playthrough/boss_deorem_solo.ts [first|second] [seed...]
import { gameAt, warp, G } from "../lib.ts";
import { KITS, gear, sprites, pos, K, event, EV, room, missiles, Lag } from "./boss_ai.ts";
import { deoremBot } from "./boss_deorem.ts";
const second = process.argv[2] === "second";
for (const seed of (process.argv.length > 3 ? process.argv.slice(3) : ["1", "2", "3"]).map(Number)) {
  const g = await gameAt();
  gear(g, second ? KITS.deorem2 : KITS.deorem1);
  warp(g, 0, second ? 19 : 12);
  const eye = () => sprites(g).find((s) => s.secondary && s.id === G.SSPRITE_DEOREM_EYE);
  const bot = deoremBot(g, seed * 7, 320, 0);
  const lag = new Lag([g]);
  let last = -1, out = "timeout", f = 0;
  const rows: string[] = [];
  for (; f < 60 * 90; f++) {
    const e = eye();
    g.runFrame(!e && !event(g, EV.DEOREM_FIRST) && !event(g, EV.DEOREM_SECOND) && pos(g).x < 316 ? K.Right : bot());
    lag.tick();
    if (e && e.health !== last) { rows.push(`f${f}:${e.health}(t${g.read16(G.gSpriteData + e.slot * G.SPRITE_SIZE + G.SP_Y_SPAWN)})`); last = e.health; }
    const b = sprites(g).find((s) => !s.secondary && s.id === (second ? 67 : 66));
    if (b?.pose === 0x44) { out = "it LEFT (timer)"; break; }
    if (event(g, EV.DEOREM_FIRST) && event(g, EV.DEOREM_SECOND)) { out = "KILLED"; break; }
  }
  console.log(`solo seed ${seed}: ${out} at f${f}; ${rows.join(" ")}; missiles left ${missiles(g)}; ${room(g)}; ${lag.report()}`);
  if (process.env.SHOTS) console.log(bot.s.log.join("\n"));
  g.destroy();
}
process.exit(0);
