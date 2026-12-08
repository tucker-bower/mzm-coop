// The host: runs once per frame beside each game, between frames. It reads the game's
// mailbox, sends this player's presence, writes the partner's in, and passes progress
// (progress.ts) and shared enemies (enemies.ts) both ways. It writes only the mailbox;
// the module changes the game (D25).
// The game never touches the network.
import { Progress, type ProgressMsg } from "./progress.ts";
import { EnemySync, type HitMsg } from "./enemies.ts";
import { Together, type TogetherMsg } from "./together.ts";
import { Revive } from "./revive.ts";
import { JointSave, type SavedMsg } from "./joint_save.ts";
import { GoToPartner } from "./go.ts";
import { RoomBlocks, type BlocksMessage } from "./room_blocks.ts";
import { SharedWorld, type WorldMsg } from "./world.ts";
import { NeverReform, type BrokenMsg } from "./never_reform.ts";
import { EscapeSync, type EscapeMsg } from "./escape.ts";
import { Prediction, type Motion } from "./predict.ts";
import { Playout, FPS } from "./playout.ts";
import type { Game } from "../core.ts";
import { Mailbox, type Presence } from "./mailbox.ts";
import { Fast, PRES_HEAD, PRES_INPT_FRAMES, PRES_INPT_BYTES, PROTOCOL, type Helo, type Link, type Reliable } from "./protocol.ts";
import { SUIT_COLOURS, suitsFor, enemyHealth, type Values } from "../settings.ts";
import type { Settings as RandoSettings } from "../rando/fill.ts";
import { gMainGameMode, gCurrentCutscene, gCurrentArea, gLastDoorUsed } from "../generated/game.ts";
import * as G from "../generated/game.ts";

/** The game's background layer positions, as a save keeps them (joint saves). */
const BG = [G.gBg0XPosition, G.gBg0YPosition, G.gBg1XPosition, G.gBg1YPosition,
  G.gBg2XPosition, G.gBg2YPosition, G.gBg3XPosition, G.gBg3YPosition];

export interface PartnerInfo {
  name: string;
  suit: number;
}

export class CoopHost {
  readonly game: Game;
  readonly mailbox: Mailbox;
  /** The host online, player 1 on the couch: breaks ties, such as matching suit colours. */
  readonly senior: boolean;
  link: Link | null = null;
  partner: PartnerInfo | null = null;
  /** This player's suit colour (an index into SUIT_COLOURS). */
  suit = 0;
  /** The partner's last presence, decoded, and how many frames ago it came. */
  partnerPresence: Presence | null = null;
  partnerAge = Infinity;
  rules: Values;
  rttMs = 0;
  /** The same round trip in this game's frames (prediction's lead). */
  rttFrames = 0;
  /** Draw the partner where they are by now, not where their last presence said (D65). */
  predict = true;
  /** Play the partner's Samus sounds in your game when you share a room (#22, D71). */
  partnerSounds = true;
  readonly prediction = new Prediction();
  /** Adaptive jitter buffer for partner presence and enemy snapshots (#13). */
  usePlayout = true;
  readonly playout = new Playout();
  /** Partner body simulation mode (#10/#11): "auto" selects live body locally, or override with COOP_BODY_*. */
  partnerBodyMode: number | "auto" = "auto";
  /** The partner's last record, as it came (the predictor runs from it each frame). */
  private partnerRecord: Uint8Array | null = null;
  private partnerPlace = -1;
  /** The partner's x velocity in the record before, to see them speeding up. */
  private partnerVxBefore = 0;
  private partnerAccel = 0;
  frames = 0;
  onReliable: (m: Reliable) => void = () => {};
  readonly progress = new Progress();
  readonly enemies = new EnemySync();
  /** Bosses and scenes together (D35): while it holds, this game isn't run. */
  readonly together = new Together();
  /** Death with a partner (D38): up beside them, except while they fight a boss. */
  readonly revive = new Revive();
  /** Joint saves (D39): saving in either game saves both. */
  readonly jointSave = new JointSave();
  readonly go = new GoToPartner();
  /** A boss room's blocks, for a partner who arrives mid-fight (D42). */
  readonly blocks = new RoomBlocks();
  /** The story's events, the map, map stations, hatches (D43): one world for both. */
  readonly world = new SharedWorld();
  /** Blocks that never reform (D45): broken in one, broken in both. */
  readonly broken = new NeverReform();
  /** Escapes together (D46): one timer, and out together. */
  readonly escape = new EscapeSync();
  /** What came with the partner's latest presence: frames in their room, and the senior's verdict. */
  private partnerRoomAge = 0;
  private partnerVerdict = 0;
  private partnerScene = 0;
  /** Things to tell the player ("Partner found the Long Beam"), taken by the session. */
  notes: string[] = [];
  /** A presence that has arrived since the last frame, waiting to go into the mailbox. */
  private incoming: Uint8Array | null = null;
  private latestFrame = -1;
  private playedSeq = -1;
  /** Our presences' sequence number. The host's own, not the game's frame counter, which
   *  jumps back when a game is reset or reloaded (and the partner would then ignore us). */
  private presenceSeq = 0;
  private pingSent = 0;
  private lastPingMs = -1;
  private lastPingFrame = -1;
  private presenceBuf: Uint8Array | null = null;
  /** Redundant button rings (16 frames) for partner_body.c (#10/#11). */
  private selfButtons = new Uint16Array(G.COOP_INPUT_HIST);
  private partnerButtons = new Uint16Array(G.COOP_INPUT_HIST);
  private partnerButtonSeq = new Int32Array(G.COOP_INPUT_HIST).fill(-1);
  private latestButtonSeq = -1;
  private buttonAge = 0;

