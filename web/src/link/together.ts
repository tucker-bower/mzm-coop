// Bosses fought together, scenes seen together (D35, docs/design/together.md).
//
// - Entering a room with a living boss brings the partner: their host warps them to the
//   door you came in by, and your game holds (isn't run) until they're in the room.
// - A story scene that starts on the way into a room (Kraid rising, the elevator scenes,
//   Mecha Ridley) brings the partner the same way, into the same scene: the warp plays it
//   on the way. Scenes that start in a room you're both in (a statue opening, Ridley
//   rising) start in each game by itself; whoever starts first waits for the other.
// - When a shared scene ends, whoever finishes first waits for the other, so you both
//   get control back on the same frame.
//
// A partner who is busy (in their own boss fight or scene) says no, and you play on.
// Every wait has a time limit: a partner who never comes doesn't stop your game.
import type { Mailbox, Presence } from "./mailbox.ts";
import * as G from "../generated/game.ts";

export interface PullMsg {
  t: "pull";
  /** Where to: area, door (the one we came in by), and the scene to play on the way (0: none). */
  a: [number, number, number];
}
export interface PulledMsg {
  t: "pulled";
  ok: boolean;
}
export type TogetherMsg = PullMsg | PulledMsg;

/** Scenes that start on the way into a room: the warp plays them on the way. */
export const ON_THE_WAY = new Set<number>([
  G.CUTSCENE_KRAID_RISING, G.CUTSCENE_MOTHER_BRAIN_CLOSE_UP, G.CUTSCENE_RIDLEY_IN_SPACE,
  G.CUTSCENE_RIDLEY_LANDING, G.CUTSCENE_ENTER_TOURIAN, G.CUTSCENE_BEFORE_RUINS_TEST,
  G.CUTSCENE_MECHA_RIDLEY_SEES_SAMUS,
]);
/** Scenes that start in a room, in each game by itself. */
const IN_ROOM = new Set<number>([
  G.CUTSCENE_STATUE_OPENING, G.CUTSCENE_RIDLEY_SPAWNING, G.CUTSCENE_GETTING_FULLY_POWERED,
]);
/** The rest are one player's own: the intro and the ending's. */
export const sharedScene = (s: number) => ON_THE_WAY.has(s) || IN_ROOM.has(s);

/** Frames (at 60 a second). */
export const WAIT = {
  /** For the partner's answer to a pull: they may be mid-door, so it waits for their play. */
  answer: 5 * 60,
  /** For them to arrive once they said yes. */
  arrive: 15 * 60,
  /** For their game to start a scene that starts in the room. */
  inRoom: 5 * 60,
  /** At a scene's end, for theirs to end. */
  end: 10 * 60,
} as const;

type Why = "pull" | "start" | "end";

/** What this game is waiting for, while it's held. */
interface Hold {
  why: Why;
  /** The scene it's about (0: a boss room). */
  scene: number;
  until: number;
}

/** What the host knows this frame. */
export interface Now {
  /** This game's scene (gCurrentCutscene), 0 if none. */
  scene: number;
  me: Presence;
  /** The partner, while linked and heard from. */
  partner: Presence | null;
  partnerScene: number;
  /** Where this game came in: gCurrentArea and gLastDoorUsed. */
  area: number;
  door: number;
}

export class Together {
  hold: Hold | null = null;
  send: (m: TogetherMsg) => void = () => {};
  notes: string[] = [];
  /** Pulls made and taken, for tests. */
  stats = { pulls: 0, pulled: 0, refused: 0 };
  private t = 0;
  private gotAnswer = false;
  private lastScene = 0;
  /** The shared scene this game is in, once the partner was seen in it too. */
  private shared = 0;
  private roomKey = -1;
  /** A pull waiting for this game to be in play. */
  private pending: { a: PullMsg["a"]; since: number } | null = null;
  /** The scene a pull brought us into: we don't pull the puller back into it. */
  private following = 0;

  get held(): boolean {
    return this.hold !== null;
  }

  newLink(): void {
    this.hold = null;
    this.gotAnswer = false;
    this.pending = null;
    this.shared = 0;
    this.following = 0;
  }

