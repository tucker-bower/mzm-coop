// Shared enemies (M4), on the host's side: docs/design/shared-enemies.md.
//
// When both players are in one room, one game is its authority: it runs the enemies, and
// its host sends its sprite slots every frame (SNAP). The other is the guest: its host
// writes the newest snapshot into the mailbox, and its module takes it in and reports
// what the guest's Samus did to them (COOP_EV_HIT), which goes to the authority over the
// reliable channel and into its game as COOP_CMD_HIT.
//
// Who is the authority: whoever has been in the room longer. The senior player decides
// (ties are theirs) and sends the verdict with each presence; the verdict holds until one
// of them leaves.
import type { Game } from "../core.ts";
import type { Mailbox, Presence, RingMsg } from "./mailbox.ts";
import { Fast } from "./protocol.ts";
import * as G from "../generated/game.ts";

/** What the senior's presence says about the room they share (0: not together). */
export const Verdict = { APART: 0, SENIOR: 1, JUNIOR: 2 } as const;

const HEAD = 12; // seq u32, area, room, spriteset, pad, mask u32: the mailbox's CoopSnapshot head

export interface HitMsg {
  /** A guest's hit on one of the authority's sprites, a boss's included. */
  t: "hit";
  /** COOP_EV_HIT's arguments (module/coop.h). */
  a: number[];
}

export class EnemySync {
  /** This game's part in the room it's in (COOP_ROLE_*). */
  role: number = G.COOP_ROLE_ALONE;
  /** Frames this player has been in their current room. */
  roomAge = 0;
  /** The senior's verdict: decided here if senior, taken from the partner's presence if not. */
  verdict: number = Verdict.APART;
  /** Called with each snapshot (authority) and hit (guest) for the partner. */
  sendFast: (d: Uint8Array) => void = () => {};
  sendHit: (m: HitMsg) => void = () => {};
  /** Snapshots taken in and hits passed on, for tests and the overlay. */
  stats = { snapsIn: 0, snapsOut: 0, hitsOut: 0, hitsIn: 0, bossSnaps: 0 };
  private roomKey = -1;
  private incoming: Uint8Array | null = null;
  private latestSeq = -1;
  /** Our snapshots' sequence number: ours, not the game's frame counter (see host.ts presenceSeq). */
  private snapSeq = 0;
  private sprites: Uint8Array | null = null;

  /**
   * Each frame, after the game ran. `me` and `partner` are presences (partner: null if
   * none); `partnerAge` and `partnerVerdict` came with the partner's latest presence.
   */
  step(game: Game, mailbox: Mailbox, me: Presence, partner: Presence | null, partnerRoomAge: number,
    partnerVerdict: number, senior: boolean, healthPercent: number, seq?: number): void {
    const key = me.valid ? (me.area << 8) | me.room : -1;
    if (key !== this.roomKey) {
      this.roomKey = key;
      this.roomAge = 0;
    } else if (me.valid) {
      this.roomAge = Math.min(this.roomAge + 1, 0xffff);
    }
    const together = !!partner && partner.valid && me.valid &&
      partner.area === me.area && partner.room === me.room;
    if (!together) this.verdict = Verdict.APART;
    else if (senior) {
      if (this.verdict === Verdict.APART) this.verdict = this.roomAge >= partnerRoomAge ? Verdict.SENIOR : Verdict.JUNIOR;
    } else this.verdict = partnerVerdict;

    const role = this.verdict === Verdict.APART ? G.COOP_ROLE_ALONE
      : (this.verdict === Verdict.SENIOR) === senior ? G.COOP_ROLE_AUTHORITY : G.COOP_ROLE_GUEST;
    if (role !== this.role) {
      this.role = role;
      this.latestSeq = -1;
      this.incoming = null;
    }
    mailbox.setEnemies(role, healthPercent);

    if (role === G.COOP_ROLE_AUTHORITY) this.sendSnapshot(game, seq ?? (this.snapSeq = (this.snapSeq + 1) >>> 0), mailbox);
    if (role === G.COOP_ROLE_GUEST && this.incoming) {
      const d = this.incoming;
      const mask = d[9] | (d[10] << 8) | (d[11] << 16) | (d[12] << 24);
      mailbox.writeSnapshot(d.subarray(1, 1 + HEAD), d.subarray(1 + HEAD), mask >>> 0);
      this.stats.snapsIn++;
    }
    this.incoming = null;
  }

  /** A new link: the partner's snapshot numbering starts again. */
  newLink(): void {
    this.latestSeq = -1;
  }

  /** The game's events: a guest's hits go to the authority. */
  event(ev: RingMsg): void {
    if (ev.type === G.COOP_EV_HIT && this.role === G.COOP_ROLE_GUEST) {
      this.stats.hitsOut++;
      this.sendHit({ t: "hit", a: ev.args.slice(0, 7) });
    }
  }

