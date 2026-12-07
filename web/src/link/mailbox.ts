// The host's view of the mailbox (module/coop.h). The layout is read from the module's
// header in the ROM, so it is written once, in C; test `mailbox layout` checks it.
// The host writes only this struct; the module changes the game (D25).
import type { Game } from "../core.ts";
import * as G from "../generated/game.ts";
import { COOP_HERE_BOSS, COOP_HERE_SUB_SPRITES, COOP_SELF_BOSS, COOP_SELF_DYING, COOP_SELF_FALLEN, COOP_SNAP_BOSS } from "../generated/game.ts";

export const COOP_MAGIC = 0x4f435a4d;
export const COOP_ROM_BASE = 0x08c00000;
export const COOP_VERSION = 26;
const MSG_BYTES = 8;

export interface Layout {
  version: number;
  linkSize: number;
  mailbox: number;
  offSelf: number;
  offPartner: number;
  samusSize: number;
  offValid: number;
  offArea: number;
  offRoom: number;
  offPalette: number;
  offData: number;
  offPhysics: number;
  offOptions: number;
  offFrame: number;
  offPartnerOamCount: number;
  offDataX: number;
  offDataY: number;
  offCamX: number;
  offCamY: number;
  offSuitSelf: number;
  offToGame: number;
  offToHost: number;
  ringSize: number;
  offRole: number;
  offEnemyHealth: number;
  offSnapshot: number;
  spriteSize: number;
  offSharedMask: number;
  offPartnerShotOam: number;
  offShotCount: number;
  offSelfFlags: number;
  offDamageTaken: number;
  offAggro: number;
  offBossHere: number;
  offSnapBoss: number;
  bossSize: number;
  offDeathHold: number;
  offBossEvents: number;
  offSaveBg: number;
  offPartnerDraw: number;
  offButtons: number;
  offPartnerInput: number;
}

/** CoopHeader's u16 fields after magic, version, linkSize and mailbox, in order. */
export const FIELDS = [
  "offSelf", "offPartner", "samusSize", "offValid", "offArea", "offRoom", "offPalette",
  "offData", "offPhysics", "offOptions", "offFrame", "offPartnerOamCount", "offDataX", "offDataY", "offCamX", "offCamY",
  "offSuitSelf", "offToGame", "offToHost", "ringSize",
  "offRole", "offEnemyHealth", "offSnapshot", "spriteSize", "offSharedMask", "offPartnerShotOam", "offShotCount", "offSelfFlags",
  "offDamageTaken", "offAggro", "offBossHere", "offSnapBoss", "bossSize", "offDeathHold", "offBossEvents", "offSaveBg",
  "offPartnerDraw", "offButtons", "offPartnerInput",
] as const;
const HEADER_BYTES = 12 + FIELDS.length * 2;
/** CoopSnapshot: seq, area, room, spriteset, pad, mask, then the sprites (coop.c checks). */
export const SNAPSHOT_SPRITES = 12;

/** Reads the layout from a patched ROM image (or a running game's ROM). Null if unpatched. */
export function readLayout(rom: Uint8Array): Layout | null {
  const o = COOP_ROM_BASE - 0x08000000;
  if (rom.length < o + HEADER_BYTES) return null;
  const dv = new DataView(rom.buffer, rom.byteOffset + o, HEADER_BYTES);
  if (dv.getUint32(0, true) !== COOP_MAGIC) return null;
  const l: Record<string, number> = {
    version: dv.getUint16(4, true),
    linkSize: dv.getUint16(6, true),
    mailbox: dv.getUint32(8, true),
  };
  FIELDS.forEach((f, i) => (l[f] = dv.getUint16(12 + i * 2, true)));
  return l as unknown as Layout;
}

export interface Presence {
  valid: boolean;
  area: number;
  room: number;
  x: number;
  y: number;
  camX: number;
  camY: number;
  /** A living boss is in the room (COOP_SELF_BOSS). */
  boss: boolean;
  /** Dying, or dead: from the last hit to the Game Over (COOP_SELF_DYING). */
  dying: boolean;
  /** The death has played out, and this host holds it (COOP_SELF_FALLEN). */
  fallen: boolean;
  /** The bosses this file has killed (module/revive.c). */
  bossEvents: number;
}

