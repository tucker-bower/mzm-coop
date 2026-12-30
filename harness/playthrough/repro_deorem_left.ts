// Repro: when Deorem LEAVES 0:12 (its 15 s run out), only the authority's file learns it (event 25).
// The guest's game never sets it, whether the guest was fighting (`nodie`) or down (default), so
// it spawns Deorem there again. With the guest down and getting up in the room, the survivor
// walking under that stale copy starts it: its walls go solid in both games, the sync then drops
// the copy, and both are shut between invisible walls (columns 13 and 26) for good.
// Buttons only (boss_deorem.ts's fight). The authority's game is the control: it sets the event.
//   node harness/playthrough/repro_deorem_left.ts [nodie]
import { runBoss, sprites, pos, terrain, event, playing, room } from "./boss_ai.ts";
import { deorem } from "./boss_deorem.ts";
const s = deorem(false, 3, process.argv[2] !== "nodie", process.argv[2] !== "nodie");
const f0 = s.fight;
let hooked = false, left = false, last = "", stuck = 0;
s.fight = (c) => {
  if (!hooked) {
    hooked = true;
    const p = c.p, st = p.step;
    p.step = (a = 0, b = 0) => {
      st(a, b);
      left ||= event(p.a.game, 25);
      if (!left) return;
      const d = (h: typeof p.a) => {
        const g = h.game;
        if (!playing(g) || room(g) !== "0:12") return "not in the room";
        const t = terrain(g), D = sprites(g).find((x) => !x.secondary && x.id === 66);
        const w = (x: number) => ([7, 8, 9, 10].every((y) => t.type(x, y) !== 0) ? "SOLID" : "open");
        if (w(13) === "SOLID" && !D) stuck++;
        return `walls ${w(13)}/${w(26)}, Deorem ${D ? "pose " + D.pose : "gone"}, event 25 ${event(g, 25)}`;
      };
      const l = `A: ${d(p.a)} | B: ${d(p.b)}`;
      if (l !== last) console.log(`REPRO f${c.frame} ${l} | x A ${pos(p.a.game).x.toFixed(0)} B ${pos(p.b.game).x.toFixed(0)}`);
      last = l;
    };
  }
  return f0(c);
};
const r = await runBoss(s);
console.log(`REPRO left the room: ${r.left}; game-frames with solid walls and no Deorem: ${stuck}`);
process.exit(0);
