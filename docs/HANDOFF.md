# Handoff (2026-12-07)

For the next agent picking this up. Read [AGENTS.md](../AGENTS.md) first; this page is only what's true *now* and where to start. Replace it rather than appending.

## Where it stands
- **Latest release:** `v0.4.0` (Partner's sounds, configurable randomizer settings & starting items, milestone design docs M0–M7, and "Rollback netcode" rename: closes #22, #24, #28).
- **Sites (D67):**
  - **Live release (prod):** https://tucker-bower.github.io/mzm-coop/ (deployed from latest `v*` tag).
  - **Dev preview (`main`):** https://tucker-bower.github.io/mzm-coop/dev/ (deployed on every push to `main`).
- **M0–M6 Complete** (each documented in `docs/design/M0-*.md` … `M7-release.md`):
  - **M5 Netplay & Rollback (D68):** Partner-body simulation (`module/partner_body.c`) with 32-frame rollback, adaptive `Playout` jitter buffer, seeded `netsim`, and guest enemy/boss extrapolation (`#12`), all inside `COOP_EXT_H_FREE` (`COOP_EXT_VERSION = 5`). Setting named **Rollback netcode** (`id: "predict"`).
  - **M6 Bosses, Zero Suit, Escapes & Soft-Lock Audit (D69, D70):** Every boss verified end-to-end (`bosses.ts`, `late_bosses.ts`, `bosses_all.ts`, `ruins_test.ts`), Zero Suit/Chozodia co-op (`zero_suit.ts`), and two-player soft-lock fixes (`softlocks.ts`).
- **M7 Polish & Randomizer (#19, #21–#24, #28, D71, D72):**
  - **Partner's sounds (#22, D71):** Whitelisted same-room Samus/weapon/pickup SFX carried in `PRES` (`COOP_VERSION = 27`, `PROTOCOL = 14`, 487 bytes) and attenuated by distance in `module/sounds.c`.
  - **Randomizer settings (#28, D72):** Runtime logic options (`logic`, `ibj`, `walljumps`, `hazards`) in `web/src/rando/logic.json`, starting items (`none`, `morph`, `morph_bombs`, `grip`) in `CoopRandoTable` v2 (`RANDO_VERSION = 2`), shared & strictly validated in `HELO.randoSettings`, editable in `RandoSettingsScreen`.
  - **Milestone design docs (#24):** `docs/design/M0-*.md` … `M7-release.md`, linked from `docs/ROADMAP.md`.
  - **F9 relay & What's new (#19, #21, #23):** Deployed at `https://mzm-coop-report-relay.mzm-coop.workers.dev`; in-app scrollable **What's new** synced with `package.json`.
- **Decisions D1–D72** are in [DECISION_LOG.md](DECISION_LOG.md); technical release notes in [CHANGELOG.md](../CHANGELOG.md); GitHub Releases use non-technical player-facing notes.

## Where to start
Remaining open issues:
1. **#42 (`tucker`):** UX redesign for Adventure Settings & Saves (scope adventure settings to each save; clarify host-owned rules for first-time players).
2. **#18 (`M7`, `tucker`):** Full two-person online playthrough from start to credits before 1.0.
3. **#20 (`tucker`):** Nightly bug-report triage agent for MZM F9 reports.
4. **Post-1.0 / `later`:** `#9` (mixed-pool randomizer with custom item graphics), `#14` (TURN relay for strict NATs), `#25` (phones/touch), `#26` (3–4 players), `#27` (PvP / boss rush).

## Gotchas
- After any `module/` change: `bash module/build.sh`, then commit `web/public/coop.patch.json` and `web/src/generated/game.ts` (CI checks the patch's source hash).
- After editing `.env/src/mgba`, run `bash patches/save.sh` before `core/build.sh` (which resets the tree).
- Run `npm run build` before `npm run smoke`.
- Import harness tests with plain `node`, not `npx tsx -e` (it hangs on open handles).
- Never commit game data: ROMs (`roms/`), saves, savestates, bug reports (`out/`), extracted art.
- Hot paths in `module/` should use `CoopCopy32()` (4-byte-aligned fields only!) or `CopyHalves()`. Never wrap `DMA3` calls inside `COOP_EXT_H_FREE`.
- GitHub Release notes and `web/src/ui/screens/changelog.ts` MUST stay player-facing and non-technical ("Fixed a bug where...", "You can now..."); save technical details for `CHANGELOG.md`.
