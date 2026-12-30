// Leg 4's start. Set-up (memory): what leg 3 leaves, both in Crateria in Zebes's escape with Mother
// Brain beaten, beside the gunship. Then buttons: both board, Zebes blows up, the crash, and both
// wake in the Zero Suit in Chozodia's first room.
import { G, Key, playing, sprites, warp, type Game } from "../lib.ts";
import { gear, setEvent, hasEvent, samus, roomKey } from "./leg.ts";
import { eventId, psprite } from "./leg4_ids.ts";
import type { Run4 } from "./leg4_core.ts";

/** A full vanilla route's gear at Mother Brain: the upgrades held (Plasma, Space Jump and Gravity
 *  as unknown items, off until the full suit), and tanks as a decent player has them. */
export const KIT = { energy: 899, missiles: 120, supers: 15, pbs: 6, beams: 0x9f, misc: 0xff };
const STORY = ["ENTER_NORFAIR_DEMO_PLAYED", "EXIT_KRAID_DEMO_PLAYED", "ENTER_RIDLEY_DEMO_PLAYED", "ENTER_TOURIAN_DEMO_PLAYED",
  "STATUE_LONG_BEAM_GRABBED", "STATUE_BOMBS_GRABBED", "STATUE_ICE_BEAM_GRABBED", "STATUE_SPEEDBOOSTER_GRABBED", "STATUE_HIGH_JUMP_GRABBED",
  "STATUE_VARIA_SUIT_GRABBED", "STATUE_WAVE_BEAM_GRABBED", "STATUE_SCREW_ATTACK_GRABBED", "POWER_GRIP_OBTAINED", "HIGH_JUMP_OBTAINED",
  "VARIA_SUIT_OBTAINED", "CHARGE_BEAM_OBTAINED", "SCREW_ATTACK_OBTAINED", "SPACE_JUMP_OBTAINED", "GRAVITY_SUIT_OBTAINED", "PLASMA_BEAM_OBTAINED",
  "DEOREM_ENCOUNTERED_AT_FIRST_LOCATION_OR_KILLED", "ACID_WORM_KILLED", "KRAID_GADORA_KILLED", "KRAID_KILLED", "KRAID_ELEVATOR_STATUE_DESTROYED",
  "CATERPILLAR_KILLED", "IMAGO_COCOON_KILLED", "IMAGO_KILLED", "RIDLEY_GADORA_KILLED", "RIDLEY_KILLED", "RIDLEY_ELEVATOR_STATUE_DESTROYED",
  "VIEWED_STATUE_ROOM", "KRAID_STATUE_OPENED", "RIDLEY_STATUE_OPENED", "ZEBETITE_ONE_DESTROYED", "ZEBETITE_TWO_DESTROYED",
  "ZEBETITE_THREE_DESTROYED", "ZEBETITE_FOUR_DESTROYED", "MOTHER_BRAIN_KILLED"];

/** The escape starts as Mother Brain's message starts it: its timer's particle (tests/escape.ts). */
export function startEscape(g: Game): void {
  for (let i = 0; i < G.PARTICLE_SLOTS; i++) {
    const at = G.gParticleEffects + i * G.PARTICLE_SIZE;
    if (g.read8(at + G.PARTICLE_STATUS) & 1) continue;
    g.write8(at + G.PARTICLE_EFFECT, G.PE_ESCAPE);
    g.write8(at + G.PARTICLE_STAGE, 0);
    g.write8(at + G.PARTICLE_STATUS, 1);
    return;
  }
}

/** Set-up only: both beside the gunship, escaping. */
export function setup(r: Run4): void {
  const L = r.leg;
  for (const g of r.games()) {
    gear(g, KIT);
    for (const e of STORY) setEvent(g, eventId(e));
    startEscape(g);
  }
  L.run(5);
  for (const g of r.games()) warp(g, 5, 0xff, 1, () => L.step());
  L.run(30);
  L.note(`set-up done: A ${roomKey(L.A)} B ${roomKey(L.B)}, gear ${JSON.stringify(KIT)}, ${STORY.length} story events, Zebes's escape running`);
}

const ship = (g: Game) => sprites(g).find((s) => !s.secondary && s.id === psprite("GUNSHIP"));
/** Buttons: onto the gunship, A first, B a little later (A's ship waits), and on to Chozodia. */
export function crash(r: Run4): boolean {
  const L = r.leg;
  const t0 = L.frame;
  const board = (g: Game, from: number): number => {
    if (hasEvent(g, G.EVENT_ESCAPED_ZEBES) || !playing(g) || L.frame - t0 < from) return 0;
    const s = ship(g);
    if (!s) return 0;
    const d = s.x * 16 - samus(g).x;
    return Math.abs(d) < 6 ? 0 : (d > 0 ? Key.Right : Key.Left) | (L.frame % 50 < 28 ? Key.A : 0);
  };
  const button = (g: Game) => (!playing(g) && g.read16(G.gMainGameMode) !== G.GM_INGAME && L.frame % 60 < 3 ? Key.A : 0);
  const aboard = [-1, -1];
  let clip = false;
  const landed = (g: Game) => playing(g) && roomKey(g) === "6:0";
  const ok = L.until(() => {
    r.games().forEach((g, i) => { if (aboard[i] < 0 && hasEvent(g, G.EVENT_ESCAPED_ZEBES)) { aboard[i] = L.frame; L.note(`${"AB"[i]} aboard the gunship`); } });
    if (!clip && aboard[1] >= 0) { clip = true; L.clip("gunship", "a", 400); L.clip("gunship", "b", 400); }
    return landed(L.A) && landed(L.B);
  }, 60 * 180, () => [board(L.A, 0) | button(L.A), board(L.B, 240) | button(L.B)]);
  if (!ok) { L.note(`never landed: A mode ${L.A.read16(G.gMainGameMode)} ${roomKey(L.A)} B mode ${L.B.read16(G.gMainGameMode)} ${roomKey(L.B)}`); return false; }
  L.clip("wake", "a", 200); L.clip("wake", "b", 200);
  // She faces the screen a while, then takes the pad.
  L.until(() => false, 200);
  for (const [i, g] of r.games().entries()) L.note(`${"AB"[i]} woke in ${roomKey(g)}: suit ${g.read8(G.gEquipment + G.EQ_SUIT_TYPE)}, energy ${g.read16(G.gEquipment + G.EQ_CUR_ENERGY)}/${g.read16(G.gEquipment + G.EQ_MAX_ENERGY)}, aboard at ${aboard[i]}`);
  r.save("land");
  return r.games().every((g) => g.read8(G.gEquipment + G.EQ_SUIT_TYPE) === G.SUIT_SUITLESS);
}
