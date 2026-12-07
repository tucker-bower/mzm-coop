# Handoff (2026-12-07)

For the next agent picking this up. Read [AGENTS.md](../AGENTS.md) first; this page is only what's true *now* and where to start. Replace it rather than appending.

## Where it stands
- **Latest release:** `v0.2.0` (M5 Netplay & Rollback: #41, #13, #10, #11), following `v0.1.1` and `v0.1.2`.
- **Sites (D67):**
  - **Live release (prod):** https://tucker-bower.github.io/mzm-coop/ (deployed from latest `v*` tag).
  - **Dev preview (`main`):** https://tucker-bower.github.io/mzm-coop/dev/ (deployed on every push to `main`).
- **M5 Netplay & Rollback (D68):**
  - Module `.bss` lives in 0-wait-state `COOP_EXT_RAM + 0x100` (~255.75 KB free, ~22 KB used including the 32-frame rollback ring).
  - `module/partner_body.c` runs MZM's own `SamusUpdate()` + read-only collisions + `SamusUpdateGraphicsOam()` / `SamusUpdatePalette()` with isolated audio, equipment, and scratch globals inside `COOP_EXT_H_FREE` (`patches/mgba.patch`, `COOP_EXT_VERSION = 5`), charging 0 GBA frame cycles.
  - `COOP_BODY_ROLLBACK` runs by default when *Partner ahead* is on (`COOP_BODY_LIVE` when off, D65 `predict.ts` as fallback during doors/cutscenes/elevators), cutting drawn-position error 2.4–4.2× vs D65 across 60–300 ms RTT and bad Wi-Fi with 0 snaps.
  - Adaptive `Playout` jitter buffer (`web/src/link/playout.ts`) and seeded `netsim` (`web/src/link/netsim.ts`, plus `?netsim=<profile>` / *Simulate lag* setting) are live.
- **Bug-report relay (#21, #23):** Deployed at `https://mzm-coop-report-relay.mzm-coop.workers.dev` (`MZM_REPORT_RELAY` repo variable set), server-side Resend envelope construction + streaming base64/size check + per-IP rate limit.
- **Decisions D1–D68** are in [DECISION_LOG.md](DECISION_LOG.md); technical release notes are in [CHANGELOG.md](../CHANGELOG.md); GitHub Releases use non-technical player-facing notes.
- **Tests:** 182 tests passing (`npm test -- --all`), plus `npm run smoke -- --online` and PR CI running `npm run test:ci`.

## Where to start
Remaining open work is in GitHub issues, ordered in [ROADMAP.md](ROADMAP.md):
1. **#8:** Kraid body/graphics polish (`KraidBody` / room-entry edge cases).
2. **#15:** Every boss beaten together end-to-end verification.
3. **#16:** Zero Suit / Chozodia co-op polish and verification.
4. **#17:** Soft-lock audit across co-op + randomizer.
5. **#19:** In-app "What's new" changelog modal (versioning + `CHANGELOG.md` + dev/prod Pages are done).
6. **#9:** Full randomizer item pool (non-split pools with custom tile graphics).

## Waiting on Tucker
- Playtest `v0.2.0` online (including `?netsim=playtest` / *Simulate lag* at home) (#18).
- Approve a TURN relay server if needed (#14), and the nightly report agent's setup (#20).

## Gotchas
- After any `module/` change: `bash module/build.sh`, then commit `web/public/coop.patch.json` and `web/src/generated/game.ts` (CI checks the patch's source hash).
- After editing `.env/src/mgba`, run `bash patches/save.sh` before `core/build.sh` (which resets the tree).
- Run `npm run build` before `npm run smoke`.
- Import harness tests with plain `node`, not `npx tsx -e` (it hangs on open handles).
- Never commit game data: ROMs (`roms/`), saves, savestates, bug reports (`out/`), extracted art.
- Don't execute downloaded third-party code; read it (`tools/rando/export_logic.py` parses with `ast`, `python3 -I`).
- Hot paths in `module/` should use `CoopCopy32()` (only on 4-byte-aligned fields!) or `CopyHalves()` instead of large struct assignments (`*s = *a` calls retail `memcpy` at 3–4 ROM wait states, which can push Kraid's guest over its frame budget).
- GitHub Release notes MUST stay player-facing and non-technical ("Fixed a bug where...", "Samus can now..."); save technical details for `CHANGELOG.md`.
