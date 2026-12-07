# Changelog

All notable changes to Zero Mission Co-op are documented here and published as [GitHub Releases](https://github.com/tucker-bower/mzm-coop/releases).

- **Live release:** https://tucker-bower.github.io/mzm-coop/
- **Dev preview (`main`):** https://tucker-bower.github.io/mzm-coop/dev/

## [Unreleased]

## [0.3.0] - 2026-12-07

M6 Complete — Zero Suit & Chozodia co-op, every boss beaten to completion, soft-lock audit & fixes, guest enemy extrapolation, Kraid dead-room fix, and in-app What's new (#8, #12, #15, #16, #17, #19):
- **Zero Suit section & Chozodia co-op (#16, D69):**
  - Shared ship-wide Chozodia stealth alarm (`gAlarmTimer` carried in `CoopSamus.alarmHalf` with zero wire growth; 30-frame start floor & 60-frame refresh hysteresis prevent latency ping-pong; `COOP_VERSION = 26`).
  - Buffered `COOP_CMD_ABILITIES` in `gCoopState.pendingAbilities` while `SUIT_SUITLESS` and automatically applied once the suit returns (`module/progress.c`).
  - Shared `CUTSCENE_BEFORE_RUINS_TEST` (`ON_THE_WAY`) and `CUTSCENE_GETTING_FULLY_POWERED` (`IN_ROOM`) in `web/src/link/together.ts`.
  - Refused cross-suit L-warp (`SUIT_SUITLESS` vs suited) in `module/world.c` `Reachable()`.
  - Added design doc (`docs/design/zero-suit.md`) and 5 harness tests (`harness/tests/zero_suit.ts`).
- **Every boss beaten together & Mother Brain fixes (#15, D70):**
  - Fixed Mother Brain one-shot eye bug (`module/enemies.c`): `ApplySnapshot` now requires `SP_DESTROYED` (not `health == 0`) before calling `DieHere()`, preventing false destruction of Mother Brain's unopened eye when the guest shatters the glass 1 frame ahead of the authority.
  - Fixed Mother Brain post-death softlock: ignored projectile-immune primary `PSPRITE_MOTHER_BRAIN` (which drops its own HP to 1 on death) in `ReportHits` and `CoopApplyBossHit` so it is never forced into unhandled pose `0x62`.
  - Added `harness/tests/bosses_all.ts` proving full victory & continuation for Mother Brain (glass -> eye -> Zebes escape), Mecha Ridley (cover -> core -> 15 s death -> Chozodia escape), Imago Cocoon (all 6 vines -> floor fall), Imago (kill -> Super Missile -> unlock), and clean re-entry for Ridley, Acid Worm, and Deorem.
- **Two-player soft-lock audit & fixes (#17):**
  - Preserved guest's own `gSubSpriteData1.work4` in Imago's room (`3:19`) in `module/bosses.c` so asymmetric Super Missile counts never lock doors.
  - Refused L-warp while partner is riding an elevator (`SPOSE_USING_AN_ELEVATOR`), grabbed by a Chozo statue, or in an ungrounded 1-block morph/crawl tunnel (`module/world.c`).
  - Released `Together` pull holds immediately if the partner falls mid-pull (`web/src/link/together.ts`).
  - Added `docs/design/softlock-audit.md` checklist and 5 harness tests (`harness/tests/softlocks.ts`).
- **Guest enemy & boss extrapolation (#12):**
  - Added `CoopLink.enemyLead` (0 on LAN or *Partner ahead* off; `rttFrames/2 + playoutDelay` capped at 8 frames online) and `noinline ExtrapolateSlot()` in `module/enemies.c` with 5/8 ease-out and `gSubSpriteData1` shift for multi-part flying bosses (skipping drops and BG-locked bosses).
  - Hardened `COOP_EXT_H_FREE` in `patches/mgba.patch` against `cycles >= nextEvent` hangs (saving/restoring `coopFreeNext`, raising `nextEvent`, and always decrementing budget).
- **Kraid dead-room body fix (#8):** Despawned uninitialized `PSPRITE_KRAID` and hid `DCNT_BG2` when loading Room `1:30` with `EVENT_KRAID_KILLED` (`module/bosses.c`).
- **In-app What's new (#19):** Added scrollable **What's new** page in Help (`web/src/ui/screens/help.ts`, `web/src/ui/screens/changelog.ts`) backed by a pure test keeping it in sync with `package.json`.

## [0.2.0] - 2026-12-07

M5 Netplay & Rollback — partner as a real second Samus, 32-frame partner-body rollback, adaptive jitter buffer, and simulated-network test suite (D68):
- **Partner as a real second Samus (#10):** Added `module/partner_body.c` (`docs/design/partner-body.md`) running MZM's own `SamusUpdate()`, read-only collisions (skipping screw/speedboost room-block mutations), and `SamusUpdateGraphicsOam()` / `SamusUpdatePalette()` on an isolated Samus state copy in 0-wait-state `COOP_EXT_RAM`. Saves/restores `gSoundQueue` + track headers, equipment (synthetic `currentEnergy = 999` with partner's suit/abilities), screen shake, and scratch globals for zero leakage to local Samus. Appends an 8-frame redundant GBA button history tail to `Fast.PRES` (`PROTOCOL = 13`, `COOP_VERSION = 25`), falls back cleanly to `CoopLink.partner` during door fades/elevators/cutscenes/saving/dying, and snaps back on drift > 48 px or external-force poses.
- **Partner-body rollback & free-cycles window (#11):** Added 32-frame snapshot ring (`COOP_BODY_RING = 32`) + 32-entry button ring (`COOP_INPUT_HIST = 32`, `u32 confirmedMask`) in `module/partner_body.c` (`docs/design/rollback.md`). When *Partner ahead* is on (`COOP_BODY_ROLLBACK`), simulates up to 16 frames ahead from `rttFrames/2 + buttonAge`, rewinds and re-runs when newly arrived confirmed buttons differ from predicted inputs (computing OAM/palette only on the final rendered frame), and applies 5/8 visual ease-out up to 4 blocks. Added `COOP_EXT_H_FREE` (`patches/mgba.patch`, `COOP_EXT_VERSION = 5`) suspending GBA cycle/event charging (capped at 500k cycles) during partner-body steps so Kraid boss fight timing/slowdowns stay untouched. Cuts drawn-position error by 2.4–4.2× vs D65 across 60–300 ms RTT + 2–3% burst loss with 0 drift snaps.
- **Adaptive jitter buffer & netplay suite (#13):** Ported SOTN Co-op's `Playout` jitter buffer (`web/src/link/playout.ts`: 80th-percentile jitter, 100 ms cap, 0.3 s hitch rebase, frame-locked `PRES` + `SNAP` sequence numbers) and seeded `netsim` simulator (`web/src/link/netsim.ts`: `lan`, `city`, `country`, `transatlantic`, `wifi`, `cellular`, `playtest` profiles). Added **Simulate lag** debug setting (`web/src/settings.ts`) and `?netsim=<profile>` URL param (`web/src/play/lobby.ts`), `simLinkedPair` (`harness/lib.ts`), and `harness/tests/netplay.ts`, `partner_body.ts`, and `rollback.ts`.
- **Pre-rollback foundation (#41):** Moved module `.bss` (`gCoopState`, boss HP rows, partner body & rollback ring) from EWRAM tail to `COOP_EXT_RAM + 0x100` (~255.75 KB free, 0 wait states), expanded `COOP_MAILBOX_MAX` to `0xD00`, and decoupled predicted draw coordinates (`partnerDrawX/Y/Valid`) from authoritative `partner.data.x/y`.
- **Harness fix:** Closed dangling 5-minute seed-switch timer in `pure.ts` and added `process.exit(0)` in `harness/run.ts` `--child` workers.

## [0.1.2] - 2026-12-06

Randomizer softlock fix, security & relay hardening, and third-party license notices:
- **Randomizer (#32):** Fixed ability-swap cycle softlocks and infinite item respawns by wrapping all 14 ability sprites (including all 11 Chozo statues and their balls/parts) with virtual equipment bit projection; added Deorem second-location (Brinstar room 19) support; fixed per-frame `bannerTimer` decay; replaced hardcoded ROM table offsets in `web/src/rando/rom.ts` with generated ELF symbols (D24).
- **Security & protocol hardening (#23):**
  - **mGBA extension bank (`patches/mgba.patch`):** Fixed `uint32_t` wraparound overflow in `COOP_EXT_OP_COPY`, capped `_coopExtList` loop at 64 objects (prevents 65,535-iteration DoS), and clamped fade level to `<= 32`.
  - **Module ROM pointer checks:** Validated wire-supplied OAM/graphics pointers in `partner.c`, `shots.c`, `enemies.c`, and `bosses.c` (with a 0-wait-state `CoopCopy32` keeping Kraid guest lag green); fixed shot priority wraparound.
  - **Wire protocol & host:** Validated `helo.suit` (integer), `helo.host`, `rules` schema (host-only, clamped), `pull` scene allowlist, `pulled` single-extension guard, `PONG` echo matching, `hit`/`blocks` role checks, `blocks?` rate limit, and bounded `outbox`/`partnerItems`/`never_reform` maps; clamped predicted `x/y >= 0`.
  - **Bug-report relay (`tools/report-relay/worker.js`):** Rebuilt and redeployed so the Worker constructs the Resend email (`from`, fixed `to`, `[MZM]` subject) server-side from raw base64 + metadata headers, validates base64 & byte limit in a `TransformStream`, enforces per-IP rate limiting, and never reflects raw Resend error bodies.
- **Joint saves (#38):** Cached partner presence per room in `JointSave` so saves aren't dropped if the saver leaves the room before `saved` arrives, and waited for an empty command outbox before queuing `COOP_CMD_SAVE`.
- **Third-party licenses (#30):** Added `licenses/` (MPL-2.0 for mGBA with source-offer notice, MIT for Archipelago MZM, MZMR, and Emscripten), copied into `dist/licenses/`, and updated Help -> About with AGPL-3.0 and source links.

## [0.1.1] - 2026-12-06

Playtest showstoppers, memory/save reliability, and test-gate fixes:
- **Online WebRTC (#31):** Fixed `joinRoom()` dropping every online session after 25 seconds; hardened `hostRoom()` against bad/stale offers and `RTCPeerConnection`/`EventSource` leaks; fixed `normalizeCode()` mapping `O`/`I` to invalid characters.
- **Enemy sync (#33):** Guests can now freeze Rippers and Metroids with 0-damage Ice Beam hits; fixed killed enemies resurrecting under latency during hold window; included `PSPRITE_MULTIPLE_LARGE_ENERGY` in drop detection.
- **Escapes (#34):** Fixed permanent escape-retry softlock after failing an escape aboard the ship; gated escape broadcasting to `GM_INGAME`.
- **Shared hatches (#35):** Locked boss and ambush lockdown doors (`HATCH_LOCKED`) are no longer unlocked when your partner opens a hatch in the same area.
- **Memory & WASM safety (#36):** Fixed 12–16 MB ROM memory leak on every `mzc_destroy()`; guarded `newGame`, `saveData`, and double-`destroy()`; fixed lobby seed-switch double-free/race.
- **AI swaps & warps (#37):** Saved/restored `gEquipment.grabbedByMetroid` in `aim.c` and `gSamusDataCopy`/`gSamusWeaponInfo` in `bosses.c`; merged never-reform blocks in `CoopGoTo()`; hardened `CoopRoomDoor`, `CoopWarp`, and `CoopReviveFrame` bounds/reset paths.
- **Saves, ROM drop & UI (#38, #39):** Awaited `kvDelete()` before reload, cached IndexedDB handle, only advanced save checksum after `kvSet` succeeds, awaited quit saves, added focus/cancel fallback to `pickFile()`, cleaned up `window` drag/drop listeners and cached-ROM patch error recovery; enabled **Saving refills partner** (`saveRefill`), fixed warp hint (`L`, not `R`), wired `F1` couch audio swap, fixed sparse gamepad slot indexing, fixed `$`-pattern JSON corruption in F9 notes, and prevented duplicate partner-left toasts.
- **Build & test gates (#29, #40):** Fixed `module/Makefile` stale-object and orphan-`.d` hazards; fixed `make_patch.ts` `gCoopAIOriginal` overflow guard; made `browser_smoke.ts` exit non-zero on errors/failed joins; updated `harness/run.ts` cache hash (`*.json`, `mzcore.js`, `patches/mgba.patch`) and `rando.ts` `needRom()`.

## [0.1.0] - 2026-12-06

Initial prototype (M0–M4, M6 bosses, M7 in-app randomizer & bug-report relay):
- Online (WebRTC) and couch co-op in the browser, with local ROM patching and mGBA + extension bank.
- Shared upgrades, tanks, explored map, hatches, broken blocks, regular enemies, bosses (including Ruins Test), escapes, joint saves, revives, and warp-to-partner (`L` on the map).
- Built-in randomizer (split pools, Archipelago logic, MZMR locations, spoiler log, per-seed saves).
- F9 emailed bug reports through the Cloudflare Worker relay.
