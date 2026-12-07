# Design: Rollback for the Partner's Body (M5, #11)

## Goal

Eliminate visible partner lag and D65 wall/landing extrapolation artifacts over high-latency, jittery, and lossy internet connections (60–300 ms RTT, 2–3% burst loss, Wi-Fi spikes) by running the partner's real second Samus body (#10) ahead to the partner's estimated current frame and rolling back cleanly whenever newly arrived button inputs differ from predicted ones.

## Architecture (Option A: Partner-Body Rollback)

Instead of full-emulator savestate rollback (`mzc_save_state` is ~915 KB and rewinds both players, enemies, and mailbox rings), we adapt SOTN Co-op's D226–D227 partner-body rollback directly onto MZM's isolated Samus body (`module/partner_body.c`):

1. **Redundant Button Stream (`Fast.PRES` tail):**
   - Every `PRES` packet appends the last 8 frames of the sender's GBA keypad mask (`u16 buttons[8]`, 16 bytes, newest first).
   - Buttons are ingested immediately on packet arrival (bypassing the `Playout` jitter buffer) into a 32-entry ring (`COOP_INPUT_HIST = 32`, `u32 confirmedMask`), covering > 500 ms of combined playout, jitter, and rollback depth without wrap collisions.
2. **Lookahead Target (`CoopHost.updatePartnerBody`):**
   - When *Rollback netcode* (`predict`) is enabled, `CoopHost` selects `COOP_BODY_ROLLBACK` with `latestSeq = max(playedSeq, latestButtonSeq)` and `targetSeq = latestSeq + clamp(round(rttFrames / 2) + buttonAge, 0, 16)`.
   - Unconfirmed frames `(latestSeq + 1 .. targetSeq)` repeat the last held button mask (`confirmedMask` bit = 0).
   - When *Rollback netcode* is disabled, `CoopHost` selects `COOP_BODY_LIVE` (confirmed frames only, zero prediction/rollback).
3. **32-Frame Snapshot Ring (`COOP_EXT_RAM`):**
   - `module/partner_body.c` stores 32 frames of `struct CoopBodyHist` (`seq`, `usedButtons`, `valid`, `struct CoopSamusSnap` ~672 B; ~22 KB total in 0-wait-state `COOP_EXT_RAM`).
   - Each frame in `CoopPartnerBodyFrame()`:
     1. **Rollback check:** Scan `f` from `max(1, body.seq - 30)` to `min(latestSeq, body.seq)`. If any confirmed slot has `hist[f].usedButtons != buttons[f]`, restore `hist[f - 1].snap`, set `body.seq = f - 1`, increment `rollbacks`, and mark `rewound = TRUE`.
     2. **Authoritative drift check:** When a new `authSeq` arrives via `Playout`, compare `hist[authSeq - 1]` against `l->partner.data`. Reseed from `l->partner` if error exceeds 48 px (192 sub-px), if the partner entered an externally-forced pose (hurt/knockback), or on sustained idle drift (>= 2 px).
     3. **Forward simulation / re-run:** Step `body` through `targetSeq` using MZM's own `SamusUpdate()` + side-effect-free collisions. `SamusUpdateGraphicsOam()` and `SamusUpdatePalette()` run **only on the final rendered frame (`f == targetSeq`)**, never on intermediate re-run steps.
     4. **Visual ease-out:** On any rollback/reseed correction <= 64 px (256 sub-px), apply an exponential visual ease-out offset (`5/8` kept per frame) so mispredicted jumps and turns glide smoothly without jarring pops while real doors/warps snap immediately.
4. **Zero-Cost CPU Budget (`COOP_EXT_H_FREE` in `patches/mgba.patch`):**
   - Storing `1` to `COOP_EXT_HEADER + COOP_EXT_H_FREE` suspends GBA cycle/event charging inside `GBAProcessEvents` (with a hard safety cap of 500,000 cycles per entry so runaway loops can never hang the core); storing `0` restores the exact cycle count.
   - Multi-frame rollback re-runs therefore charge **0 GBA cycles** against the game's frame budget and cannot trigger VBlank/DMA interrupts mid-swap, preserving vanilla slowdown timing even in Kraid's fight.
5. **Fallback:**
   - Whenever the partner is in a non-simulatable pose (door fades, elevators, saving, dying, cutscenes) or `partnerBodyMode == COOP_BODY_OFF`, `CoopDrawPartner` falls back cleanly to `CoopLink.partner` + D65 `predict.ts`.

## Measured Results (`simLinkedPair`, scripted run/jump/turn route)

| Profile | Raw mean (sub-px) | D65 mean (sub-px) | Rollback mean (sub-px) | Improvement vs D65 | D65 maxStep | Rollback maxStep | Drift Snaps |
|---|---:|---:|---:|---:|---:|---:|---:|
| `country` (60 ms RTT) | 34.6 | 18.7 | **5.2** (1.3 px) | 3.6× | 55.3 | **42.6** | 0 |
| `playtest` (60 ms + spikes) | 36.0 | 22.4 | **5.3** (1.3 px) | 4.2× | 48.8 | **42.6** | 0 |
| `transatlantic` (110 ms) | 50.1 | 26.8 | **7.8** (2.0 px) | 3.4× | 66.1 | **53.2** | 0 |
| `wifi` (3% burst + 150 ms spikes) | 34.8 | 17.9 | **7.4** (1.9 px) | 2.4× | 60.2 | **47.0** | 0 |
| `100 ms RTT + 2% loss` | 43.5 | 25.8 | **6.8** (1.7 px) | 3.8× | 55.3 | **47.1** | 0 |
| `200 ms RTT + 2% loss` | 75.0 | 43.6 | **15.1** (3.8 px) | 2.9× | 173.4 | **68.0** | 0 |
| `300 ms RTT + 2% loss` | 96.8 | 67.1 | **25.3** (6.3 px) | 2.7× | 173.4 | **79.0** | 0 |

## Acceptance Criteria

1. At 100 ms, 200 ms, and 300 ms RTT with jitter and 2% burst loss, rollback drawn-position error is under 50% of D65's mean error, with zero drift snaps and smoother max per-frame steps (`harness/tests/rollback.ts`).
2. Rollback rewinds actually execute on mispredicted turns/jumps (`rollbacks > 0`) and never leak audio, energy, or position to local Samus.
3. Disabling *Rollback netcode* (`predict = false`) switches cleanly to `COOP_BODY_LIVE` with 0 rollbacks.
4. Kraid boss fight lag stays within budget (`bosses: neither game lags in Kraid's fight`) and full `npm test` + `browser_smoke --online` pass.