  constructor(game: Game, rules: Values, senior = true) {
    this.game = game;
    this.senior = senior;
    this.mailbox = Mailbox.of(game);
    this.rules = rules;
    this.progress.send = (m) => {
      if (this.link?.open) this.link.sendReliable(m);
    };
    this.progress.onGranted = (what) => this.notes.push(`${this.partner?.name ?? "Your partner"} found: ${what}`);
    this.enemies.sendFast = (d) => {
      if (this.link?.open) this.link.sendFast(d);
    };
    this.enemies.sendHit = (m) => {
      if (this.link?.open) this.link.sendReliable(m);
    };
    this.together.send = (m) => {
      if (this.link?.open) this.link.sendReliable(m);
    };
    this.jointSave.readBg = () => BG.map((a) => this.game.read16(a));
    this.jointSave.send = (m) => {
      if (this.link?.open) this.link.sendReliable(m);
    };
    this.blocks.send = (m) => {
      if (this.link?.open) this.link.sendReliable(m);
    };
    this.world.send = (m) => {
      if (this.link?.open) this.link.sendReliable(m);
    };
    this.broken.send = (m) => {
      if (this.link?.open) this.link.sendReliable(m);
    };
    this.escape.send = (m) => {
      if (this.link?.open) this.link.sendReliable(m);
    };
    this.world.withheld = (kind, word) => (kind === G.COOP_WORLD_EVENTS ? this.escape.withheld(word) : 0);
  }

  attach(link: Link): void {
    this.link = link;
    this.latestFrame = -1; // a new link: the partner's numbering starts again
    this.playedSeq = -1;
    this.incoming = null;
    this.playout.reset();
    this.partnerButtons.fill(0);
    this.partnerButtonSeq.fill(-1);
    this.latestButtonSeq = -1;
    this.buttonAge = 0;
    this.enemies.newLink();
    this.together.newLink();
    this.jointSave.newLink();
    this.revive.newLink();
    this.blocks.newLink();
    this.world.newLink();
    this.broken.newLink();
    this.escape.newLink();
    this.prediction.reset();
    this.partnerVxBefore = 0;
    this.partnerAccel = 0;
    this.partnerPlace = -1;
    this.lastPingMs = -1;
    this.lastPingFrame = -1;
    link.onFast = (d) => this.receiveFast(d);
    link.onReliable = (m) => {
      if (m.t === "helo" && !this.partner) this.partner = { name: m.name, suit: m.suit };
      if (m.t === "rules" && !this.senior) this.rules = { ...this.rules, ...m.rules };
      if (m.t === "item" || m.t === "abil" || m.t === "sync") this.progress.receive(m as ProgressMsg, this.mailbox, this.rules);
      if (m.t === "hit") this.enemies.receiveHit(m as HitMsg, this.mailbox);
      if (m.t === "pull" || m.t === "pulled") this.together.receive(m as TogetherMsg);
      if (m.t === "saved") this.jointSave.receive(m as SavedMsg);
      if (m.t === "world") this.world.receive(m as WorldMsg, this.mailbox);
      if (m.t === "broken") this.broken.receive(m as BrokenMsg, this.mailbox);
      if (m.t === "escape") this.escape.receive(m as EscapeMsg, this.mailbox);
      if (m.t === "blocks?" || m.t === "blocks" || m.t === "cells") this.blocks.receive(m as BlocksMessage, this.game, this.mailbox, this.self(), this.enemies.role);
      this.onReliable(m);
    };
    // Catch the partner up on everything this game has (idempotent on their side).
    link.sendReliable(this.progress.syncMessage(this.rules));
  }

