// Death with a partner (D38, as sotn-coop's D24; module/revive.c does it in the game).
//
// - No Game Over while your partner stands: when your death has played out, you get up
//   beside them, with full energy.
// - Except in a boss fight: while your partner fights a boss, you stay down, and they
//   have to clutch it. When the boss is dead (or the fight is otherwise over), you get up
//   beside them.
// - Both down: it's over, the game's own Game Over in each game. (Each goes back to its
//   own last save until joint saves come with M3.)
// - "Revive at partner" off: you stay down until your partner falls too.
// - Alone, or a partner unheard for ten seconds: the game's own Game Over.
import type { Presence } from "./mailbox.ts";
import * as G from "../generated/game.ts";

/** A partner unheard for this long (frames) isn't waited for. */
export const SILENCE = 10 * 60;

export interface DeathNow {
  me: Presence;
  /** The partner's latest presence, while linked and heard from (null if not). */
  partner: Presence | null;
  /** Frames since the partner was last heard. */
  partnerAge: number;
  /** The "Revive at partner" rule. */
  revive: boolean;
  /** False when cleanly unlinked (drops stale `last` immediately). */
  linked?: boolean;
}

export class Revive {
  notes: string[] = [];
  /** For tests: times this game got up beside the partner, and the last decision. */
  stats = { revived: 0, decision: G.COOP_DEATH_GAME_OVER as number };
  name = "your partner";
  private last: Presence | null = null;
  private down = false;
  private told = "";
  private partnerWasDown = false;

  newLink(): void {
    this.last = null;
    this.down = false;
    this.told = "";
    this.partnerWasDown = false;
  }

  /** Each frame: what the module does at the end of this game's death (COOP_DEATH_*). */
  step(now: DeathNow): number {
    if (now.linked === false) this.last = null;
    if (now.partner) this.last = now.partner;
    const p = now.partner ?? (now.partnerAge < SILENCE ? this.last : null);
    this.watchPartner(now.me, p);
    const d = this.decide(now.me, p, now.revive);
    // Up again after a revive (a Game Over leaves play: the module stops writing).
    if (!now.me.dying && this.down && this.stats.decision === G.COOP_DEATH_REVIVE) {
      this.stats.revived++;
      this.notes.push(`Back on your feet beside ${this.name}.`);
    }
    this.down = now.me.dying;
    if (!this.down) this.told = "";
    this.stats.decision = d;
    return d;
  }

  private decide(me: Presence, p: Presence | null, revive: boolean): number {
    if (!me.dying) return G.COOP_DEATH_GAME_OVER;
    if (!p) return this.say(G.COOP_DEATH_GAME_OVER, "");
    if (p.dying) return this.say(G.COOP_DEATH_GAME_OVER, "You're both down.");
    if (!revive) return this.say(G.COOP_DEATH_HOLD, `You're down: if ${this.name} falls too, it's over.`);
    if (p.boss) return this.say(G.COOP_DEATH_HOLD, `You're down: ${this.name} has to finish the boss.`);
    if (!me.fallen || !p.valid) return G.COOP_DEATH_HOLD;
    return G.COOP_DEATH_REVIVE;
  }

  /** The other side: your partner went down in a boss fight. */
  private watchPartner(me: Presence, p: Presence | null): void {
    const down = !!p?.dying;
    if (down && !this.partnerWasDown && !me.dying && me.boss) this.notes.push(`${cap(this.name)} is down: it's up to you!`);
    this.partnerWasDown = down;
  }

  /** Each thing once while down. */
  private say(d: number, note: string): number {
    if (note && note !== this.told) {
      this.told = note;
      this.notes.push(note);
    }
    return d;
  }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
