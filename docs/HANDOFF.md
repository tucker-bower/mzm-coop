# Handoff (2026-12-07)

For the next agent picking this up. Read [AGENTS.md](../AGENTS.md) first; this page is only what's true *now* and where to start. Replace it rather than appending.

## Where it stands
- **Latest release:** `v0.3.0` (M6 Complete + #12 + #19: closes #8, #12, #15, #16, #17, #19).
- **Sites (D67):**
  - **Live release (prod):** https://tucker-bower.github.io/mzm-coop/ (deployed from latest `v*` tag).
  - **Dev preview (`main`):** https://tucker-bower.github.io/mzm-coop/dev/ (deployed on every push to `main`).
- **M5 Netplay & Rollback (D68, #10–#13, #41):**
  - Partner-body simulation (`module/partner_body.c`) with 32-frame rollback, adaptive `Playout` jitter buffer, seeded `netsim` (`?netsim=` / *Simulate lag*), and guest shared enemy/boss extrapolation (`#12`), all inside `COOP_EXT_H_FREE` (`patches/mgba.patch`, `COOP_EXT_VERSION = 5`) so boss frame timing is untouched.
- **M6 Bosses, Zero Suit, Escapes & Soft-Lock Audit (D69, D70, #8, #15–#17):**
  - Every MZM boss verified end-to-end in two real linked games (`bosses.ts`, `late_bosses.ts`, `bosses_all.ts`, `ruins_test.ts`), including two Mother Brain co-op fixes (no one-shot unopened eye, no post-death freeze) and Kraid's dead-room BG2 fix (#8).
  - Zero Suit & Chozodia (`docs/design/zero-suit.md`, `zero_suit.ts`): shared ship-wide stealth alarm (`CoopSamus.alarmHalf`, `COOP_VERSION = 26`, anti-ping-pong hysteresis), pending abilities buffered across `SUIT_SUITLESS`, shared Ruins Test cutscenes, suitless revive, cross-suit L-warp guard, and Chozodia joint saves.
  - Soft-lock audit (`docs/design/softlock-audit.md`, `softlocks.ts`): Imago asymmetric Super Missiles fix, elevator & ungrounded 1-block tunnel L-warp guards, simultaneous save safety, dying-during-scene & revive-during-escape safety.
- **M7 Polish (#19, #21, #23):**
  - In-app scrollable **What's new** page in Help (`web/src/ui/screens/changelog.ts`, `help.ts`).
  - Deployed F9 bug-report relay at `https://mzm-coop-report-relay.mzm-coop.workers.dev`.
- **Decisions D1–D70** are in [DECISION_LOG.md](DECISION_LOG.md); technical release notes in [CHANGELOG.md](../CHANGELOG.md); GitHub Releases use non-technical player-facing notes.

## Where to start
Remaining open issues before/after 1.0:
1. **#22:** Partner's sounds (jump, shots, morph, explosions heard in your game).
2. **#24:** Milestone design docs pass (M5–M7 overview docs where still missing).
3. **#9 / #28:** Randomizer mixed pools (custom tile graphics) and configurable logic options.
4. **#18 (Tucker):** Full two-player online playthrough!
5. **#14 / #20 (Tucker):** TURN relay for strict networks if needed; nightly bug-report triage agent.

## Gotchas
- After any `module/` change: `bash module/build.sh`, then commit `web/public/coop.patch.json` and `web/src/generated/game.ts` (CI checks the patch's source hash).
- After editing `.env/src/mgba`, run `bash patches/save.sh` before `core/build.sh` (which resets the tree).
- Run `npm run build` before `npm run smoke`.
- Import harness tests with plain `node`, not `npx tsx -e` (it hangs on open handles).
- Never commit game data: ROMs (`roms/`), saves, savestates, bug reports (`out/`), extracted art.
- Hot paths in `module/` should use `CoopCopy32()` (4-byte-aligned fields only!) or `CopyHalves()`. Never wrap `DMA3` calls inside `COOP_EXT_H_FREE`.
- GitHub Release notes MUST stay player-facing and non-technical ("Fixed a bug where...", "Samus can now..."); save technical details for `CHANGELOG.md`.
