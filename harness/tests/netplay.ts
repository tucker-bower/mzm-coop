// Netplay test suite (#13): measures partner lag, drawn-position error, smoothing, shared
// enemy convergence, and hitch recovery across simulated internet profiles (lan, country,
// playtest, wifi). Establishes quantitative baselines for partner-body rollback (#11).
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, simLinkedPair, warp, sprites, placeSamus, G, Key, type Game } from "../lib.ts";
import type { ProfileName } from "../../web/src/link/netsim.ts";

interface NetMetrics {
  meanErr: number;
  p95Err: number;
  maxStep: number;
  meanLag: number;
  p95Lag: number;
  playoutMs: number;
  rttFrames: number;
}

const pct = (arr: number[], q: number) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * q))];
};

/** B runs and jumps on a simulated connection; measures A's partner lag and drawn error. */
async function measureProfile(profile: ProfileName, predict: boolean, usePlayout: boolean, seed = 1): Promise<NetMetrics> {
  const { a, b, run, step, done } = await simLinkedPair(profile, seed);
  a.predict = b.predict = predict;
  a.usePlayout = b.usePlayout = usePlayout;
  run(140); // settle pings and playout baseline
  const moves: [number, number][] = [
    [40, Key.Right], [25, Key.Right | Key.A], [30, Key.Left],
    [25, Key.Left | Key.A], [30, 0], [35, Key.Right],
  ];
  const errs: number[] = [];
  const lags: number[] = [];
  let prevX = -1, prevY = -1, maxStep = 0;
  for (const [frames, keys] of moves) {
    for (let i = 0; i < frames; i++) {
      step(0, keys);
      const drawn = a.mailbox.partnerPosition(), at = b.self();
      errs.push(Math.hypot(drawn.x - at.x, drawn.y - at.y));
      if (a.playedPartnerSeq >= 0) lags.push(Math.max(0, b.presenceSeqOut - a.playedPartnerSeq));
      if (prevX >= 0) maxStep = Math.max(maxStep, Math.hypot(drawn.x - prevX, drawn.y - prevY));
      prevX = drawn.x;
      prevY = drawn.y;
    }
  }
  const out: NetMetrics = {
    meanErr: errs.reduce((s, v) => s + v, 0) / errs.length,
    p95Err: pct(errs, 0.95),
    maxStep,
    meanLag: lags.reduce((s, v) => s + v, 0) / Math.max(1, lags.length),
    p95Lag: pct(lags, 0.95),
    playoutMs: a.playout.delay * 1000,
    rttFrames: a.rttFrames,
  };
  done();
  return out;
}

const ROOM = { area: 0, room: 4 };
const SKREE = 0x1f;
const skree = (g: Game, x: number) => sprites(g).find((s) => s.id === SKREE && !s.secondary && Math.abs(s.x - x) < 3);
const fireUp = (f: number) => Key.Up | (f % 8 < 2 ? Key.B : 0);

