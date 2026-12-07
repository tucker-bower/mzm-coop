// Adaptive playout / jitter buffer for partner presence and snapshots (ported from SOTN
// Co-op's link/playout.py, issue #13). Smooths bunched/jittery arrivals into even 60 Hz
// playback while keeping buffer delay small (80th-percentile jitter, capped at 100 ms),
// rebasing cleanly when the network path shifts or the partner's tab hitches.
export const FPS = 60;
const WINDOW_S = 3.0;    // jitter measurement window
const REBASE_S = 0.3;    // if every recent offset sits >2 frames above base, rebase
const MAX_DELAY_S = 0.1; // never hold partner back more than 100 ms (6 frames)
const DECAY_S = 0.1;     // buffer delay decays by at most 100 ms/s
const JITTER_PCT = 0.8;  // 80th percentile of recent arrivals

export interface QueuedPresence {
  seq: number;
  roomAge: number;
  verdict: number;
  scene: number;
  raw: Uint8Array;
}

export class Playout {
  private offsets: { t: number; off: number }[] = [];
  private presQueue: QueuedPresence[] = [];
  private snapQueue: { seq: number; data: Uint8Array }[] = [];
  private lastT: number | null = null;
  private base: number | null = null;
  /** Current adaptive jitter buffer delay (seconds). */
  delay = 0;
  /** Minimum delay floor (seconds); raised briefly when packets go missing. */
  minDelay = 0;
  /** Newest sender presence seq played out. */
  played = -1;
  /** Newest sender snapshot seq played out. */
  snapPlayed = -1;
  /** Presences that arrived too late (after a newer frame was already played). */
  late = 0;

  reset(): void {
    this.offsets = [];
    this.presQueue = [];
    this.snapQueue = [];
    this.lastT = null;
    this.base = null;
    this.delay = 0;
    this.minDelay = 0;
    this.played = -1;
    this.snapPlayed = -1;
    this.late = 0;
  }

  get delayFrames(): number {
    return this.delay * FPS;
  }

  private noteArrival(nowSec: number, seq: number): void {
    const off = nowSec - seq / FPS;
    this.offsets.push({ t: nowSec, off });
    const cutoff = nowSec - WINDOW_S;
    while (this.offsets.length && this.offsets[0].t < cutoff) this.offsets.shift();
  }

  pushPresence(nowSec: number, p: QueuedPresence): void {
    this.noteArrival(nowSec, p.seq);
    if (p.seq <= this.played) {
      this.late++;
      return;
    }
    // Insert sorted by seq, deduplicating identical seqs.
    let i = this.presQueue.length;
    while (i > 0 && this.presQueue[i - 1].seq > p.seq) i--;
    if (i > 0 && this.presQueue[i - 1].seq === p.seq) {
      this.presQueue[i - 1] = p;
    } else {
      this.presQueue.splice(i, 0, p);
      if (this.presQueue.length > 64) this.presQueue.shift();
    }
  }

  pushSnapshot(nowSec: number, seq: number, data: Uint8Array): void {
    if (seq <= this.snapPlayed) return;
    let i = this.snapQueue.length;
    while (i > 0 && this.snapQueue[i - 1].seq > seq) i--;
    if (i > 0 && this.snapQueue[i - 1].seq === seq) {
      this.snapQueue[i - 1] = { seq, data };
    } else {
      this.snapQueue.splice(i, 0, { seq, data });
      if (this.snapQueue.length > 64) this.snapQueue.shift();
    }
  }

  private updateDelay(nowSec: number): number | null {
    if (!this.offsets.length) return null;
    const recentCut = nowSec - REBASE_S;
    let base = Infinity;
    let recentMin = Infinity;
    for (const o of this.offsets) {
      if (o.off < base) base = o.off;
      if (o.t >= recentCut && o.off < recentMin) recentMin = o.off;
    }
    if (recentMin < Infinity && recentMin - base > 2 / FPS) {
      // Path slowed down or partner hitched: rebase instead of treating the shift as jitter.
      while (this.offsets.length && this.offsets[0].t < recentCut) this.offsets.shift();
      base = recentMin;
    }
    const sorted = this.offsets.map((o) => o.off).sort((a, b) => a - b);
    const jitter = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * JITTER_PCT))] - base;
    const want = Math.min(MAX_DELAY_S, Math.max(this.minDelay, jitter));
    if (want >= this.delay) this.delay = want;
    else if (this.lastT !== null) this.delay = Math.max(want, this.delay - DECAY_S * Math.max(0, nowSec - this.lastT));
    this.lastT = nowSec;
    this.base = base;
    return base;
  }

  /** Returns the due presence and snapshot for `nowSec` (null when nothing new is due). */
  pop(nowSec: number): { presence: QueuedPresence | null; snap: Uint8Array | null } {
    const base = this.updateDelay(nowSec);
    if (base === null) return { presence: null, snap: null };
    const play = (nowSec - base - this.delay) * FPS + 1e-6;
    let presence: QueuedPresence | null = null;
    while (this.presQueue.length && this.presQueue[0].seq <= play) {
      presence = this.presQueue.shift()!;
      this.played = presence.seq;
    }
    let snap: Uint8Array | null = null;
    while (this.snapQueue.length && this.snapQueue[0].seq <= play) {
      const s = this.snapQueue.shift()!;
      snap = s.data;
      this.snapPlayed = s.seq;
    }
    return { presence, snap };
  }

  /** Estimated sender frame right now (for rollback #11): fastest path + one-way time. */
  partnerNow(nowSec: number, oneWaySec: number): number | null {
    if (this.base === null) return null;
    return (nowSec - this.base + oneWaySec) * FPS;
  }
}
