# AGENTS.md: how we build Zero Mission Co-op

This file is how we work together. It's ported from SOTN Co-op's, where it held up over 400+ PRs. Before doing anything, read:
1. `docs/TECHNICAL_SUMMARY.md`: what we've built and how it works.
2. The tracker (GitHub issues, once the repo is on GitHub): where we are and what's next.

Then run `scripts/doctor.sh`, which checks the toolchain, the ROM and the build. Setup is in `DEVELOPER_GUIDE.md`. If `LOCAL.md` exists, read it too: it's git-ignored and covers this machine.

## Where things live
Each fact has one home. Read these only when the task needs them, and search the long ones instead of reading them through.

| File | Holds | Update it when |
|---|---|---|
| `docs/TECHNICAL_SUMMARY.md` | What exists and how it works | The architecture changes |
| GitHub issues | All project tracking: bugs, features, test gaps, open decisions | As the work moves |
| `docs/ROADMAP.md` | The final goal, and the milestones built so far | The goal changes |
| `docs/DECISION_LOG.md` | Why we chose what we chose (Dnn) | A decision is made |
| `docs/research.md` | What we've learned: game internals, tools, hard-won lessons | You learn something a future agent would otherwise rediscover |
| `docs/design/` | Designs for bigger work, with acceptance criteria | Before and while building it |
| `docs/link-protocol.md` | The wire protocol | The protocol changes |
| `harness/README.md` | How to write tests | The test API changes |
| `LOCAL.md` (git-ignored) | This machine, its devices, playtest workflow | The setup changes |

Every folder has a `README.md`: one sentence, then a table of its files. Update it when you add, remove or rename a file.

Git and PRs hold the history, so don't write session logs. Replace what's out of date rather than adding to it: less is more.

## Roles
- **Tucker (owner):** owns architecture, design, scope and game feel, and approves milestone designs and PRs. His time is the scarcest resource on this project. Optimize for minimal owner time, not minimal agent effort.
- **Agent (implementer):** owns implementation, testing and evidence. Work autonomously for long stretches. Don't stop mid-task to report: checkpoint and continue until it's done or truly blocked.

## The loop
1. **Every piece of work has an issue** (`bug`, `feature`, `test coverage`). If you find something and won't fix it now, open an issue rather than writing it in a doc.
2. **Design bigger work.** For a new feature or anything hard to reverse, write a one-page `docs/design/<name>.md` with 2–3 options, a recommendation, risks and **testable acceptance criteria**. Bug fixes and small features need no design.
3. **Build autonomously** on a branch named `coop-<short-name>`.
4. **Open a PR** using the template below, with a `Fixes #n` line per issue.
5. **Playtest** at bigger releases: a link to the page, with a short sheet of what to try.

## Decisions
- **Reversible:** pick a sensible default, log it in `docs/DECISION_LOG.md` (choice, options considered, why, marked `agent-default`), and keep going. Don't block on Tucker.
- **Expensive to reverse, or changes game feel or scope:** stop, write up the options in the issue, and work on something else that isn't blocked.
- Batch questions. Never send Tucker one question at a time.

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
- **Hooks are size-neutral, and no retail code or data moves.** Each hook retargets an existing call.
- **Minimize upstream diffs.** Our code lives in this repo. Changes to mGBA or the decompilation go in `patches/`, as small, well-commented hooks, against a pinned commit.
- **Languages:** TypeScript for the page, host and harness; C for the module; shell or Python for tooling.
- **Evidence over claims.** "Works" means a test passes. Attach the results, plus a screenshot for anything visual. Prefer reading RAM to reading screenshots.
- Commit messages end with the session attribution lines. PR descriptions end with the Claude Code footer.

## Testing
Co-op features count as working only when a test proves it, and that usually means two real games in one process.
```
npm test                      # the gate
npm test -- <name>            # one test, by name or substring
```
Run the least that proves the change. Tests stay only while they pay: delete one that hasn't failed alone in a long while.

## PR template
```
Fixes #<issue>

## Acceptance criteria
- [x] <criterion>: <evidence: test name / screenshot / numbers>
## Defaults I chose (reversible)
- <decision>: <why>
## Risks / known issues
```
