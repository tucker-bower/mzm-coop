# Changelog

All notable changes to Zero Mission Co-op are documented here and published as [GitHub Releases](https://github.com/tucker-bower/mzm-coop/releases).

- **Live release:** https://tucker-bower.github.io/mzm-coop/
- **Dev preview (`main`):** https://tucker-bower.github.io/mzm-coop/dev/

## [Unreleased]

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
