# Handoff (2026-12-06)

For the next agent picking this up. Read [AGENTS.md](../AGENTS.md) first; this page is only what's true *now* and where to start. Replace it rather than appending.

## Where it stands
- Milestones M0-M4 done (prototype quality), M5 partly, M6 mostly, M7 started: [ROADMAP.md](ROADMAP.md).
- Decisions D1-D66 are in [DECISION_LOG.md](DECISION_LOG.md). The latest: D61 emailed bug reports, D62 the Ruins Test together, D63 the Game Over screen while down in a boss fight, D64 black pirates shared, D65 prediction (and "D65 reconsidered": real rollback is the plan), D66 the in-app randomizer, D55 confirmed (the acid).
- The site is live at https://tucker-bower.github.io/mzm-coop/, deployed on every push to main.
- Tests: 168 pass (`npm test`, about 5 minutes with the ROM), plus `npm run smoke` (headless browser, screenshots in `.env/out/web/`).
- **Not played by hand** since shared enemies. Tucker is reviewing everything by hand, then an agentic review follows.

## Where to start
All open work is in GitHub issues (#8-#30), labelled by milestone and area; the order is in [ROADMAP.md](ROADMAP.md) "Plan from here". **Netplay first:** Tucker said smooth, responsive netplay is integral to the product. Start with the netplay test suite (#13), then the partner body (#10) and its rollback (#11). SOTN Co-op (`~/sotn-coop`, public at tucker-bower/sotn-coop) is the reference: its M13, `docs/design/rollback.md`, D226/D227 and `link/rollback.py`.

## Waiting on Tucker
- Deploy the bug-report relay (#21).
- Play through online (#18).
- Approve a relay server for strict networks if one is needed (#14), and the nightly report agent's setup (#20).

## Gotchas found this session
- After any `module/` change: `bash module/build.sh`, then commit `web/public/coop.patch.json` and `web/src/generated/game.ts` (CI checks the patch's source hash). A stale object once survived a rebuild (#29): if a module test fails oddly, `touch` the `.c` and rebuild.
- Run `npm run build` before `npm run smoke`.
- Import harness tests with plain `node`, not `npx tsx -e` (it hangs on open handles).
- Never commit game data: ROMs (`roms/`), saves, savestates, bug reports (`out/`), extracted art.
- Don't execute downloaded third-party code; read it (the randomizer's logic exporter parses the Archipelago world with `ast`, `python3 -I`).
- After editing `.env/src/mgba`, run `bash patches/save.sh` before `core/build.sh` (which resets the tree).
- The mailbox is tight (max 0xAC0); the extension bank (D49) has free rows, palettes and 256 KB of RAM for new work.