/** A message in a ring: a type and up to seven byte arguments. */
export interface RingMsg {
  type: number;
  args: number[];
}

/** A game's mailbox, by the layout in its ROM. */
export class Mailbox {
  readonly layout: Layout;
  private game: Game;
  /** Commands waiting for room in the game's ring. */
  private outbox: RingMsg[] = [];

  constructor(game: Game, layout: Layout) {
    this.game = game;
    this.layout = layout;
  }

  static of(game: Game): Mailbox {
    const l = readLayout(game.region(8));
    if (!l) throw new Error("This ROM has no co-op module.");
    if (l.version !== COOP_VERSION) throw new Error(`Co-op module version ${l.version}; this page expects ${COOP_VERSION}.`);
    return new Mailbox(game, l);
  }

  private get base(): number {
    return this.layout.mailbox;
  }

  get ready(): boolean {
    return this.game.read32(this.base) === COOP_MAGIC;
  }

  get frame(): number {
    return this.game.read32(this.base + this.layout.offFrame);
  }

  get options(): number {
    return this.game.read16(this.base + this.layout.offOptions);
  }

  set options(v: number) {
    this.game.write16(this.base + this.layout.offOptions, v);
  }



  /** Suit colour codes (settings.ts SUIT_COLOURS) for this player and the partner. */
  setSuits(self: number, partner: number): void {
    this.game.write8(this.base + this.layout.offSuitSelf, self);
    this.game.write8(this.base + this.layout.offSuitSelf + 1, partner);
  }

  /** This game's part in shared enemies (COOP_ROLE_*), and enemies' and bosses' health in percent. */
  setEnemies(role: number, healthPercent: number): void {
    this.game.write8(this.base + this.layout.offRole, role);
    this.game.write16(this.base + this.layout.offEnemyHealth, healthPercent);
  }

  /** "Damage taken" and "Boss aggro", in percent (D36). */
  setChallenge(damageTaken: number, aggro: number): void {
    this.game.write16(this.base + this.layout.offDamageTaken, damageTaken);
    this.game.write8(this.base + this.layout.offAggro, aggro);
  }

  /** The saver's background positions, for COOP_CMD_SAVE (module/save.c). */
  set saveBg(bg: number[]) {
    bg.forEach((v, i) => this.game.write16(this.base + this.layout.offSaveBg + 2 * i, v));
  }

  /** What to do at the end of a death (COOP_DEATH_*, revive.ts). */
  set deathHold(v: number) {
    this.game.write8(this.base + this.layout.offDeathHold, v);
  }

  /** Whether a boss fight is on in this room, and (an authority's) whose Samus it goes for. */
  /** A boss fight here, or shared sprites placed from gSubSpriteData (D58): either way the
   *  snapshot carries the state outside the sprites. */
  get boss(): { here: boolean; subSprites: boolean; target: number } {
    const at = this.base + this.layout.offBossHere, v = this.game.read8(at);
    return { here: (v & COOP_HERE_BOSS) !== 0, subSprites: (v & COOP_HERE_SUB_SPRITES) !== 0, target: this.game.read8(at + 1) };
  }

  /** Sprite slots holding shared enemies after the last frame (bit n: slot n). */
  get sharedMask(): number {
    return this.game.read32(this.base + this.layout.offSharedMask) >>> 0;
  }

  /** Writes a snapshot of the authority's sprites, as it came on the wire (enemies.ts). */
  writeSnapshot(head: Uint8Array, sprites: Uint8Array, mask: number): void {
    const at = this.base + this.layout.offSnapshot, n = this.layout.spriteSize;
    let from = 0;
    for (let i = 0; i < 32; i++) {
      if (!((mask >>> i) & 1)) continue;
      this.game.writeBytes(at + SNAPSHOT_SPRITES + i * n, sprites.subarray(from, from + n));
      from += n;
    }
    // A boss fight's state follows the sprites, when the head's flags say it's there.
    if (head[7] & COOP_SNAP_BOSS) this.game.writeBytes(this.base + this.layout.offSnapBoss, sprites.subarray(from, from + this.layout.bossSize));
    // The header last: a new seq is what tells the module there's something new.
    this.game.writeBytes(at, head);
  }

