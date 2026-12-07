# Changelog

All notable changes to Zero Mission Co-op are documented here and published as [GitHub Releases](https://github.com/tucker-bower/mzm-coop/releases).

- **Live release:** https://tucker-bower.github.io/mzm-coop/
- **Dev preview (`main`):** https://tucker-bower.github.io/mzm-coop/dev/

## [Unreleased]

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
