# Handoff (2026-12-06)

For the next agent picking this up. Read [AGENTS.md](../AGENTS.md) first; this page is only what's true *now* and where to start. Replace it rather than appending.

## Where it stands
- **Releases:** `v0.1.1` (playtest showstoppers, memory/save reliability, test gates) and `v0.1.2` (randomizer ability-swap cycle fix, security & relay hardening, third-party licenses) are released.
- **Sites (D67):**
  - **Live release (prod):** https://tucker-bower.github.io/mzm-coop/ (deployed from latest `v*` tag).
  - **Dev preview (`main`):** https://tucker-bower.github.io/mzm-coop/dev/ (deployed on every push to `main`).
- **Bug-report relay (#21, #23):** Deployed at `https://mzm-coop-report-relay.mzm-coop.workers.dev` (account subdomain `mzm-coop.workers.dev`, `MZM_REPORT_RELAY` repo variable set), hardened so the Worker builds the Resend JSON envelope server-side and validates base64 + size + rate limit.
- **Decisions D1–D67** are in [DECISION_LOG.md](DECISION_LOG.md); release notes are in [CHANGELOG.md](../CHANGELOG.md).
- **Tests:** 172+ tests passing (`npm test`), plus `npm run smoke -- --online` (which now exits non-zero on any error or failed join) and PR CI running `npm run test:ci`.

## Where to start
All open work is in GitHub issues, ordered in [ROADMAP.md](ROADMAP.md) "Plan from here". **Netplay & pre-rollback foundation first:**
1. **#41 (Pre-rollback foundation):** Move `gCoopState` (only 32 B free in EWRAM) / mailbox headroom into `COOP_EXT_RAM` (`0x01040000`, 256 KB free), and decouple `predict.ts` draw offset from authoritative `partner.data.x/y`.
2. **#13 (Netplay test suite):** Upgrade `localPair()` to simulate latency, jitter, packet loss, reordering, and asymmetric frame stepping.
3. **#10 (Partner as a real body)** then **#11 (Rollback for the partner body)**, using SOTN Co-op (`~/sotn-coop`, M13, `docs/design/rollback.md`, D226/D227) as reference.
4. Remaining M6/M7 items: #8 (Kraid body/graphics), #15 (every boss beaten together), #16 (Zero Suit), #17 (soft-lock audit), #19 (in-app "What's new" changelog view; versioning + `CHANGELOG.md` + dev/prod Pages are done).

## Waiting on Tucker
- Play through online on prod/dev (#18) and confirm `v0.1.1`/`v0.1.2` fixes.
- Approve a TURN relay server if needed (#14), and the nightly report agent's setup (#20).

## Gotchas
- After any `module/` change: `bash module/build.sh`, then commit `web/public/coop.patch.json` and `web/src/generated/game.ts` (CI checks the patch's source hash).
- After editing `.env/src/mgba`, run `bash patches/save.sh` before `core/build.sh` (which resets the tree).
- Run `npm run build` before `npm run smoke`.
- Import harness tests with plain `node`, not `npx tsx -e` (it hangs on open handles).
- Never commit game data: ROMs (`roms/`), saves, savestates, bug reports (`out/`), extracted art.
- Don't execute downloaded third-party code; read it (`tools/rando/export_logic.py` parses with `ast`, `python3 -I`).
- EWRAM tail is almost full (`gCoopState`: 32 B free, `CoopLink`: 124 B free); put new state in `COOP_EXT_RAM` (#41).
- Hot paths in `module/` should use `CoopCopy32()` instead of large struct assignments (`*s = *a` calls retail `memcpy` at 3–4 ROM wait states, which can push Kraid's guest over its frame budget).