export const tests: Test[] = [
  {
    name: "partner lag and drawn error across lan, country, playtest, and wifi (prediction helps)",
    async run() {
      needRom();
      const lan = await measureProfile("lan", true, true);
      const countryOff = await measureProfile("country", false, true);
      const countryOn = await measureProfile("country", true, true);
      const playtestOff = await measureProfile("playtest", false, true);
      const playtestOn = await measureProfile("playtest", true, true);
      const wifiOn = await measureProfile("wifi", true, true);

      // LAN: near-zero lag and error.
      assert.ok(lan.meanLag <= 2.5, `lan meanLag ${lan.meanLag.toFixed(1)} frames`);
      assert.ok(lan.meanErr <= 20, `lan meanErr ${lan.meanErr.toFixed(1)} sub-px`);

      // Country (60 ms RTT + jitter + 0.5% loss): prediction cuts drawn error significantly.
      assert.ok(countryOn.meanErr < countryOff.meanErr * 0.75,
        `country pred ${countryOn.meanErr.toFixed(1)} vs raw ${countryOff.meanErr.toFixed(1)} sub-px`);
      assert.ok(countryOn.meanLag <= 6, `country meanLag ${countryOn.meanLag.toFixed(1)} frames`);

      // Playtest (real-world profile with occasional Wi-Fi spikes): prediction still beats raw.
      assert.ok(playtestOn.meanErr < playtestOff.meanErr * 0.85,
        `playtest pred ${playtestOn.meanErr.toFixed(1)} vs raw ${playtestOff.meanErr.toFixed(1)} sub-px`);
      assert.ok(playtestOn.playoutMs <= 100.5, `playout capped at 100 ms (${playtestOn.playoutMs.toFixed(1)} ms)`);

      // Bad Wi-Fi (3% burst loss + 150 ms spikes): stays bounded and playable without wild teleports.
      assert.ok(wifiOn.meanLag <= 12, `wifi meanLag ${wifiOn.meanLag.toFixed(1)} frames`);
      assert.ok(wifiOn.meanErr < 140, `wifi meanErr ${wifiOn.meanErr.toFixed(1)} sub-px`);
    },
  },
  {
    name: "shared enemy kill converges under playtest and bad wifi connections",
    async run() {
      needRom();
      for (const prof of ["playtest", "wifi"] as ProfileName[]) {
        const p = await simLinkedPair(prof, 5);
        const { a, b } = p;
        warp(a.game, ROOM.area, ROOM.room, 0xff, () => p.step());
        p.run(70);
        warp(b.game, ROOM.area, ROOM.room, 0xff, () => p.step());
        p.run(30);
        assert.equal(a.enemies.role, G.COOP_ROLE_AUTHORITY, `${prof}: A authority`);
        assert.equal(b.enemies.role, G.COOP_ROLE_GUEST, `${prof}: B guest`);
        for (const h of [a, b]) placeSamus(h.game, 39);
        const slot = skree(a.game, 39)!.slot;
        for (let f = 0; f < 160; f++) p.step(Key.Up, fireUp(f));
        p.run(30);
        const inA = sprites(a.game).find((s) => s.slot === slot);
        const inB = sprites(b.game).find((s) => s.slot === slot);
        assert.ok(!inA || inA.id !== SKREE, `${prof}: Skree dead on authority`);
        assert.ok(!inB || inB.id !== SKREE, `${prof}: Skree dead on guest`);
        p.done();
      }
    },
  },
  {
    name: "partner tab hitch (30 frames) rebases playout cleanly and reconverges",
    async run() {
      needRom();
      const p = await simLinkedPair("playtest", 11);
      const { a, b } = p;
      p.run(120);
      // B moves right, then stalls for 30 frames (0.5 s tab hitch), then moves again.
      p.run(30, 0, Key.Right);
      for (let i = 0; i < 30; i++) p.stepA(0);
      p.run(30, 0, Key.Left);
      p.run(40, 0, 0);
      assert.ok(a.link?.open && b.link?.open, "link stayed open across hitch");
      const drawn = a.mailbox.partnerPosition(), at = b.self();
      const err = Math.hypot(drawn.x - at.x, drawn.y - at.y);
      assert.ok(err < 24, `reconverged after hitch (err ${err.toFixed(1)} sub-px)`);
      assert.ok(a.playout.delay * 1000 <= 100.5, `playout delay recovered (${(a.playout.delay * 1000).toFixed(1)} ms)`);
      p.done();
    },
  },
  {
    name: "guest shared enemy extrapolation (#12): at 200 ms RTT, diving Skree is drawn nearer authority and guest shot kills it",
    async run() {
      needRom();
      const prof = { delay: 100, jitter: 5, loss: 0.005, burst: 1.0 };
      const measureDive = async (predict: boolean) => {
        const p = await simLinkedPair(prof, 3);
        const { a, b } = p;
        a.predict = b.predict = predict;
        warp(a.game, ROOM.area, ROOM.room, 0xff, () => p.step());
        p.run(130); // establish RTT (~12 frames)
        warp(b.game, ROOM.area, ROOM.room, 0xff, () => p.step());
        p.run(30);
        const slot = skree(a.game, 39)!.slot;
        // Trigger the Skree dive on authority A; measure Y error on guest B while diving.
        placeSamus(a.game, 39);
        let sumErr = 0, samples = 0;
        for (let f = 0; f < 35; f++) {
          p.step();
          const sa = sprites(a.game).find((s) => s.slot === slot);
          const sb = sprites(b.game).find((s) => s.slot === slot);
          if (sa && sb && sa.y > 3.1 && sa.y < 8.5) {
            sumErr += Math.abs(sa.y - sb.y) * 64; // sub-pixels
            samples++;
          }
        }
        p.done();
        return { meanSubPx: samples ? sumErr / samples : 999, samples };
      };
      const raw = await measureDive(false);
      const ext = await measureDive(true);
      assert.ok(ext.samples >= 8, `sampled dive (${ext.samples} frames)`);
      assert.ok(ext.meanSubPx < raw.meanSubPx * 0.7,
        `extrapolated Skree error ${ext.meanSubPx.toFixed(1)} < 70% of raw ${raw.meanSubPx.toFixed(1)} sub-px`);

      // Hit registration at 200 ms RTT: guest shoots the Skree where it appears and kills it in both games.
      const p = await simLinkedPair(prof, 7);
      const { a, b } = p;
      warp(a.game, ROOM.area, ROOM.room, 0xff, () => p.step());
      p.run(130);
      warp(b.game, ROOM.area, ROOM.room, 0xff, () => p.step());
      p.run(30);
      for (const h of [a, b]) placeSamus(h.game, 39);
      const slot = skree(a.game, 39)!.slot;
      for (let f = 0; f < 160; f++) p.step(Key.Up, fireUp(f));
      p.run(40);
      const inA = sprites(a.game).find((s) => s.slot === slot);
      const inB = sprites(b.game).find((s) => s.slot === slot);
      assert.ok(!inA || inA.id !== SKREE, "200ms RTT: Skree dead on authority");
      assert.ok(!inB || inB.id !== SKREE, "200ms RTT: Skree dead on guest");
      p.done();
    },
  },
];