  /** The partner's hit on our sprites. The module checks it's still the same sprite in the same room. */
  receiveHit(m: HitMsg, mailbox: Mailbox): void {
    if (this.role !== G.COOP_ROLE_AUTHORITY) return;
    this.stats.hitsIn++;
    mailbox.command(G.COOP_CMD_HIT, ...m.a);
  }

  /** Validates a SNAP packet and returns its sequence number, or null if malformed. */
  parseSnapshotSeq(d: Uint8Array, spriteSize: number): number | null {
    if (d.length < 1 + HEAD) return null;
    const seq = (d[1] | (d[2] << 8) | (d[3] << 16) | (d[4] << 24)) >>> 0;
    const mask = (d[9] | (d[10] << 8) | (d[11] << 16) | (d[12] << 24)) >>> 0;
    let n = 0;
    for (let m = mask; m; m &= m - 1) n++;
    const boss = d[8] & G.COOP_SNAP_BOSS ? G.COOP_BOSS_STATE_SIZE : 0;
    if (mask >>> G.SPRITE_SLOTS || d.length !== 1 + HEAD + n * spriteSize + boss) return null;
    return seq;
  }

  /** Accepts a pre-validated snapshot released by the playout buffer. */
  applySnapshot(d: Uint8Array): void {
    this.incoming = d;
  }

  /** A SNAP from the partner. Keeps the newest; the channel is unordered. */
  receiveSnapshot(d: Uint8Array, spriteSize: number): void {
    const seq = this.parseSnapshotSeq(d, spriteSize);
    if (seq === null) return;
    if (seq <= this.latestSeq && this.latestSeq - seq < 1 << 30) return;
    this.latestSeq = seq;
    this.incoming = d;
  }

  /** The shared slots only (the module says which): stations, statues and the like stay home.
   *  In a boss fight, its state outside the sprites follows (module/coop.h CoopBossState). */
  private sendSnapshot(game: Game, seq: number, mailbox: Mailbox): void {
    const shared = mailbox.sharedMask, fight = mailbox.boss;
    const size = G.SPRITE_SIZE, boss = fight.here || fight.subSprites ? G.COOP_BOSS_STATE_SIZE : 0;
    const all = game.readBytes(G.gSpriteData, G.SPRITE_SLOTS * size);
    let mask = 0, n = 0;
    for (let i = 0; i < G.SPRITE_SLOTS; i++) {
      if ((shared >>> i) & 1 && all[i * size + G.SP_STATUS] & 1) {
        mask |= 1 << i;
        n++;
      }
    }
    if (!this.sprites || this.sprites.length !== 1 + HEAD + n * size + boss) this.sprites = new Uint8Array(1 + HEAD + n * size + boss);
    const d = this.sprites;
    d[0] = Fast.SNAP;
    d[1] = seq & 0xff; d[2] = (seq >>> 8) & 0xff; d[3] = (seq >>> 16) & 0xff; d[4] = (seq >>> 24) & 0xff;
    d[5] = game.read8(G.gCurrentArea);
    d[6] = game.read8(G.gCurrentRoom);
    d[7] = game.read8(G.gSpriteset);
    d[8] = boss ? G.COOP_SNAP_BOSS : 0;
    d[9] = mask & 0xff; d[10] = (mask >>> 8) & 0xff; d[11] = (mask >>> 16) & 0xff; d[12] = (mask >>> 24) & 0xff;
    let at = 1 + HEAD;
    for (let i = 0; i < G.SPRITE_SLOTS; i++) {
      if (!((mask >>> i) & 1)) continue;
      d.set(all.subarray(i * size, (i + 1) * size), at);
      at += size;
    }
    if (boss) {
      // present, target, frame8, pad, frame16, the liquid's offset (the Acid Worm's acid), then the game's
      // boss work and sub-sprites, as after this frame.
      const f16 = game.read16(G.gFrameCounter16Bit), liquid = game.read16(G.gEffectYPositionOffset);
      d.set([1, fight.target, game.read8(G.gFrameCounter8Bit), 0, f16 & 0xff, f16 >> 8, liquid & 0xff, liquid >> 8], at);
      d.set(game.readBytes(G.gBossWork, G.BOSS_WORK_SIZE), at + 8);
      d.set(game.readBytes(G.gSubSpriteData1, G.SUB_SPRITE_SIZE), at + 8 + G.BOSS_WORK_SIZE);
      d.set(game.readBytes(G.gSubSpriteData2, G.SUB_SPRITE_SIZE), at + 8 + G.BOSS_WORK_SIZE + G.SUB_SPRITE_SIZE);
      this.stats.bossSnaps++;
    }
    this.sendFast(d);
    this.stats.snapsOut++;
  }
}