  helo(
    rom: string,
    name: string,
    suit: number,
    host: boolean,
    rando?: string,
    randoSettings?: RandoSettings,
    world?: { id: string; name: string },
  ): Helo {
    return {
      t: "helo",
      v: PROTOCOL,
      rom,
      name,
      suit,
      host,
      rules: host ? this.rules : undefined,
      ...(rando ? { rando, ...(randoSettings ? { randoSettings } : {}) } : {}),
      ...(world ? { worldId: world.id, worldName: world.name.slice(0, 28) } : {}),
    };
  }

  private receiveFast(d: Uint8Array): void {
    if (d.length < 1) return;
    if (d[0] === Fast.PRES) {
      const samusSize = this.mailbox.layout.samusSize;
      const tailOff = PRES_HEAD + samusSize;
      if (d.length !== tailOff + PRES_INPT_BYTES) return;
      const frame = (d[1] | (d[2] << 8) | (d[3] << 16) | (d[4] << 24)) >>> 0;
      const roomAge = d[5] | (d[6] << 8);
      const verdict = d[7] <= 2 ? d[7] : 0;
      const scene = d[8];
      // Record redundant 8-frame button history immediately for partner_body.c (#10/#11).
      for (let k = 0; k < PRES_INPT_FRAMES; k++) {
        const s = frame - k;
        if (s < 1) break;
        const slot = s & (G.COOP_INPUT_HIST - 1);
        if (s >= this.partnerButtonSeq[slot]) {
          this.partnerButtons[slot] = d[tailOff + k * 2] | (d[tailOff + k * 2 + 1] << 8);
          this.partnerButtonSeq[slot] = s;
        }
      }
      if (frame > this.latestButtonSeq) {
        this.latestButtonSeq = frame;
        this.buttonAge = 0;
      }
      const rawSamus = d.subarray(PRES_HEAD, tailOff);
      if (this.usePlayout) {
        this.playout.pushPresence(this.frames / FPS, { seq: frame, roomAge, verdict, scene, raw: rawSamus.slice() });
      } else {
        // Unordered channel: keep only the newest.
        if (frame <= this.latestFrame && this.latestFrame - frame < 1 << 30) return;
        this.latestFrame = frame;
        this.partnerRoomAge = roomAge;
        this.partnerVerdict = verdict;
        this.partnerScene = scene;
        this.incoming = rawSamus;
        this.partnerAge = 0;
      }
    } else if (d[0] === Fast.SNAP) {
      if (this.usePlayout) {
        const seq = this.enemies.parseSnapshotSeq(d, this.mailbox.layout.spriteSize);
        if (seq !== null) this.playout.pushSnapshot(this.frames / FPS, seq, d.slice());
      } else {
        this.enemies.receiveSnapshot(d, this.mailbox.layout.spriteSize);
      }
    } else if (d[0] === Fast.PING && d.length === PING_SIZE) {
      const pong = d.slice();
      pong[0] = Fast.PONG;
      this.link?.sendFast(pong);
    } else if (d[0] === Fast.PONG && d.length === PING_SIZE) {
      const v = new DataView(d.buffer, d.byteOffset + 1, 12);
      const sentMs = v.getFloat64(0, true);
      const sentFrame = v.getUint32(8, true);
      if (sentMs === this.lastPingMs && sentFrame === this.lastPingFrame) {
        this.rttMs = Math.max(0, performance.now() - sentMs);
        this.rttFrames = Math.max(0, this.frames - sentFrame);
        this.lastPingMs = -1;
      }
    }
  }