  receive(m: TogetherMsg): void {
    if (m.t === "pull") this.pending = { a: m.a, since: this.t };
    else if (this.hold?.why === "pull") {
      if (m.ok) {
        if (!this.gotAnswer) {
          this.gotAnswer = true;
          this.hold.until = this.t + WAIT.arrive;
        }
      } else {
        this.hold = null;
        this.gotAnswer = false;
        this.notes.push("Your partner is busy: on you go alone.");
      }
    }
  }

  /** Each frame, held or not. `ran`: the game ran this frame (it isn't while held). */
  step(now: Now, mailbox: Mailbox, ran: boolean): void {
    this.t++;
    if (this.hold) this.release(now);
    if (ran) this.watch(now);
    this.answer(now, mailbox);
  }

  /** Lets the game go when what it waits for has come, or its time is up. */
  private release(now: Now): void {
    const h = this.hold!;
    const p = now.partner;
    let done = this.t >= h.until || !p;
    if (h.why === "pull") done ||= !!p && p.dying; // partner fell during pull: release at once (#17)
    if (h.why === "pull" && h.scene === 0) done ||= !!p && p.valid && p.area === now.me.area && p.room === now.me.room;
    if (h.why === "pull" || h.why === "start") done ||= now.partnerScene === h.scene && h.scene !== 0;
    if (h.why === "end") done ||= now.partnerScene !== h.scene;
    if (h.scene !== 0 && now.partnerScene === h.scene) this.shared = h.scene;
    if (done) this.hold = null;
  }

  /** After a frame this game ran: did it start or end a scene, or come into a boss room? */
  private watch(now: Now): void {
    const { scene, me, partner } = now;
    if (scene !== this.lastScene) {
      const ended = this.lastScene;
      this.lastScene = scene;
      if (scene !== 0 && sharedScene(scene)) this.sceneStarted(now);
      if (scene === 0 && ended !== 0) {
        if (this.shared === ended && now.partnerScene === ended) this.wait("end", ended, WAIT.end);
        this.shared = 0;
        this.following = 0;
      }
    }
    if (scene !== 0 && now.partnerScene === scene && sharedScene(scene)) this.shared = scene;
    // A boss room: on the first frame of play in it.
    // (Frames out of play, such as the pause screen, don't count as leaving.)
    const key = (me.area << 8) | me.room;
    if (!me.valid || key === this.roomKey) return;
    this.roomKey = key;
    if (!me.boss || !partner || partner.dying || this.hold) return;
    if (partner.area === me.area && partner.room === me.room) return;
    this.pull([now.area, now.door, 0]);
  }

  private sceneStarted(now: Now): void {
    const { scene, partner } = now;
    if (now.partnerScene === scene || this.following === scene || !partner) return;
    if (ON_THE_WAY.has(scene)) this.pull([now.area, now.door, scene]);
    else if (partner.area === now.me.area && partner.room === now.me.room) this.wait("start", scene, WAIT.inRoom);
  }

  private pull(a: PullMsg["a"]): void {
    this.gotAnswer = false;
    this.stats.pulls++;
    this.send({ t: "pull", a });
    this.wait("pull", a[2], WAIT.answer);
  }

  private wait(why: Why, scene: number, frames: number): void {
    this.hold = { why, scene, until: this.t + frames };
  }

  /** The partner's pull: go, once in play, unless busy with our own boss or scene. */
  private answer(now: Now, mailbox: Mailbox): void {
    const p = this.pending;
    if (!p) return;
    const busy = this.hold !== null || now.me.dying || (now.me.valid && now.me.boss) || (now.scene !== 0 && now.scene !== p.a[2]);
    if (busy || this.t - p.since > WAIT.answer) {
      this.pending = null;
      this.stats.refused++;
      this.send({ t: "pulled", ok: false });
      return;
    }
    if (p.a[2] !== 0 && now.scene === p.a[2]) {
      this.pending = null; // we started it too, at the same time
      this.send({ t: "pulled", ok: true });
      return;
    }
    if (!now.me.valid) return; // mid-door, or paused: when play comes back
    this.pending = null;
    this.stats.pulled++;
    this.following = p.a[2];
    mailbox.command(G.COOP_CMD_WARP, p.a[0], 0xff, p.a[1], p.a[2]);
    this.send({ t: "pulled", ok: true });
    this.notes.push(p.a[2] ? "Your partner found something: you're going with them." : "Your partner found a boss: you're going in together.");
  }
}
