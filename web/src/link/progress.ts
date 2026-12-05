// Shared progression (M2): what one of you finds, both of you get.
//
// Events, not state copies (SOTN Co-op's rule). Each game watches its own Samus between
// frames and reports what it gained:
//   - gain: capacity (energy, missiles, supers, power bombs) went up, or new upgrade bits
//     appeared. Sent once. The partner adds it, and counts it as already seen, so it never
//     echoes back. Watching the result rather than the pickup means it works on a
//     randomizer's ROM too, whatever it put where.
//   - loc: a new entry in the game's collected-items list (area, room, x, y). The partner
//     adds it to theirs, so that tank is gone from their world too ("Items taken once").
//     Without it, each of you can take each tank, and both get both.
// Writes wait until the game is in play, not paused or in a cutscene.
import type { Game } from "../core.ts";
import type { Values } from "../settings.ts";

const MAIN_GAME_MODE = 0x03000c70;
const SUB_GAME_MODE = 0x03000c72;
const GM_INGAME = 4;
const PLAYING = 2;
const EQUIPMENT = 0x03001530;
const ITEMS_COLLECTED = 0x02036c00; // [8 areas][64] of { room, type, x, y }; room 0xFF ends a list
const ITEMS_COUNT = 0x03000063; // u8 per area
const AREAS = 8;
const ITEMS_PER_AREA = 64;

// gEquipment field offsets (include/structs/samus.h).
const MAX_ENERGY = 0, MAX_MISSILES = 2, MAX_SUPERS = 4, MAX_PBS = 5;
const CUR_ENERGY = 6, CUR_MISSILES = 8, CUR_SUPERS = 10, CUR_PBS = 11;
const BEAMS = 12, BEAMS_ON = 13, SUIT = 14, SUIT_ON = 15;

export interface Gain {
  t: "gain";
  energy: number;
  missiles: number;
  supers: number;
  pbs: number;
  /** Upgrade bits newly owned (beams and bombs; suit and misc), and newly switched on. */
  beams: number;
  beamsOn: number;
  suit: number;
  suitOn: number;
}

export interface Loc {
  t: "loc";
  area: number;
  room: number;
  type: number;
  x: number;
  y: number;
}

interface Snapshot {
  energy: number;
  missiles: number;
  supers: number;
  pbs: number;
  beams: number;
  beamsOn: number;
  suit: number;
  suitOn: number;
}

const BEAM_NAMES = ["Long Beam", "Ice Beam", "Wave Beam", "Plasma Beam", "Charge Beam", "", "", "Bombs"];
const SUIT_NAMES = ["Hi-Jump", "Speed Booster", "Space Jump", "Screw Attack", "Varia Suit", "Gravity Suit", "Morph Ball", "Power Grip"];

/** "Long Beam", "Missile Tank" and so on, for the toast. */
export function describeGain(g: Gain): string {
  const names: string[] = [];
  for (let i = 0; i < 8; i++) {
    if (g.beams & (1 << i) && BEAM_NAMES[i]) names.push(BEAM_NAMES[i]);
    if (g.suit & (1 << i)) names.push(SUIT_NAMES[i]);
  }
  if (g.energy > 0) names.push("Energy Tank");
  if (g.missiles > 0) names.push("Missile Tank");
  if (g.supers > 0) names.push("Super Missile Tank");
  if (g.pbs > 0) names.push("Power Bomb Tank");
  return names.join(", ");
}

export class Progress {
  readonly game: Game;
  /** What this game has, as far as we've accounted for it: own gains plus the partner's. */
  private seen: Snapshot | null = null;
  /** Frames left before gains count after entering play (loading a file sets everything). */
  private settle = 0;
  private known = new Set<string>();
  private pending: (Gain | Loc)[] = [];
  /** Called with each event to send to the partner. */
  send: (m: Gain | Loc) => void = () => {};
  /** Called when a partner's gain is applied here (for a toast). */
  onApplied: (g: Gain) => void = () => {};

  constructor(game: Game) {
    this.game = game;
  }

  private playing(): boolean {
    return this.game.read16(MAIN_GAME_MODE) === GM_INGAME && this.game.read16(SUB_GAME_MODE) === PLAYING;
  }

  private snapshot(): Snapshot {
    const g = this.game, e = EQUIPMENT;
    return {
      energy: g.read16(e + MAX_ENERGY), missiles: g.read16(e + MAX_MISSILES),
      supers: g.read8(e + MAX_SUPERS), pbs: g.read8(e + MAX_PBS),
      beams: g.read8(e + BEAMS), beamsOn: g.read8(e + BEAMS_ON),
      suit: g.read8(e + SUIT), suitOn: g.read8(e + SUIT_ON),
    };
  }