  /** Runs the game one frame, then trades presence and progress. While held (together.ts),
   *  the game waits for the partner: it isn't run, but presence still goes both ways. */
  step(keys: number): void {
    const held = this.together.held;
    if (!held) this.game.runFrame(keys);
    this.frames++;
    this.partnerAge++;
    this.buttonAge++;
    if (!this.mailbox.ready) return;
    if (!held) {
      const events = this.mailbox.events();
      const mode = this.game.read16(gMainGameMode);
      this.progress.step(this.mailbox, mode, this.rules, events);
      this.world.step(this.game, this.mailbox, mode, !!this.link?.open);
      this.broken.step(this.game, this.mailbox, mode, this.playing(), !!this.link?.open);
      this.escape.step(this.game, !!this.link?.open, mode === G.GM_INGAME);
      for (const ev of events) {
        this.enemies.event(ev);
        this.jointSave.event(ev);
        this.go.event(ev);
      }
      const linked = this.players() > 1;
      this.mailbox.options = (this.rules.showPartner ? G.COOP_OPT_SHOW_PARTNER : 0) | (linked ? G.COOP_OPT_LINKED : 0) |
        (linked && (this.rules.saveRefill ?? 1) ? G.COOP_OPT_SAVE_REFILL : 0) |
        (linked && this.partnerSounds ? G.COOP_OPT_PARTNER_SOUNDS : 0);
      const [mine, theirs] = suitsFor(this.suit, this.partner?.suit ?? this.suit, this.senior);
      this.mailbox.setSuits(SUIT_COLOURS[mine].code, this.partner ? SUIT_COLOURS[theirs].code : 0);
    }
    const scene = this.game.read8(gCurrentCutscene);
    this.sendPresence(scene);

    // Drain the adaptive jitter buffer before applying partner state to the mailbox (#13).
    if (this.usePlayout) {
      const due = this.playout.pop((this.frames - 1) / FPS);
      if (due.presence) {
        this.partnerRoomAge = due.presence.roomAge;
        this.partnerVerdict = due.presence.verdict;
        this.partnerScene = due.presence.scene;
        this.incoming = due.presence.raw;
        this.partnerAge = 0;
        this.playedSeq = due.presence.seq;
      }
      if (due.snap) this.enemies.applySnapshot(due.snap);
    }

    // The mailbox is written only when a new presence came. One unheard for two seconds is gone.
    const raw = this.incoming;
    if (this.incoming) {
      if (!this.usePlayout) this.playedSeq = this.latestFrame;
      this.mailbox.writePartner(this.incoming);
      this.partnerPresence = this.mailbox.presence(this.incoming);
      this.partnerRecord = this.incoming;
      this.incoming = null;
      this.predictArrive();
    } else if (this.partnerPresence && this.partnerAge >= 120) {
      this.mailbox.clearPartner();
      this.partnerPresence = null;
      this.partnerRecord = null;
      this.prediction.reset();
    }
    this.updatePartnerBody();
    this.predictFrame();
    const partner = this.link?.open ? this.partnerPresence : null;
    const me = this.self();
    this.together.step({ scene, me, partner, partnerScene: partner ? this.partnerScene : 0,
      area: this.game.read8(gCurrentArea), door: this.game.read8(gLastDoorUsed) }, this.mailbox, !held);
    for (const n of this.together.notes.splice(0)) this.notes.push(n);
    this.revive.name = this.jointSave.name = this.go.name = this.partner?.name || "your partner";
    this.go.step(this.game.read16(gMainGameMode), this.players() > 1);
    for (const n of this.go.notes.splice(0)) this.notes.push(n);
    if (partner) this.jointSave.step(this.mailbox, me, partner, raw);
    for (const n of this.jointSave.notes.splice(0)) this.notes.push(n);
    this.mailbox.deathHold = this.revive.step({ me, partner, partnerAge: this.partnerAge, revive: !!(this.rules.revive ?? 1), linked: !!this.link?.open });
    for (const n of this.revive.notes.splice(0)) this.notes.push(n);
    if (!held) {
      const eLead = this.predict && this.rttFrames > 2
        ? Math.min(8, Math.round(this.rttFrames / 2) + (this.usePlayout ? Math.round(this.playout.delayFrames) : 0))
        : 0;
      this.mailbox.enemyLead = eLead;
      this.enemies.step(this.game, this.mailbox, me, partner, this.partnerRoomAge, this.partnerVerdict, this.senior,
        enemyHealth(this.rules, this.players()), this.presenceSeq);
      this.mailbox.setChallenge(this.rules.damageTaken ?? 100, this.rules.aggro ?? 50);
      this.blocks.step(this.game, me, partner, this.enemies.role,
        this.playing());
    }
  }

