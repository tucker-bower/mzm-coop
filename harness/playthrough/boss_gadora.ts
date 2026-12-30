// Boss sweep: the eye doors (Gadora, gadora.c) before Kraid (1:29) and Ridley (3:11). Mini-bosses:
// not in the module's boss list, so no pull; both walk in. The eye opens when Samus is near; it
// takes missiles and charged shots while open (60 HP). One of you goes down and gets up at once.
import { runBoss, KITS, EV, G, K, pos, playing, spose, sprites, Bot, vulnerable, missiles, table, type BossSpec, type Ctx } from "./boss_ai.ts";
import type { Game } from "../lib.ts";

const GADORA_EYE = 0x36;
const eye = (g: Game) => sprites(g).find((s) => s.secondary && s.id === GADORA_EYE);
const ev = (g: Game, e: number) => ((g.read32(G.gEventsTriggered + (e >> 5) * 4) >>> (e & 31)) & 1) === 1;

function gadora(name: string, area: number, ante: number, room: number, id: number, event: number, kit: typeof KITS.kraid, events: number[], exitDoor?: number, wallX = 0): BossSpec {
  // Ridley's: from the door side, over a four-block pillar (x 25) and through the crumble block
  // behind it, down to the eye's side. One way, as in the game.
  const over = (g: Game, t: number) => {
    const me = pos(g);
    if (!wallX || me.x < wallX || !playing(g) || spose(g) === G.SPOSE_DYING) return null;
    if (me.y < 250) return K.Left; // over it: onto the crumble block
    return K.Left | (t % 60 < 40 ? K.A : 0);
  };
  let ba: Bot | null = null, bb: Bot | null = null;
  const target = (g: Game) => { const e = eye(g); return e ? { x: e.x * 16, y: e.y * 16 } : null; };
  const weapon = (g: Game) => { const e = eye(g); return e && vulnerable(g, e.slot) && missiles(g) > 0 ? "missile" as const : "charge" as const; };
  return {
    name, area, ante, room, kit, events, mini: true, dier: "a", dierEnergy: 12, watchEvents: [event], exitDoor,
    fight: (c: Ctx) => {
      ba ??= new Bot(c.p.a.game, 3, { target, weapon, keepAway: 40, straight: true, jumpP: 0 });
      bb ??= new Bot(c.p.b.game, 9, { target, weapon, keepAway: 64, straight: true, jumpP: 0 });
      return [over(c.p.a.game, c.frame) ?? ba.keys(), over(c.p.b.game, c.frame + 20) ?? bb.keys()];
    },
    beaten: (g) => ev(g, event),
    present: (g) => sprites(g).some((s) => !s.secondary && s.id === id),
  };
}

export const gadoraKraid = () => gadora("Gadora (Kraid)", 1, 28, 29, G.PSPRITE_GADORA_KRAID, EV.KRAID_GADORA, KITS.kraid, [EV.CHARGE, EV.HIJUMP_OBT, EV.KRAID]);
export const gadoraRidley = () => gadora("Gadora (Ridley)", 3, 20, 11, G.PSPRITE_GADORA_RIDLEY, EV.RIDLEY_GADORA, KITS.ridley, [EV.CHARGE, EV.HIJUMP_OBT, EV.RIDLEY, EV.IMAGO, EV.COCOON], 28, 380);

if (import.meta.url === `file://${process.argv[1]}`) {
  const which = process.argv[2] ?? "both";
  const rs = [];
  if (which !== "ridley") rs.push(await runBoss(gadoraKraid()));
  if (which !== "kraid") rs.push(await runBoss(gadoraRidley()));
  console.log(table(rs));
  for (const r of rs) console.log(r.name, r.fails.join("; "), r.assists.join("; "));
  process.exit(0);
}
