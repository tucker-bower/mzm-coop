# Handoff (2026-12-24)

For the next agent picking this up. Read [AGENTS.md](../AGENTS.md) first; this page is only what's true *now* and where to start. Replace it rather than appending.

## Where it stands
- **Latest release:** `v0.6.0` (backup and restore of every world in Settings -> Saves, #43, D75; `web/src/play/backup.ts`).
- **Sites (D67):**
  - **Live release (prod):** https://tucker-bower.github.io/mzm-coop/ (deployed from latest `v*` tag).
  - **Dev preview (`main`):** https://tucker-bower.github.io/mzm-coop/dev/ (deployed on every push to `main`).
- **M0–M7 Engineering Complete** (each documented in `docs/design/M0-*.md` … `M7-release.md`):
  - **M5 Netplay & Rollback (D68):** Partner-body simulation (`module/partner_body.c`) with 32-frame rollback, adaptive `Playout` jitter buffer, seeded `netsim`, and guest enemy/boss extrapolation (`#12`), inside `COOP_EXT_H_FREE`. Setting named **Rollback netcode** (`id: "predict"`).
  - **M6 Bosses, Zero Suit, Escapes & Soft-Lock Audit (D69, D70):** Every boss verified end-to-end (`bosses.ts`, `late_bosses.ts`, `bosses_all.ts`, `ruins_test.ts`), Zero Suit/Chozodia co-op (`zero_suit.ts`), and two-player soft-lock fixes (`softlocks.ts`).
  - **M7 Polish, Randomizer & UX (#19, #21–#24, #28, #42, D71–D73):**
    - **World Saves & Menu UX (#42, D73):** 6-item main menu (`Change ROM` buried under *Settings → You*); per-save **World settings** with non-destructive legacy migration (`web/src/play/worlds.ts`); one-time Randomizer setup on New World with quiet per-world ROM caching (`world:<id>:rom`, deleted with the world; original ROM untouched) and silent joiner ROM matching; Couch Join/un-join screen (`couch_join.ts`); `bootToGameplay()` auto-skipping Title, File Select, and intro cutscenes (`boot.ts`); live pixel button glyphs (`glyphs.ts`, `input.ts`) with PlayStation/Switch OS/Xbox/Keyboard detection.
    - **Partner's sounds (#22, D71)** & **Randomizer settings (#28, D72)** & **F9 bug-report relay (#21, #23)** & **What's new (#19)**.
- **Decisions D1–D75** are in [DECISION_LOG.md](DECISION_LOG.md); technical release notes in [CHANGELOG.md](../CHANGELOG.md); GitHub Releases use non-technical player-facing notes.

## Where to start
**Before the launch post (blockers found 2026-12-28):**
1. **#52 / PR #53: online never connects on the live site.** ntfy.sh refuses publishes from web pages since 16 Dec 2026. Deploy `tools/signal-relay/` (`npx wrangler deploy`; agents aren't allowed to), run `npm run smoke -- --online` against it, merge. Redeploying everything from scratch: `docs/HOSTING.md`.
2. **#47 / PR #48: the game was silent** (mGBA master volume 0). Merge.
3. Bugs found recording the trailer, fixed in PRs: #61 (#51, #54 load flashes), #62 (#49, #50 shared item in the partner's room), #57 (#55 partner under the gunship), #59 (#56 "SOON" rows). #57, #61 and #62 each regenerate `coop.patch.json` and `game.ts`: after merging one, rebase the next and rerun `bash module/build.sh`.
4. Then release (v0.6.1).
Follow-ups opened: #58 (Chozodia ship), #60 (the boss-room pull cuts to black with no fade).

Remaining open issues:
1. **#18 (`M7`, `tucker`):** Full two-person online playthrough from start to credits before 1.0.
2. **#20 (`tucker`):** Nightly bug-report triage agent for MZM F9 reports.
3. **Post-1.0 / `later`:** `#9` (mixed-pool randomizer with custom item graphics), `#25` (phones/touch), `#26` (3–4 players), `#27` (PvP / boss rush).

## Gotchas
- After any `module/` change: `bash module/build.sh`, then commit `web/public/coop.patch.json` and `web/src/generated/game.ts` (CI checks the patch's source hash). `module/sram_exports.c` uses `-mstructure-size-boundary=32` to match `agbcc`'s `struct Sram`/`SaveFile` layout.
- After editing `.env/src/mgba`, run `bash patches/save.sh` before `core/build.sh` (which resets the tree).
- Run `npm run build` before `npm run smoke`.
- Import harness tests with plain `node`, not `npx tsx -e` (it hangs on open handles).
- Never commit game data: ROMs (`roms/`), saves, savestates, bug reports (`out/`), extracted art.
- MZM's ROM font does NOT include middle-dot `·` (renders as `?`) — use ASCII `-` or `,` in menu strings.
- GitHub Release notes and `web/src/ui/screens/changelog.ts` MUST stay player-facing and non-technical ("Fixed a bug where...", "You can now..."); save technical details for `CHANGELOG.md`.
