# M6: Bosses, Escapes, and the Story Together

**Status:** Done (v0.3.0: #8, #15, #16, #17, D69, D70).

## Goal
Make every story beat from Brinstar through the Chozodia escape playable start-to-finish by two players: every boss defeated together without desync or post-death soft-locks, synchronized escapes, full Zero Suit / Chozodia co-op, and no two-player soft-locks.

## Architecture & Feature Docs
- **Shared bosses:** [`shared-bosses.md`](shared-bosses.md) (D36, D62, D70) — authority runs boss AI and multi-part state; guest hits forward cleanly; `SP_DESTROYED` (not `health == 0`) drives snapshot death to protect zero-HP unopened parts like Mother Brain's eye; projectile-immune primary `PSPRITE_MOTHER_BRAIN` is never fed fatal guest hits.
- **Together pulls & story cutscenes:** [`together.md`](together.md) (D35) — boss rooms and major story scenes pull the partner cleanly with abort-on-death protection so a dying partner cannot soft-lock the room.
- **Escapes together:** [`escapes.md`](escapes.md) (D46) — shared escape countdown, synchronized trigger, and dual-player ship extraction.
- **Zero Suit & Chozodia:** [`zero-suit.md`](zero-suit.md) (D69) — shared ship-wide stealth alarm (`gAlarmTimer` with 30-frame start floor and 60-frame hysteresis), buffered `COOP_CMD_ABILITIES` while suitless, Ruins Test & Fully Powered Suit cutscenes in `Together`, and refusal of cross-suit L-warps.
- **Soft-lock audit:** [`softlock-audit.md`](softlock-audit.md) (#17) — systematic audit across elevators, Chozo grabs, 1-tile morph crawls, asymmetric Imago Super Missile counts (`gSubSpriteData1.work4`), simultaneous save stations, and boss revives.

## Risks & Mitigations
- **Multi-part boss edge cases:** bosses with hidden/dormant subparts (Mother Brain glass/eye, Kraid body, Imago Cocoon vines) can mis-trigger kills under 1-frame authority lag. Mitigated by testing every boss in two real linked games from entry through defeat and post-death exit (`harness/tests/bosses_all.ts`).
- **Two-player state mismatches (suitless vs suited, asymmetric tanks):** could strand a player behind locked doors or inside geometry. Mitigated by explicit guards in `module/world.c`, `module/bosses.c`, and `web/src/link/together.ts`, each backed by a regression test.

## Acceptance Criteria
- [x] **Every boss beaten together:** Kraid (including body staying hidden after death, #8), Deorem (1st & 2nd), Acid Worm, Imago Cocoon, Imago, Ridley, Mother Brain (through Zebes escape start), Ruins Test, and Mecha Ridley all complete cleanly in two linked games (`harness/tests/bosses.ts`, `harness/tests/late_bosses.ts`, `harness/tests/bosses_all.ts`, `harness/tests/ruins_test.ts`).
- [x] **Together pulls & cutscenes:** entering boss rooms or story scenes pulls the partner reliably and releases cleanly if either player dies (`harness/tests/together.ts`, `harness/tests/softlocks.ts`).
- [x] **Escapes together:** Zebes and Chozodia escape timers stay synced and both players complete the escape (`harness/tests/escape.ts`).
- [x] **Zero Suit & Chozodia:** stealth alarms share across rooms without ping-pong, suitless ability pickups buffer until Fully Powered Suit returns, cross-suit L-warps are blocked, and Zero Suit revives/saves work (`harness/tests/zero_suit.ts`).
- [x] **Soft-lock audit verified:** Imago doors open with asymmetric Super Missile counts, unsafe L-warp states are refused, simultaneous saves complete without hanging, and boss revives recover cleanly (`harness/tests/softlocks.ts`).
