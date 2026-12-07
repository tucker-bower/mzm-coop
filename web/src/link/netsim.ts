// Simulated internet between two hosts (ported from SOTN Co-op's link/netsim.py, issue #13).
// Models base one-way delay, correlated queueing jitter, Gilbert-Elliott burst loss, Wi-Fi
// stalls/spikes, packet reordering, duplication, and scheduled outages. Deterministic from
// a seed; driven by virtual time (frames / 60) in tests and wall clock in the browser.
import { parseReliable, pump, type Link, type Reliable } from "./protocol.ts";

export interface NetProfile {
  /** Base one-way latency (ms). */
  delay: number;
  /** Mean extra queueing jitter (ms), right-skewed. */
  jitter: number;
  /** Overall fast-channel packet loss rate (0..1). */
  loss: number;
  /** Mean loss burst length in packets (Gilbert-Elliott). */
  burst?: number;
  /** Per-packet probability of a Wi-Fi-style stall. */
  spike?: number;
  /** Mean stall duration (ms). */
  spikeMs?: number;
  /** Per-packet probability of out-of-order detour. */
  reorder?: number;
  /** Per-packet probability of duplication. */
  duplicate?: number;
}

export const PROFILES = {
  lan:           { delay: 1,  jitter: 0.3, loss: 0.0,   burst: 1.0, spike: 0.0,   spikeMs: 0,   reorder: 0.0,   duplicate: 0.0 },
  city:          { delay: 10, jitter: 3,   loss: 0.001, burst: 1.0, spike: 0.0,   spikeMs: 0,   reorder: 0.001, duplicate: 0.0005 },
  country:       { delay: 30, jitter: 6,   loss: 0.005, burst: 1.0, spike: 0.0,   spikeMs: 0,   reorder: 0.002, duplicate: 0.0005 },
  transatlantic: { delay: 55, jitter: 10,  loss: 0.01,  burst: 1.5, spike: 0.0,   spikeMs: 0,   reorder: 0.002, duplicate: 0.0005 },
  wifi:          { delay: 15, jitter: 20,  loss: 0.03,  burst: 4.0, spike: 0.004, spikeMs: 150, reorder: 0.005, duplicate: 0.001 },
  cellular:      { delay: 45, jitter: 25,  loss: 0.02,  burst: 2.0, spike: 0.002, spikeMs: 250, reorder: 0.004, duplicate: 0.001 },
  playtest:      { delay: 30, jitter: 15,  loss: 0.005, burst: 2.0, spike: 0.002, spikeMs: 137, reorder: 0.002, duplicate: 0.0005 },
} as const satisfies Record<string, NetProfile>;

export type ProfileName = keyof typeof PROFILES;

/** Small deterministic PRNG (sfc32), matching web/src/rando/fill.ts. */
function makeRng(seed: number): () => number {
  let a = seed >>> 0, b = (seed ^ 0x9e3779b9) >>> 0, c = (seed * 0x85ebca6b) >>> 0, d = 1;
  const next = () => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = ((c << 21) | (c >>> 11)) + t | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 12; i++) next();
  return next;
}

/** Gamma(shape, scale) via Marsaglia-Tsang (shape >= 1). */
function gamma(rng: () => number, shape: number, scale: number): number {
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let u = 0, v = 0, x = 0;
    do {
      const u1 = Math.max(1e-12, rng()), u2 = rng();
      x = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    u = rng();
    if (u < 1 - 0.0331 * x * x * x * x || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) {
      return d * v * scale;
    }
  }
}

export interface DirStats {
  sent: number;
  lost: number;
  outage: number;
  reordered: number;
  duplicated: number;
}

/** One direction of a simulated link: computes arrival times (or loss) for each packet. */
export class Direction {
  private delayS: number;
  private jitterS: number;
  private spike: number;
  private spikeS: number;
  private reorder: number;
  private duplicate: number;
  private pBg: number;
  private pGb: number;
  private bad = false;
  private q = 0;
  private lastArrival = 0;
  private stallUntil = 0;
  private rng: () => number;
  outages: [number, number][] = [];
  stats: DirStats = { sent: 0, lost: 0, outage: 0, reordered: 0, duplicated: 0 };

