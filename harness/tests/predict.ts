// Seeing the partner where they are by now (D65, issue #3): over a slow link, the partner
// is run ahead from their last presence by the game's own movement.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, Key, G } from "../lib.ts";

/** B runs and jumps about while A stands; how far, on average, A draws B from where B is. */
async function drawnError(predict: boolean, delay: number) {
  const { a, b, run, step, done } = await linkedPair(undefined, undefined, delay);
  a.predict = b.predict = predict;
  a.partnerBodyMode = b.partnerBodyMode = G.COOP_BODY_OFF; // exercises the D65 prediction fallback directly
  run(130); // a few pings, for the round trip
  const moves: [number, number][] = [[40, Key.Right], [25, Key.Right | Key.A], [30, Key.Left], [20, Key.Left | Key.A], [30, 0], [30, Key.Right]];
  let sum = 0, n = 0, max = 0;
  for (const [frames, keys] of moves) {
    for (let i = 0; i < frames; i++) {
      step(0, keys);
      const drawn = a.mailbox.partnerPosition(), at = b.self();
      if (predict && a.partnerPresence) {
        const auth = a.mailbox.partnerAuthoritativePosition();
        assert.equal(auth.x, a.partnerPresence.x, "prediction must not mutate authoritative partner.data.x (#41)");
        assert.equal(auth.y, a.partnerPresence.y, "prediction must not mutate authoritative partner.data.y (#41)");
      }
      const err = Math.hypot(drawn.x - at.x, drawn.y - at.y);
      sum += err;
      n++;
      max = Math.max(max, err);
    }
  }
  const out = { mean: sum / n, max, rttFrames: a.rttFrames, stats: { ...a.prediction.stats } };
  done();
  return out;
}

export const tests: Test[] = [
  {
    name: "predict: over a slow link the partner is drawn nearer where they are, and the round trip is counted in frames",
    async run() {
      needRom();
      const off = await drawnError(false, 6);
      const on = await drawnError(true, 6);
      assert.ok(on.rttFrames >= 12 && on.rttFrames <= 18, `round trip ${on.rttFrames} frames for 6 each way`);
      assert.ok(on.stats.eased > 100, `arrivals eased: ${JSON.stringify(on.stats)}`);
      assert.ok(on.mean < off.mean * 0.6, `mean error ${on.mean.toFixed(1)} predicted vs ${off.mean.toFixed(1)} not (sub-pixels)`);
    },
  },
  {
    name: "predict: with no delay, the partner is drawn where they are, as before",
    async run() {
      needRom();
      const on = await drawnError(true, 0);
      const off = await drawnError(false, 0);
      assert.ok(on.mean <= off.mean + 2, `mean ${on.mean.toFixed(1)} vs ${off.mean.toFixed(1)}`);
    },
  },
];