  /** OAM entries drawn for the partner's shots last vblank. */
  get partnerShotOam(): number {
    return this.game.read8(this.base + this.layout.offPartnerShotOam);
  }

  /** How many projectiles this player has out, as the module last published. */
  get shotCount(): number {
    return this.game.read8(this.base + this.layout.offSelf + this.layout.offShotCount);
  }

  get partnerOamCount(): number {
    return this.game.read16(this.base + this.layout.offPartnerOamCount);
  }

  /** This player's presence, as raw bytes: what goes on the wire. */
  readSelf(): Uint8Array {
    return this.game.readBytes(this.base + this.layout.offSelf, this.layout.samusSize);
  }

  writePartner(bytes: Uint8Array): void {
    this.game.writeBytes(this.base + this.layout.offPartner, bytes.subarray(0, this.layout.samusSize));
    this.game.write8(this.base + this.layout.offPartnerDraw + 4, 0);
  }

  /** Sets guest enemy extrapolation lead in frames (#12; 0 on LAN or when predict is off). */
  set enemyLead(frames: number) {
    this.game.write8(this.base + this.layout.offPartnerDraw + 5, Math.max(0, Math.min(8, Math.round(frames))));
  }

  /** Sets where the partner is drawn (prediction/smoothing, D65) without mutating authoritative partner.data (#41). */
  writePartnerPosition(x: number, y: number): void {
    const d = this.base + this.layout.offPartnerDraw;
    this.game.write16(d, x & 0xffff);
    this.game.write16(d + 2, y & 0xffff);
    this.game.write8(d + 4, 1);
  }

  /** This player's GBA keypad mask recorded on this frame (partner_body.c, #10). */
  readSelfButtons(): number {
    return this.game.read16(this.base + this.layout.offSelf + this.layout.offButtons);
  }

  /** Writes partner button ring & simulation target for partner_body.c (#10/#11). */
  writePartnerInput(authSeq: number, latestSeq: number, targetSeq: number, buttons: Uint16Array,
    confirmedMask: number, mode: number, snapPx = 48): void {
    const p = this.base + this.layout.offPartnerInput;
    this.game.write32(p + G.PI_AUTH_SEQ, authSeq >>> 0);
    this.game.write32(p + G.PI_LATEST_SEQ, latestSeq >>> 0);
    this.game.write32(p + G.PI_TARGET_SEQ, targetSeq >>> 0);
    for (let i = 0; i < G.COOP_INPUT_HIST; i++) {
      this.game.write16(p + G.PI_BUTTONS + i * 2, buttons[i] & 0x3ff);
    }
    this.game.write32(p + G.PI_CONFIRMED_MASK, confirmedMask >>> 0);
    this.game.write8(p + G.PI_MODE, mode & 0xff);
    this.game.write8(p + G.PI_SNAP_PX, snapPx & 0xff);
  }

  /** Reads partner_body.c's simulation outputs (position, pose, active flag, rollbacks, snaps). */
  readPartnerBody(): { x: number; y: number; pose: number; active: boolean; rollbacks: number; snaps: number } {
    const p = this.base + this.layout.offPartnerInput;
    return {
      x: this.game.read16(p + G.PI_BODY_X),
      y: this.game.read16(p + G.PI_BODY_Y),
      pose: this.game.read8(p + G.PI_BODY_POSE),
      active: this.game.read8(p + G.PI_BODY_ACTIVE) !== 0,
      rollbacks: this.game.read16(p + G.PI_ROLLBACKS),
      snaps: this.game.read16(p + G.PI_SNAPS),
    };
  }

  /** Where the partner is drawn (partner body if active, else predicted draw coords, else authoritative partner.data). */
  partnerPosition(): { x: number; y: number } {
    const b = this.readPartnerBody();
    if (b.active) return { x: b.x, y: b.y };
    const d = this.base + this.layout.offPartnerDraw;
    if (this.game.read8(d + 4)) return { x: this.game.read16(d), y: this.game.read16(d + 2) };
    return this.partnerAuthoritativePosition();
  }