  constructor(profile: NetProfile, seed = 1) {
    this.delayS = profile.delay / 1000;
    this.jitterS = profile.jitter / 1000;
    this.spike = profile.spike ?? 0;
    this.spikeS = (profile.spikeMs ?? 0) / 1000;
    this.reorder = profile.reorder ?? 0.002;
    this.duplicate = profile.duplicate ?? 0.0005;
    this.rng = makeRng(seed);
    const burst = Math.max(1, profile.burst ?? 1);
    const loss = profile.loss;
    this.pBg = 1 / burst;
    this.pGb = loss > 0 && loss < 1 ? (loss * this.pBg) / (1 - loss) : loss >= 1 ? 1 : 0;
  }

  /** Arrival times (s) for an unreliable packet sent at `sentAt` (s): [] if lost, 2 if duplicated. */
  fate(sentAt: number): number[] {
    this.stats.sent++;
    if (this.outages.some(([a, b]) => sentAt >= a && sentAt < b)) {
      this.stats.outage++;
      return [];
    }
    this.bad = this.bad ? this.rng() >= this.pBg : this.rng() < this.pGb;
    if (this.bad) {
      this.stats.lost++;
      return [];
    }
    let extra = 0;
    if (this.jitterS > 0) {
      this.q = 0.9 * this.q + 0.1 * gamma(this.rng, 2.0, (0.6 * this.jitterS) / 2);
      extra = this.q + gamma(this.rng, 1.5, (0.4 * this.jitterS) / 1.5);
    }
    let arrive = sentAt + this.delayS + extra;
    if (this.spike > 0 && this.rng() < this.spike) {
      this.stallUntil = Math.max(this.stallUntil, arrive + this.spikeS * (0.5 + this.rng()));
    }
    arrive = Math.max(arrive, this.stallUntil);
    if (this.reorder > 0 && this.rng() < this.reorder) {
      arrive += 0.005 + this.rng() * 0.025;
      this.stats.reordered++;
    } else {
      arrive = Math.max(arrive, this.lastArrival);
      this.lastArrival = arrive;
    }
    const out = [arrive];
    if (this.duplicate > 0 && this.rng() < this.duplicate) {
      out.push(arrive + this.rng() * 0.01);
      this.stats.duplicated++;
    }
    return out;
  }

  /** Ordered reliable delivery time (models SCTP retransmit on loss, never drops). */
  reliableArrive(sentAt: number, prevArrive: number): number {
    let t = sentAt;
    for (let tries = 0; tries < 20; tries++) {
      const f = this.fate(t);
      if (f.length) return Math.max(prevArrive, f[0]);
      // Retransmit after roughly one RTT.
      t += Math.max(0.05, this.delayS * 2 + this.jitterS);
    }
    return Math.max(prevArrive, t + this.delayS);
  }
}

const MAX_FAST = 2048;

export interface SimController {
  now: number;
  dirAB: Direction;
  dirBA: Direction;
  /** Advances virtual clock by `dtSec` (default 1/60 s) and delivers due messages. */
  step(dtSec?: number): void;
  /** Schedules a bidirectional outage starting at `startSec` for `durationSec`. */
  outage(startSec: number, durationSec: number): void;
}