  /** Each frame, after the game ran. */
  step(rules: Values): void {
    if (this.game.read16(MAIN_GAME_MODE) !== GM_INGAME) {
      // Title, file select, cutscenes: start afresh when play begins.
      this.seen = null;
      return;
    }
    const now = this.snapshot();
    if (!this.seen) {
      this.seen = now;
      this.settle = 30;
      this.scanLocs(false);
      return;
    }
    if (this.settle > 0) {
      this.settle--;
      this.seen = now;
      this.scanLocs(false);
      return;
    }
    this.detectGain(now);
    this.scanLocs(true);
    if (this.playing() && this.pending.length) {
      for (const m of this.pending.splice(0)) this.apply(m, rules);
    }
  }

  private detectGain(now: Snapshot): void {
    const s = this.seen!;
    const up = (a: number, b: number) => Math.max(0, a - b);
    const g: Gain = {
      t: "gain",
      energy: up(now.energy, s.energy), missiles: up(now.missiles, s.missiles),
      supers: up(now.supers, s.supers), pbs: up(now.pbs, s.pbs),
      beams: now.beams & ~s.beams, beamsOn: now.beamsOn & ~s.beamsOn,
      suit: now.suit & ~s.suit, suitOn: now.suitOn & ~s.suitOn,
    };
    // Losses (the Zero Suit section, a reload) just lower what we've seen; they aren't sent.
    this.seen = now;
    if (g.energy || g.missiles || g.supers || g.pbs || g.beams || g.beamsOn || g.suit || g.suitOn) this.send(g);
  }

  /** New entries in the collected-items list are sent (when `report`), and remembered. */
  private scanLocs(report: boolean): void {
    for (let area = 0; area < AREAS; area++) {
      const n = Math.min(this.game.read8(ITEMS_COUNT + area), ITEMS_PER_AREA);
      for (let i = 0; i < n; i++) {
        const a = ITEMS_COLLECTED + (area * ITEMS_PER_AREA + i) * 4;
        const room = this.game.read8(a);
        if (room === 0xff) break;
        const key = `${area}:${room}:${this.game.read8(a + 2)}:${this.game.read8(a + 3)}`;
        if (this.known.has(key)) continue;
        this.known.add(key);
        if (report) this.send({ t: "loc", area, room, type: this.game.read8(a + 1) << 24 >> 24, x: this.game.read8(a + 2), y: this.game.read8(a + 3) });
      }
    }
  }

  /** A partner's event: applied when this game is next in play. */
  receive(m: Gain | Loc): void {
    this.pending.push(m);
  }

  private apply(m: Gain | Loc, rules: Values): void {
    const g = this.game, e = EQUIPMENT;
    if (m.t === "loc") {
      if (!rules.shareItems) return;
      const key = `${m.area}:${m.room}:${m.x}:${m.y}`;
      if (this.known.has(key) || m.area >= AREAS) return;
      const n = g.read8(ITEMS_COUNT + m.area);
      if (n >= ITEMS_PER_AREA) return;
      const a = ITEMS_COLLECTED + (m.area * ITEMS_PER_AREA + n) * 4;
      g.write8(a, m.room);
      g.write8(a + 1, m.type & 0xff);
      g.write8(a + 2, m.x);
      g.write8(a + 3, m.y);
      g.write8(ITEMS_COUNT + m.area, n + 1);
      this.known.add(key);
      return;
    }
    const s = this.seen;
    if (!s) return;
    let applied = false;
    if (rules.shareTanks && (m.energy || m.missiles || m.supers || m.pbs)) {
      const add16 = (max: number, cur: number, d: number, cap: number) => {
        if (!d) return;
        const v = Math.min(cap, g.read16(e + max) + d);
        g.write16(e + max, v);
        // A tank fills what it adds for the finder; for the partner only with "Tanks refill: Both".
        if (rules.refillBoth) g.write16(e + cur, Math.min(v, g.read16(e + cur) + d));
      };
      const add8 = (max: number, cur: number, d: number) => {
        if (!d) return;
        const v = Math.min(255, g.read8(e + max) + d);
        g.write8(e + max, v);
        if (rules.refillBoth) g.write8(e + cur, Math.min(v, g.read8(e + cur) + d));
      };
      add16(MAX_ENERGY, CUR_ENERGY, m.energy, 1299);
      add16(MAX_MISSILES, CUR_MISSILES, m.missiles, 999);
      add8(MAX_SUPERS, CUR_SUPERS, m.supers);
      add8(MAX_PBS, CUR_PBS, m.pbs);
      applied = true;
    }
    if (rules.shareAbilities && (m.beams || m.beamsOn || m.suit || m.suitOn)) {
      g.write8(e + BEAMS, g.read8(e + BEAMS) | m.beams);
      g.write8(e + BEAMS_ON, g.read8(e + BEAMS_ON) | m.beamsOn);
      g.write8(e + SUIT, g.read8(e + SUIT) | m.suit);
      g.write8(e + SUIT_ON, g.read8(e + SUIT_ON) | m.suitOn);
      applied = true;
    }
    if (applied) {
      // Count it as seen, so it isn't reported back as our own find.
      this.seen = this.snapshot();
      this.onApplied(m);
    }
  }

  /** For tests: what's waiting to be applied. */
  get waiting(): number {
    return this.pending.length;
  }
}
