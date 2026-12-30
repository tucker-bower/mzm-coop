// Development: a stretch of leg 4 from a kept state. FROM=<tag> DOORS=<ids> node leg4_dev.ts
import { Run4 } from "./leg4_core.ts";
import { setup, crash } from "./leg4_start.ts";
const seed = Number(process.env.SEED ?? 1);
const r = await Run4.start(`leg4_dev_${process.env.FROM ?? "start"}`, seed);
let ok = true;
if (process.env.FROM) ok = r.load(process.env.FROM);
else { setup(r); ok = crash(r); }
if (ok && process.env.DOORS) ok = r.travel(process.env.DOORS.split(",").map(Number));
if (ok && process.env.SAVEBY) { ok = r.savePlatform(Number(process.env.SAVEBY)); r.save(process.env.TAG ?? 'saved'); }
r.leg.note(`deaths ${r.deaths}, alarms ${r.alarms}, searched ${r.na.searched + r.nb.searched}`);
r.leg.finish({ reached: ok });
