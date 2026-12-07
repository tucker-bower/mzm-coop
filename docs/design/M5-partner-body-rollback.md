# M5: The Partner as a Real Second Samus, with Rollback Online

**Status:** Done (v0.2.0 + #12, D68).

## Goal
Replace the static puppet sprite with a real second Samus driven by *Zero Mission*'s own physics, animation, and graphics pipeline, predicted locally from the partner's input stream and reconciled via rollback—so online play feels responsive up to real-world WAN latency (~60–120 ms RTT) without frame drops.

## Architecture & Feature Docs
- **Partner body simulation:** [`partner-body.md`](partner-body.md) — `module/partner_body.c` swaps `gSamusData` and related globals, executes MZM's `SamusUpdate()` + read-only tile collision + `SamusUpdateGraphicsOam()` inside `COOP_EXT_H_FREE` (zero GBA CPU cycles billed), and renders into extension VRAM/OAM (`extension-bank.md`, D49).
- **Input streaming & rollback:** [`rollback.md`](rollback.md) — `PRES` carries an 8-frame input trail; `module/partner_body.c` keeps a 32-frame ring buffer of partner states, rolls back and fast-forwards on misprediction, and converges smoothly.
- **Adaptive jitter buffer & network simulator:** `web/src/link/playout.ts` absorbs jitter without stalling local input; `harness/netsim.ts` exercises fixed delay, jitter, loss, bursts, and disconnects deterministically.
- **Guest enemy extrapolation (#12):** `module/enemies.c` and `module/bosses.c` advance enemy/boss snapshots forward by half-RTT on the guest so enemies don't appear behind the player's shots (toggleable as **Rollback netcode** in settings).

## Risks & Mitigations
- **CPU budget on GBA frame:** running two full Samus updates plus multi-frame rollbacks would drop frames on 16.78 MHz ARM7. Mitigated by `COOP_EXT_H_FREE` in our mGBA core (D49) and capping rollback depth at 32 frames.
- **Global state leakage during Samus swap:** partner physics must never mutate local timers, RNG, camera, or room clips. Mitigated by saving/restoring the exact swap set and running read-only collision probes, verified by determinism and rollback tests.
- **Strict NAT/firewalls:** WebRTC direct/STUN fails on symmetric NATs. Tracked separately as TURN relay (#14) without blocking M5.

## Acceptance Criteria
- [x] **Real MZM partner body:** partner Samus animates, morphs, shinesparks, screw-attacks, and aims via MZM's own `SamusUpdate()` and renders in extension OAM with zero local-player corruption (`harness/tests/partner_body.ts`).
- [x] **Rollback accuracy under latency:** with 2–8 frames of one-way delay and packet loss/jitter, partner body predicts ahead from inputs and snaps back to exact authority position within rollback window (`harness/tests/rollback.ts`).
- [x] **Network resilience:** deterministic `netsim` profiles (WAN latency, jitter, packet loss, bursts, mid-fight reconnect) stay synchronized without crashes or desyncs (`harness/tests/netplay.ts`).
- [x] **Guest enemy extrapolation:** under latency, guest shots connect cleanly against moving enemies and bosses with **Rollback netcode** enabled, and disabling it cleanly reverts to unextrapolated snapshots (`harness/tests/predict.ts`).
- [x] **Frame budget:** neither game drops below 60 fps during active boss fights with partner body + rollback enabled (`harness/tests/bosses.ts` — `neither game lags`).
