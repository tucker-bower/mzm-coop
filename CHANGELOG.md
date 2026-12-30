# Changelog

All notable changes to Zero Mission Co-op are documented here and published as [GitHub Releases](https://github.com/tucker-bower/mzm-coop/releases).

- **Live release:** https://tucker-bower.github.io/mzm-coop/
- **Dev preview (`main`):** https://tucker-bower.github.io/mzm-coop/dev/

## [Unreleased]

- Boss fights no longer run in slow motion with two players (#66, D79): Deorem (both places) and Ridley lagged on 20-50% of frames for the module's per-part work, which is now in the emulator's free-cycles window. Test `boss_speed`.

- **A Metroid is one enemy, frozen or not (#64, D80):** freezing changes its sprite's id, which the module took for a new enemy. Its health no longer doubles each time it thaws, both players' missiles come off it, and either player's kill holds in both games. A waiting Space Pirate that joins the hunt had the same doubling.
- **Rooms that lock until their enemies are dead unlock for both players (#65, D80):** Tourian's six Metroid rooms, the Long Beam's Dessgeega, the bugs, Kraid's Baristutes and the caterpillars.
- **A Metroid that holds you lets go for your own bombs, whichever player you are (#73, D81).** It takes hold of whoever it touches, slows only them, and lets go if they fall or leave. Before, one holding the guest ignored the guest's bombs, or drained them without ever taking hold.
- **Enemies that wait to be on screen wake for either player (#74, D81):** Metroids, Skrees, the Long Beam's Dessgeega, Polyps, Rinkas, cannons and black Space Pirates. Enemies off the authority's screen can also touch the guest now; before, they passed through.
- An enemy a guest kills no longer comes back for a moment on a slow connection before its drop appears.

## [0.6.0] - 2026-12-24

Back up and restore every world (#43, D75):
- **Settings → Saves:** *Back up all worlds* downloads one JSON file with each world's progress (couch player 2's too), World settings, and randomizer seed and settings; never the ROM. It shows how long ago the last backup was. *Restore from a backup* (or Select World's import) brings them back in any browser.
- Restoring asks before replacing different progress, and refuses a damaged file whole (checksum).
- The page asks the browser for persistent storage when a world is saved.
- README and Help no longer point to the *Your saves* menu that v0.5.0 removed.

## [0.5.1] - 2026-12-08

Removed the World settings presets framework (D74):
- **World settings cleanup:** Deleted the `Presets` tab, `BUILT_IN_PRESETS`, custom saved presets, and `MZC1-*` preset codes from `web/src/settings.ts`, `web/src/ui/screens/settings.ts`, `web/src/play/report.ts`, and `harness/tests/pure.ts`.
- **Direct tabs:** World settings now open straight onto **Co-op** and **Challenge**, with the confirm action (`Continue to Lobby` / `Start game`) at the top and `Reset to defaults` at the bottom of each tab, plus a shorter `worldRulesSummary` (`Medium, Shared items, Revive on`).

## [0.5.0] - 2026-12-08

World settings per save, streamlined menus, Couch Co-op controller join, auto-skip boot, quiet per-world randomizer ROMs, and live pixel button prompts (#42, D73):
- **World saves & menu restructure (#42, D73):**
  - Renamed *Adventure settings* → **World settings** (scoped per `WorldSave` in IndexedDB with non-destructive migration of legacy `sram:*` and `*:rando:*` keys via `web/src/play/worlds.ts`) and *Your settings* → **Settings**.
  - Trimmed main menu to 6 items (*Host online*, *Join online*, *Couch co-op*, *Play solo*, *Settings*, *Help*); moved **Change ROM** inside *Settings → You*.
  - Added `SelectWorldScreen`, `NewWorldScreen` (one-time Standard vs Randomizer choice when creating a world), and `web/src/play/world_picker.ts` (`.sav` import with File A/B/C detection, export, spoiler log download, rename, delete).
  - Exported agbcc-aligned `struct Sram` / `struct SaveFile` offsets in `module/sram_exports.c` (`-mstructure-size-boundary=32`, D24) so save cards display live area, energy, and playtime directly from 32 KB `.sav` files.
  - Extended `HELO` (`web/src/link/protocol.ts`, `host.ts`) with validated `worldId` and `worldName`; joiners see host's World settings clearly (read-only in lobby and mid-game menu) and auto-match returning saves.
- **Quiet per-world randomizer ROM lifecycle:**
  - Never modifies or deletes the player's original ROM (`kvGet("rom")`); derives and quietly caches per-world randomized ROMs under `world:<id>:rom` (validated against `RANDO_VERSION`, `settingsTag`, and `patch.source`) and deletes them automatically in `deleteWorld()`.
  - Joining a host's randomizer world automatically and silently generates the matching randomized ROM from the joiner's original ROM using `HELO.rando` + `HELO.randoSettings` with zero extra prompts.
- **Auto-skip boot (`web/src/play/boot.ts`):**
  - `bootToGameplay()` steps headless past MZM's title screen, File Select (selecting Normal on new files), ship landing, and visor close-up straight onto playable Brinstar / save rooms (`GM_INGAME` + `SUB_GAME_MODE_PLAYING`), removing the redundant *Skip the intro* toggle.
- **Couch Co-op join screen (`web/src/ui/screens/couch_join.ts`):**
  - Interactive P1 / P2 controller join screen: pressing Confirm claims a slot (showing controller type & suit colour), pressing Cancel on a joined controller un-joins and frees it to switch controllers; supports keyboard and shared-keyboard fallback.
- **Dynamic controller detection & native-pixel button prompts (`web/src/ui/input.ts`, `glyphs.ts`, `widgets.ts`):**
  - Detects PlayStation (`✕`/`○`/`□`/`L1`/`R1`), Nintendo Switch (Switch OS right-`A` confirm / bottom-`B` cancel, `L`/`R`), Xbox fallback (`A`/`B`/`X`/`LB`/`RB`), and Keyboard keycaps (`ENTER`/`ESC`/`Q`/`E`/`M`/arrows) live as devices switch.
  - Replaced hardcoded `L`/`R` tab headers in `SettingsScreen` / `HelpScreen` and all bottom hints with live pixel glyphs.

## [0.4.0] - 2026-12-07

Partner's sounds, configurable randomizer settings, milestone design docs, and settings naming polish (#22, #24, #28):
- **Partner's sounds (#22, D71):**
  - Added `module/sounds.c` and `docs/design/partner-sounds.md` to capture whitelisted one-shot Samus, weapon, and drop-pickup SFX from `gSoundQueue[2..8]` inside `CoopVBlank()` before `CoopSoundsPlay()` (guaranteed zero echo, zero local-track clobbering, and zero rollback double-trigger).
  - Attenuated active partner tracks in `CoopSoundsFrame()` via MZM's `unk_3058()` by Chebyshev pixel distance (`<= 120 px: 0x2C`, `<= 240 px: 0x20`, `<= 400 px: 0x14`, `> 400 px` or other room: silent).
  - Added *Your settings → Sound → Partner's sounds* (`partnerSounds`, default On; auto-suppressed on couch when *Couch sound* is *Both*).
  - Bumped `COOP_VERSION = 27`, `PROTOCOL = 14` (`PRES` now 487 bytes); added `harness/tests/sounds.ts`.
- **Randomizer settings & starting items (#28, D72):**
  - Updated `tools/rando/export_logic.py` and `web/src/rando/logic.json` to preserve runtime option predicates (`{ "t": "opt", "name", "min" }`) for Logic (`Simple` / `Normal` / `Advanced`), IBJ (`Off` / `Vertical` / `Full`), Wall jumps (`Off` / `On`), and Hazard runs (`Off` / `Normal`).
  - Added starting-item presets (`None`, `Morph Ball`, `Morph + Bombs`, `Power Grip`) written into `CoopRandoTable` v2 (`startBeams`, `startSuit`) and activated in `module/rando.c` `CoopRandoFrame()` on frame 1 of `GM_INGAME` while preserving split-pool bijection (already-owned starting items spawn collected) and Status Screen toggles.
  - Bumped `RANDO_VERSION = 2` with canonical settings tag in the RNG key; shared and strictly validated `HELO.randoSettings` in `web/src/link/protocol.ts` and `web/src/play/lobby.ts` so joiners match the host's exact seed + settings ROM SHA-1 even on identical seed names; scoped non-default save keys separately.
  - Added `web/src/ui/screens/rando_settings.ts`, wired into `web/src/play/rando_menu.ts` and spoiler logs, and verified across all 144 option combinations (720/720 seeds) plus end-to-end harness tests (`harness/tests/rando.ts`, `harness/tests/pure.ts`).
- **Milestone design docs (#24):** Added milestone design docs with testable acceptance criteria for M0–M7 (`docs/design/M0-core-and-toolchain.md` through `docs/design/M7-release.md`), linked from `docs/ROADMAP.md` and `docs/design/README.md`.
- **Settings naming:** Renamed `"Partner ahead"` to `"Rollback netcode"` in UI (`web/src/settings.ts`, keeping internal `id: "predict"` so saved settings persist), docs, and tests.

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