  private sendPresence(scene: number): void {
    const link = this.link;
    if (!link?.open) return;
    const n = this.mailbox.layout.samusSize;
    const total = PRES_HEAD + n + PRES_INPT_BYTES;
    if (!this.presenceBuf || this.presenceBuf.length !== total) this.presenceBuf = new Uint8Array(total);
    const pkt = this.presenceBuf;
    pkt[0] = Fast.PRES;
    const f = this.presenceSeq = (this.presenceSeq + 1) >>> 0;
    pkt[1] = f & 0xff; pkt[2] = (f >>> 8) & 0xff; pkt[3] = (f >>> 16) & 0xff; pkt[4] = (f >>> 24) & 0xff;
    pkt[5] = this.enemies.roomAge & 0xff; pkt[6] = this.enemies.roomAge >> 8;
    pkt[7] = this.senior ? this.enemies.verdict : 0;
    pkt[8] = scene;
    const raw = this.mailbox.readSelf();
    pkt.set(raw, PRES_HEAD);
    // Append redundant 8-frame GBA button tail (newest first) for partner_body.c (#10/#11).
    const btn = this.mailbox.readSelfButtons();
    this.selfButtons[f & (G.COOP_INPUT_HIST - 1)] = btn;
    const tail = PRES_HEAD + n;
    for (let k = 0; k < PRES_INPT_FRAMES; k++) {
      const b = f > k ? this.selfButtons[(f - k) & (G.COOP_INPUT_HIST - 1)] : 0;
      pkt[tail + k * 2] = b & 0xff;
      pkt[tail + k * 2 + 1] = (b >>> 8) & 0xff;
    }
    link.sendFast(pkt);
    if (this.frames - this.pingSent >= 60) {
      this.pingSent = this.frames;
      const nowMs = performance.now();
      this.lastPingMs = nowMs;
      this.lastPingFrame = this.frames;
      const ping = new Uint8Array(PING_SIZE);
      ping[0] = Fast.PING;
      const v = new DataView(ping.buffer, 1, 12);
      v.setFloat64(0, nowMs, true);
      v.setUint32(8, this.frames, true);
      link.sendFast(ping);
    }
  }

  /** The partner's movement, from their record; null when the game isn't moving them itself
   *  (a cutscene, an elevator, a forced pose) or they're not in a room. */
  private partnerMotion(): Motion | null {
    const r = this.partnerRecord, l = this.mailbox.layout;
    if (!r || !r[l.offValid]) return null;
    const v = new DataView(r.buffer, r.byteOffset, r.byteLength);
    const standing = r[l.offData + G.SD_STANDING];
    if (standing > G.STANDING_MIDAIR) return null;
    return {
      x: v.getUint16(l.offData + G.SD_X, true), y: v.getUint16(l.offData + G.SD_Y, true),
      vx: v.getInt16(l.offData + G.SD_X_VELOCITY, true), vy: v.getInt16(l.offData + G.SD_Y_VELOCITY, true),
      xAccel: this.partnerAccel, xCap: v.getInt16(l.offPhysics + G.SPH_X_CAP, true),
      grounded: standing !== G.STANDING_MIDAIR,
      yAcceleration: v.getInt16(l.offPhysics + G.SPH_Y_ACCELERATION, true),
      capUp: v.getInt16(l.offPhysics + G.SPH_POSITIVE_Y_CAP, true),
      capDown: v.getInt16(l.offPhysics + G.SPH_NEGATIVE_Y_CAP, true),
    };
  }

  /** How far behind the partner's record is: half the round trip, playout hold, and frames since it came. */
  private lead(): number {
    return Math.floor(this.rttFrames / 2) + (this.usePlayout ? Math.round(this.playout.delayFrames) : 0) + this.partnerAge;
  }

  /** Outgoing presence sequence number (for partner-lag metrics, #13). */
  get presenceSeqOut(): number {
    return this.presenceSeq;
  }

  /** Newest partner presence sequence number applied to the mailbox (-1 before any arrives). */
  get playedPartnerSeq(): number {
    return this.playedSeq;
  }

