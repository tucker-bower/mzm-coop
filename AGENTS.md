# AGENTS.md: how we build Zero Mission Co-op

This file is how we work together. It's ported from SOTN Co-op's, where it held up over 400+ PRs. Before doing anything, read:
1. `docs/TECHNICAL_SUMMARY.md`: what we've built and how it works.
2. The tracker ([GitHub issues](https://github.com/tucker-bower/mzm-coop/issues)): where we are and what's next.
3. `docs/HANDOFF.md`: what's true right now, where to start, and gotchas.

Then run `scripts/doctor.sh`, which checks the toolchain, the ROM and the build. Setup is in `DEVELOPER_GUIDE.md`. If `LOCAL.md` exists, read it too: it's git-ignored and covers this machine.

## Where things live
Each fact has one home. Read these only when the task needs them, and search the long ones instead of reading them through.

| File | Holds | Update it when |
|---|---|---|
| `docs/TECHNICAL_SUMMARY.md` | What exists and how it works | The architecture changes |
| GitHub issues | All project tracking: bugs, features, test gaps, open decisions | As the work moves |
| `docs/ROADMAP.md` | The final goal, the milestones, and the plan's order | The goal or the order changes |
| `docs/HANDOFF.md` | What's true now and where the next agent starts | At a handoff (replace it) |
| `docs/DECISION_LOG.md` | Why we chose what we chose (Dnn) | A decision is made |
| `CHANGELOG.md` | Release notes per version (also published as GitHub Releases) | Each release |
| `docs/research.md` | What we've learned: game internals, tools, hard-won lessons | You learn something a future agent would otherwise rediscover |
| `docs/design/` | Designs for bigger work, with acceptance criteria | Before and while building it |
| `docs/link-protocol.md` | The wire protocol | The protocol changes |
| `docs/HOSTING.md` | The site and relays outside the browser, and how to redeploy them | A hosted piece, its account or its variables change |
| `harness/README.md` | How to write tests | The test API changes |
| `LOCAL.md` (git-ignored) | This machine, its devices, playtest workflow | The setup changes |

Every folder has a `README.md`: one sentence, then a table of its files. Update it when you add, remove or rename a file.

Git and PRs hold the history, so don't write session logs. Replace what's out of date rather than adding to it: less is more.

## Roles
- **Tucker (owner):** owns architecture, design, scope and game feel, and approves milestone designs and PRs. His time is the scarcest resource on this project. Optimize for minimal owner time, not minimal agent effort.
- **Agent (implementer):** owns implementation, testing and evidence. Work autonomously for long stretches. Don't stop mid-task to report: checkpoint and continue until it's done or truly blocked.

## How a session runs (Tucker, 2026-12-06)
- **Build as much as you can.** Work through open issues, roadmap gaps and milestones back to back, committing and pushing at each checkpoint. Finishing one feature is not a reason to stop.
- **Never stop to ask which feature to build next**, or whether to playtest first. Pick the next one yourself, by what matters most to the co-op experience.
- **Stop only when** every open feature is addressed or a large milestone is finished.
- **Tucker's decisions:** hard design choices, anything that changes how the game feels, and large, hard-to-reverse architecture. When you meet one, don't stop: make a reasonable, reversible default that fits the project and what you think Tucker would want, log it as `agent-default` in the decision log, and keep going.
- **When you stop, report every change** at a high level, and list each reversible default you made, so Tucker can confirm or overturn them in one pass.
- **Build for growth.** The mod will keep growing in scope. When you extend a foundation (the emulator, the module, the protocol), give it headroom for features to come, not only for today's.

## The loop
1. **Every piece of work has an issue** (`bug`, `feature`, `test coverage`). If you find something and won't fix it now, open an issue rather than writing it in a doc.
2. **Design bigger work.** For a new feature or anything hard to reverse, write a one-page `docs/design/<name>.md` with 2–3 options, a recommendation, risks and **testable acceptance criteria**. Bug fixes and small features need no design.
3. **Build autonomously** on a branch named `coop-<short-name>`.
4. **Open a PR** using the template below, with a `Fixes #n` line per issue.
5. **Cut a release** after each milestone or cohesive fix batch: bump `package.json` version, prepend technical & player details to `CHANGELOG.md`, push a `vX.Y.Z` tag, and create a GitHub Release (`gh release create`). **GitHub Release notes are for non-technical players**: keep them concise and high-level ("Fixed a bug where...", "You can now..."), saving implementation details for `CHANGELOG.md`. Pushing to `main` deploys the **dev preview** (`/mzm-coop/dev/`); pushing a `v*` tag promotes that release to the **live site** (`/mzm-coop/`) (D67).
6. **Playtest** at bigger releases: links to prod/dev, with a short sheet of what to try.

## Decisions
- **Reversible:** pick a sensible default, log it in `docs/DECISION_LOG.md` (choice, options considered, why, marked `agent-default`), and keep going. Don't block on Tucker.
- **Expensive to reverse, or changes game feel or scope:** Tucker's call. Make the most reversible sensible default, mark it `agent-default`, keep building, and list it in the end-of-session report. Stop only if no reversible default exists.
- Batch questions into the end-of-session report. Never send Tucker one question at a time.

## Communication
- Be brief and lead with outcomes. Tucker wants results and decisions, not narration.
- Never ask Tucker to read webpages or docs himself. Read them yourself and put what matters in `docs/research.md`.
- Report problems early, especially anything that changes what Tucker will get.

## Engineering rules
- **Never end a session with unsaved work.** At every natural checkpoint, update the docs, then commit, even if the work is unfinished. Mark unfinished work as such.
- **Never commit game data:** ROMs, savestates, save files, or anything extracted from the ROM (graphics, fonts, text). `roms/` is git-ignored. Check `git status` before every commit.
- **The player's ROM never leaves their device.** The page reads it locally; nothing uploads it.
- **Keep each game deterministic.** Timing-dependent behaviour belongs in the host, never in the game.
- **Emulator calls go through the one thin adapter** (`core/coop_core.c` and `web/src/core.ts`).
- **The host writes only the mailbox.** Game state changes only in the module, by a command on the mailbox's ring, at a safe point in the frame, with the game's own side effects (D25). Tests may set up state directly; the page never does.
- **No hand-copied game addresses or offsets in TypeScript.** They come from `web/src/generated/game.ts`, generated from the decompilation's ELF and `module/exports.c` by `module/build.sh` (D24). Need a new one? Add it to `tools/gen_game.ts` or `exports.c`.
- **The game is built by agbcc**, which pads every struct to 4 bytes; the module's GCC doesn't. Step through game tables by the game's stride (test `struct sizes`).
- **Keep files small and single-purpose.** A screen per file in `web/src/ui/screens/`, a feature per file in `module/`; `web/src/main.ts` stays a bootstrap under 100 lines. Split a file before it grows past ~300 lines.
- **Hooks are size-neutral, and no retail code or data moves.** Each hook retargets an existing call.
- **Minimize upstream diffs.** Our code lives in this repo. Changes to mGBA or the decompilation go in `patches/`, as small, well-commented hooks, against a pinned commit.
- **Languages:** TypeScript for the page, host and harness; C for the module; shell or Python for tooling.
- **Evidence over claims.** "Works" means a test passes. Attach the results, plus a screenshot for anything visual. Prefer reading RAM to reading screenshots.
- Commit messages end with the session attribution lines. PR descriptions end with the Claude Code footer.

## Testing
Co-op features count as working only when a test proves it, and that usually means two real games in one process (`linkedPair` in `harness/lib.ts`).
```
npm run test:pure             # tier 1: no ROM, no emulator, well under a second
npm test                      # tier 2, the gate: every test not yet passed on this build, in parallel
npm run smoke -- --online     # tier 3: the built page in a real browser, two tabs over WebRTC
npm test -- <text>            # tests whose name contains <text>
npm test -- -c progress       # one category (a file in harness/tests/)
npm test -- --all             # ignore the cache
npm test -- --history         # what each test has caught; flags tests that never fail
```
A test that passed on this exact build isn't run again until the page, harness, patch or core changes. Set-up state is made by playing, or by the module's own `warp` command, and kept as in-memory checkpoints (`checkpoint()`): never savestate files.

**Disprove the code; tests earn their keep.** Write a test to catch the code being wrong, not to show it right: real pickups, real enemies, a control game beside the co-op one. Check a new test fails on the bug it targets. Every result goes to `.env/out/history.jsonl`; a test `--history` shows has never failed in a long while is a candidate to delete. Run the least that proves the change.

## PR template
```
Fixes #<issue>

## Acceptance criteria
- [x] <criterion>: <evidence: test name / screenshot / numbers>
## Defaults I chose (reversible)
- <decision>: <why>
## Risks / known issues
```