  /** Authoritative partner position from their last presence record (never overwritten by prediction). */
  partnerAuthoritativePosition(): { x: number; y: number } {
    const b = this.base + this.layout.offPartner;
    return { x: this.game.read16(b + this.layout.offDataX), y: this.game.read16(b + this.layout.offDataY) };
  }

  clearPartner(): void {
    this.game.write8(this.base + this.layout.offPartner + this.layout.offValid, 0);
    this.game.write8(this.base + this.layout.offPartnerDraw + 4, 0);
    const p = this.base + this.layout.offPartnerInput;
    this.game.write8(p + G.PI_MODE, G.COOP_BODY_OFF);
    this.game.write8(p + G.PI_BODY_ACTIVE, 0);
  }

  /** Queues a command for the module; it runs at the next safe point in play. */
  command(type: number, ...args: number[]): void {
    if (this.outbox.length < 4096) this.outbox.push({ type, args });
    this.flush();
  }

  /** Commands not yet in the game's ring (it holds 16). */
  get pending(): number {
    return this.outbox.length;
  }

  /** Moves queued commands into the ring as it has room. Call between frames. */
  flush(): void {
    if (!this.outbox.length || !this.ready) return;
    const r = this.base + this.layout.offToGame, n = this.layout.ringSize;
    let head = this.game.read8(r);
    const tail = this.game.read8(r + 1);
    while (this.outbox.length && ((head - tail) & 0xff) < n) {
      const m = this.outbox.shift()!;
      const bytes = new Uint8Array(MSG_BYTES);
      bytes[0] = m.type;
      m.args.slice(0, 7).forEach((v, i) => (bytes[1 + i] = v & 0xff));
      this.game.writeBytes(r + 4 + (head % n) * MSG_BYTES, bytes);
      head = (head + 1) & 0xff;
    }
    this.game.write8(r, head);
  }

  /** Takes the game's events. Call between frames. */
  events(): RingMsg[] {
    if (!this.ready) return [];
    const r = this.base + this.layout.offToHost, n = this.layout.ringSize;
    const head = this.game.read8(r);
    let tail = this.game.read8(r + 1);
    const out: RingMsg[] = [];
    while (tail !== head) {
      const b = this.game.readBytes(r + 4 + (tail % n) * MSG_BYTES, MSG_BYTES);
      out.push({ type: b[0], args: Array.from(b.subarray(1)) });
      tail = (tail + 1) & 0xff;
    }
    this.game.write8(r + 1, tail);
    return out;
  }

  /** Decodes the fields of a presence that the host cares about. */
  presence(bytes: Uint8Array): Presence {
    const l = this.layout;
    const u16 = (o: number) => bytes[o] | (bytes[o + 1] << 8);
    return {
      valid: bytes[l.offValid] !== 0,
      area: bytes[l.offArea],
      room: bytes[l.offRoom],
      x: u16(l.offDataX),
      y: u16(l.offDataY),
      camX: u16(l.offCamX),
      camY: u16(l.offCamY),
      boss: (bytes[l.offSelfFlags] & COOP_SELF_BOSS) !== 0,
      dying: (bytes[l.offSelfFlags] & COOP_SELF_DYING) !== 0,
      fallen: (bytes[l.offSelfFlags] & COOP_SELF_FALLEN) !== 0,
      bossEvents: u16(l.offBossEvents),
    };
  }
}

/** One colour in a suit colour: the same as Recolor in module/partner.c (test `suit colours`). */
export function recolor(c: number, suit: number): number {
  const r = c & 31, g = (c >> 5) & 31, b = (c >> 10) & 31, hi = c & 0x8000;
  if (suit === 0 || r <= b || r < g) return c;
  switch (g * 2 > r ? suit & 0xf : suit >> 4) {
    case 1: return hi | b | (g << 5) | (r << 10);
    case 2: return hi | g | (r << 5) | (b << 10);
    case 3: return hi | r | (b << 5) | (g << 10);
    case 4: return hi | g | (b << 5) | (r << 10);
    case 5: return hi | b | (r << 5) | (g << 10);
    case 6: {
      const v = (r * 2 + g * 5 + b) >> 3;
      return hi | v | (v << 5) | (Math.min(31, (v * 9) >> 3) << 10);
    }
    default: return c;
  }
}