  private predictArrive(): void {
    const r = this.partnerRecord!, l = this.mailbox.layout;
    const place = r[l.offValid] ? (r[l.offArea] << 8) | r[l.offRoom] : -1;
    if (place !== this.partnerPlace) {
      this.prediction.reset();
      this.partnerVxBefore = 0;
    }
    this.partnerPlace = place;
    // Speeding up, from this record and the one before: it goes on until the cap.
    const vx = new DataView(r.buffer, r.byteOffset, r.byteLength).getInt16(l.offData + G.SD_X_VELOCITY, true);
    const was = this.partnerVxBefore;
    const accel = new DataView(r.buffer, r.byteOffset, r.byteLength).getInt16(l.offPhysics + G.SPH_X_ACCELERATION, true);
    this.partnerAccel = vx !== 0 && Math.sign(vx) === Math.sign(was || vx) && Math.abs(vx) > Math.abs(was) ? Math.sign(vx) * accel : 0;
    this.partnerVxBefore = vx;
    const m = this.predict ? this.partnerMotion() : null;
    if (m) this.prediction.arrive(m, this.lead());
    else this.prediction.reset();
  }

  /** Active partner body mode for this frame (#10/#11): rollback when predict is on, live body when off. */
  private activeBodyMode(): number {
    if (this.partnerBodyMode !== "auto") return this.partnerBodyMode;
    return this.predict ? G.COOP_BODY_ROLLBACK : G.COOP_BODY_LIVE;
  }

  /** Publishes the partner's button ring & simulation target to the mailbox (partner_body.c). */
  private updatePartnerBody(): void {
    const mode = this.activeBodyMode();
    if (mode === G.COOP_BODY_OFF || !this.link?.open || !this.partnerPresence || this.playedSeq < 1) {
      this.mailbox.writePartnerInput(0, 0, 0, this.partnerButtons, 0, G.COOP_BODY_OFF);
      return;
    }
    const authSeq = this.playedSeq;
    const latestSeq = mode === G.COOP_BODY_ROLLBACK ? Math.max(authSeq, this.latestButtonSeq) : authSeq;
    // Buttons bypass playout, so rollback lead is half-RTT + buttonAge (no double-counted playout delay).
    const ahead = mode === G.COOP_BODY_ROLLBACK ? Math.max(0, Math.min(16, Math.round(this.rttFrames / 2) + this.buttonAge)) : 0;
    const targetSeq = latestSeq + ahead;
    const buttons = new Uint16Array(G.COOP_INPUT_HIST);
    let confirmedMask = 0;
    const lastHeld = this.partnerButtons[latestSeq & (G.COOP_INPUT_HIST - 1)];
    const start = Math.max(1, targetSeq - (G.COOP_INPUT_HIST - 1));
    for (let s = start; s <= targetSeq; s++) {
      const slot = s & (G.COOP_INPUT_HIST - 1);
      if (s <= latestSeq && this.partnerButtonSeq[slot] === s) {
        buttons[slot] = this.partnerButtons[slot];
        confirmedMask = (confirmedMask | (1 << slot)) >>> 0;
      } else {
        buttons[slot] = lastHeld;
      }
    }
    this.mailbox.writePartnerInput(authSeq, latestSeq, targetSeq, buttons, confirmedMask, mode);
  }

  /** Each frame: the partner drawn where the prediction puts them (fallback when partner body is off). */
  private predictFrame(): void {
    if (this.activeBodyMode() !== G.COOP_BODY_OFF || !this.predict || !this.link?.open) return;
    const m = this.partnerMotion();
    if (!m) return;
    const p = this.prediction.frame(m, this.lead());
    this.mailbox.writePartnerPosition(Math.max(0, Math.min(0xffff, p.x)), Math.max(0, Math.min(0xffff, p.y)));
  }

  /** Players in this adventure now: this one, and a partner heard from in the last ten
   *  seconds (SOTN Co-op D213), so enemy health follows a partner arriving and leaving. */
  players(): number {
    return this.link?.open && this.partnerAge < 600 ? 2 : 1;
  }

  /** Whether this game is in play (not paused, not between rooms). */
  private playing(): boolean {
    return this.game.read16(gMainGameMode) === G.GM_INGAME && this.game.read8(G.gSubGameMode1) === G.SUB_GAME_MODE_PLAYING;
  }

  /** This player's own presence, decoded (for the finder and tests). */

  self(): Presence {
    return this.mailbox.presence(this.mailbox.readSelf());
  }
}

/** A ping: its kind, when it was sent (ms), and this game's frame then. */
const PING_SIZE = 13;

export const AREA_NAMES = ["Brinstar", "Kraid", "Norfair", "Ridley", "Tourian", "Crateria", "Chozodia"];
