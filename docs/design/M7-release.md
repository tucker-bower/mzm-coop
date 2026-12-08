# M7: Release 1.0

**Status:** In progress (engineering polish nearly complete; awaiting Adventure UX #42, full two-player online playthrough #18, and nightly report triage #20).

## Goal
Ship a polished, trustworthy 1.0 web release of *Zero Mission Co-op*: clean prod/dev deployment channels, player-friendly release notes, secure wire parsing, partner audio immersion, intuitive Adventure & Saves UX, working in-app bug reporting, and a verified end-to-end two-person online playthrough.

## Architecture & Feature Docs
- **Release & hosting model:** D67 (`docs/DECISION_LOG.md`) — pushing to `main` deploys the dev preview (`/mzm-coop/dev/`); pushing a `v*` tag promotes prod (`/mzm-coop/`). Technical details live in `CHANGELOG.md`; player-facing summaries live in GitHub Releases and in-app **What's new** (`web/src/ui/screens/changelog.ts`, #19).
- **Partner's sounds:** [`partner-sounds.md`](partner-sounds.md) (#22, D71) — whitelisted same-room Samus/weapon/pickup SFX transmitted in `PRES` and volume-attenuated by distance without echo or double-triggering.
- **In-app bug reporting:** F9 report modal (`web/src/ui/report.ts`) submits player reports + sanitized diagnostic ring to the deployed Cloudflare Worker email relay (#21, `harness/tests/report.ts`).
- **Protocol hardening (#23):** strict bounds and type validation in `web/src/link/protocol.ts` on all untrusted peer messages (`HELO`, `PRES`, reliable events) plus `LICENSES/` attribution (#30).
- **Open before 1.0:**
  - **#42** (Tucker): Adventure Settings & Saves UX redesign (scope adventure settings to each save, host rules clearly shared with joiner).
  - **#18** (Tucker): Full two-person online playthrough from start to credits.
  - **#20** (Tucker): Nightly agent to triage incoming F9 bug reports.

## Risks & Mitigations
- **Silent regressions reaching players:** mitigated by dual prod/dev Pages channels (D67), required `npm test -- --all` + `npm run smoke -- --online` release gate, and pure unit tests verifying `WHATS_NEW` stays in sync with `package.json`.
- **Untrusted peer traffic or leaked ROM data:** mitigated by strict `parseReliable` / `PRES` validation (#23), zero ROM uploads, and redacting/omitting ROM bytes from F9 diagnostics (`harness/tests/report.ts`).

## Acceptance Criteria
- [x] **Dev & prod channels live:** pushing `main` updates `/dev/` and pushing `v*` updates `/`, each reporting its build version (`version.json`, D67).
- [x] **In-app What's new & changelog:** Help → What's new shows player-facing release notes synced to `package.json` (`harness/tests/pure.ts`).
- [x] **F9 bug-report relay works end-to-end:** reports validate, omit ROM data, and deliver via the live Cloudflare Worker relay (`harness/tests/report.ts` + manual relay check).
- [x] **Wire protocol security audit:** malformed/oversized peer messages are rejected cleanly without crashing or corrupting state (`harness/tests/pure.ts`, #23).
- [x] **Partner's sounds:** partner's same-room Samus/weapon/pickup sounds play attenuated by distance with zero echo and respect settings/couch mode (`harness/tests/sounds.ts`, #22).
- [x] **Milestone design docs & licensing:** every milestone M0–M7 has a design doc with acceptance criteria (#24), and third-party licenses are bundled in `LICENSES/` (#30).
- [x] **World Settings, Saves & Menu UX (#42):** host-scoped World settings per save, Couch controller join/un-join, auto-skip straight into gameplay, and dynamic controller/keyboard pixel button prompts (`docs/design/world-saves-and-menu-ux.md`).
- [ ] **Full online playthrough (#18):** two real people play start-to-credits online over WebRTC on the live site and log/resolve any issues found.
- [ ] **Nightly bug-report triage (#20):** automated triage workflow wired up for incoming F9 reports.
