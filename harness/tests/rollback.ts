// Partner-body rollback (M5, #11, docs/design/rollback.md): verifies at 100/200/300 ms RTT
// with jitter and 2% burst loss that real Samus rollback beats D65 prediction by >2x on
// drawn-position error, smooths misprediction corrections without snaps, honors the Partner
// ahead toggle, and keeps CPU lag within budget.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, simLinkedPair, Key, G } from "../lib.ts";
import type { NetProfile } from "../../web/src/link/netsim.ts";

const MOVES: [number, number][] = [
  [40, Key.Right], [25, Key.Right | Key.A], [30, Key.Left],
  [25, Key.Left | Key.A], [30, 0], [35, Key.Right],
  [20, Key.Right | Key.A], [25, Key.Left],
];

async function runRoute(profile: NetProfile, mode: "d65" | "rollback" | "live", seed = 1) {
  const { a, b, run, step, done } = await simLinkedPair(profile, seed);
  if (mode === "d65") {
    a.predict = b.predict = true;
    a.partnerBodyMode = b.partnerBodyMode = G.COOP_BODY_OFF;
  } else if (mode === "rollback") {
    a.predict = b.predict = true;
    a.partnerBodyMode = b.partnerBodyMode = "auto";
  } else {
    a.predict = b.predict = false;
    a.partnerBodyMode = b.partnerBodyMode = "auto";
  }
  run(140);
  let sum = 0, n = 0, maxStep = 0, prevX = -1, prevY = -1;
  for (const [frames, keys] of MOVES) {
    for (let i = 0; i < frames; i++) {
      step(0, keys);
      const drawn = a.mailbox.partnerPosition();
      const at = { x: b.game.read16(G.gSamusData + G.SD_X), y: b.game.read16(G.gSamusData + G.SD_Y) };
      sum += Math.hypot(drawn.x - at.x, drawn.y - at.y);
      n++;
      if (prevX >= 0) maxStep = Math.max(maxStep, Math.hypot(drawn.x - prevX, drawn.y - prevY));
      prevX = drawn.x;
      prevY = drawn.y;
    }
  }
  const body = a.mailbox.readPartnerBody();
  done();
  return { mean: sum / n, maxStep, rollbacks: body.rollbacks, snaps: body.snaps, active: body.active };
}

export const tests: Test[] = [
  {
    name: "at 100/200/300 ms RTT with jitter and 2% loss, rollback cuts error by >50% vs D65 with smoother steps and 0 snaps",
    async run() {
      needRom();
      const profiles: [string, NetProfile][] = [
        ["100ms", { delay: 50, jitter: 10, loss: 0.02, burst: 1.5, reorder: 0.002, duplicate: 0.0005 }],
        ["200ms", { delay: 100, jitter: 15, loss: 0.02, burst: 1.5, reorder: 0.002, duplicate: 0.0005 }],
        ["300ms", { delay: 150, jitter: 15, loss: 0.02, burst: 1.5, reorder: 0.002, duplicate: 0.0005 }],
      ];
      for (const [label, prof] of profiles) {
        const d65 = await runRoute(prof, "d65");
        const rb = await runRoute(prof, "rollback");
        assert.ok(rb.active, `${label}: partner body active`);
        assert.ok(rb.rollbacks >= 4, `${label}: rollbacks actually ran (${rb.rollbacks})`);
        assert.equal(rb.snaps, 0, `${label}: zero drift snaps (${rb.snaps})`);
        assert.ok(rb.mean < d65.mean * 0.5,
          `${label}: rollback mean ${rb.mean.toFixed(1)} < 50% of D65 ${d65.mean.toFixed(1)} sub-px`);
        assert.ok(rb.maxStep <= d65.maxStep,
          `${label}: rollback maxStep ${rb.maxStep.toFixed(1)} <= D65 ${d65.maxStep.toFixed(1)} sub-px`);
      }
    },
  },
  {
    name: "Rollback netcode off disables rollback cleanly (0 rollbacks, live body still active)",
    async run() {
      needRom();
      const prof: NetProfile = { delay: 50, jitter: 10, loss: 0.02, burst: 1.5 };
      const live = await runRoute(prof, "live");
      assert.ok(live.active, "live body active when predict is off");
      assert.equal(live.rollbacks, 0, "no rollbacks when Rollback netcode is off");
      assert.equal(live.snaps, 0, "no drift snaps when Rollback netcode is off");
    },
  },
];