/** Two in-memory links connected through a seeded simulated network (for tests & netplay benchmarks). */
export function simPair(profile: ProfileName | NetProfile, seed = 1): [Link, Link, SimController] {
  const prof = typeof profile === "string" ? PROFILES[profile] : profile;
  const dirAB = new Direction(prof, seed * 2 + 1);
  const dirBA = new Direction(prof, seed * 2 + 2);
  let now = 0;
  let seq = 0;
  type Ev = { at: number; seq: number; run: () => void };
  const queue: Ev[] = [];
  const push = (at: number, run: () => void) => queue.push({ at, seq: ++seq, run });
  let lastRelAB = 0, lastRelBA = 0;

  const make = (dir: Direction, isAB: boolean): Link & { peer?: Link } => {
    const link: Link & { peer?: Link } = {
      open: true,
      onReliable: () => {},
      onFast: () => {},
      onClose: () => {},
      sendReliable(m: Reliable) {
        if (!link.open || !link.peer?.open) return;
        const parsed = parseReliable(JSON.stringify(m));
        if (!parsed) return;
        const at = dir.reliableArrive(now, isAB ? lastRelAB : lastRelBA);
        if (isAB) lastRelAB = at; else lastRelBA = at;
        push(at, () => { if (link.peer?.open) link.peer.onReliable(parsed); });
      },
      sendFast(d: Uint8Array) {
        if (!link.open || !link.peer?.open || d.byteLength > MAX_FAST) return;
        const copy = d.slice();
        for (const at of dir.fate(now)) {
          push(at, () => { if (link.peer?.open) link.peer.onFast(copy.slice()); });
        }
      },
      close(reason = "closed") {
        if (!link.open) return;
        (link as { open: boolean }).open = false;
        const p = link.peer;
        if (p?.open) {
          (p as { open: boolean }).open = false;
          push(now + prof.delay / 1000, () => p.onClose(reason));
        }
      },
    };
    return link;
  };
  const a = make(dirAB, true);
  const b = make(dirBA, false);
  a.peer = b;
  b.peer = a;

  const ctrl: SimController = {
    get now() { return now; },
    set now(v: number) { now = v; },
    dirAB,
    dirBA,
    step(dtSec = 1 / 60) {
      now += dtSec;
      queue.sort((x, y) => x.at - y.at || x.seq - y.seq);
      while (queue.length && queue[0].at <= now + 1e-9) {
        queue.shift()!.run();
      }
    },
    outage(startSec: number, durationSec: number) {
      dirAB.outages.push([startSec, startSec + durationSec]);
      dirBA.outages.push([startSec, startSec + durationSec]);
    },
  };
  return [a, b, ctrl];
}

/** Wraps a real Link in the browser to simulate a bad connection live (for debug/playtesting at home). */
export function wrapLink(inner: Link, profile: ProfileName | NetProfile, seed = 1): Link {
  const prof = typeof profile === "string" ? PROFILES[profile] : profile;
  const dirIn = new Direction(prof, seed * 2 + 1);
  const dirOut = new Direction(prof, seed * 2 + 2);
  let lastRelIn = 0, lastRelOut = 0;
  const nowSec = () => performance.now() / 1000;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const after = (atSec: number, fn: () => void) => {
    const ms = Math.max(0, Math.round((atSec - nowSec()) * 1000));
    const t = setTimeout(() => { timers.delete(t); fn(); }, ms);
    timers.add(t);
  };
  const wrapped: Link & { pump?: () => void } = {
    get open() { return inner.open; },
    onReliable: () => {},
    onFast: () => {},
    onClose: () => {},
    pump() { pump(inner); },
    sendReliable(m) {
      const t = nowSec();
      lastRelOut = dirOut.reliableArrive(t, lastRelOut);
      after(lastRelOut, () => { if (inner.open) inner.sendReliable(m); });
    },
    sendFast(d) {
      const copy = d.slice();
      for (const at of dirOut.fate(nowSec())) after(at, () => { if (inner.open) inner.sendFast(copy); });
    },
    close(reason) {
      for (const t of timers) clearTimeout(t);
      timers.clear();
      inner.close(reason);
    },
  };
  inner.onReliable = (m) => {
    const t = nowSec();
    lastRelIn = dirIn.reliableArrive(t, lastRelIn);
    after(lastRelIn, () => wrapped.onReliable(m));
  };
  inner.onFast = (d) => {
    const copy = d.slice();
    for (const at of dirIn.fate(nowSec())) after(at, () => wrapped.onFast(copy));
  };
  inner.onClose = (r) => {
    for (const t of timers) clearTimeout(t);
    timers.clear();
    wrapped.onClose(r);
  };
  return wrapped;
}
