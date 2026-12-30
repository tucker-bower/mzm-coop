// Segment 1: Kraid's room, just beaten -> Speed Booster -> up out of Kraid -> Brinstar -> Norfair.
import { Run, KIT0, AFTER_KRAID, D, I } from "./leg2_run.ts";
export const seg1 = (r: Run) => r.route([D(90), I(6, 6), D(82), D(95, { speed: true }), D(69), D(65), D(33), D(0), D(8), D(3), D(6), D(12), D(17), D(21), D(28), D(57)]);
if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await Run.start("leg2_s1", KIT0, AFTER_KRAID, [1, 37, 89]);
  const ok = seg1(r);
  r.leg.finish({ reached: ok });
}
