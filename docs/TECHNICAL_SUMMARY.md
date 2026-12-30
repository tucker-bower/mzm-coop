# Technical summary

How Zero Mission Co-op works, as built. Why it's this way is in [DECISION_LOG.md](DECISION_LOG.md); what we learned about the game is in [research.md](research.md).

## The pieces

```
 player's ROM ──► patch.ts ──► co-op ROM ──► mGBA (wasm) ──► game A ─┐
 (IndexedDB)      (+ module)                                         │ mailbox in EWRAM
                                                                     ▼
                         CoopHost (TypeScript, between frames) ◄── module (C, in the ROM)
                              │  ▲
                 PRES/PING ───┘  └─── PRES from the partner
                              ▼
                     Link: WebRTC (online) or localPair (couch, tests)
```

- **Core** (`core/`): mGBA built to WebAssembly by `core/build.sh`, wrapped by `core/coop_core.c`. The `mzc_*` API covers lifecycle, a frame with keys, video, audio, memory regions, savestates and battery saves. `web/src/core.ts` is the TypeScript side: `Core.newGame(rom)` returns a `Game`. Our mGBA has an **extension bank** (`patches/mgba.patch`, D49, [design](design/extension-bank.md)): 512 KB at 0x01000000 with its own sprite tiles, palettes and objects drawn with the game's, a command processor (copies, whole sprite frames, remaps) that costs the game no time, RAM for the mod, a cycle clock, and a window where the mod's code runs with no wait states (D51).
- **Module** (`module/`): C and a little assembly, built with `make` against the decompilation's headers and symbols (`module/build.sh`), linked at 0x08C00000. A file per feature:
  - `coop.c`: the mailbox header, `CoopFrame` (each in-game frame, hooked into the main loop's in-game case: run the host's commands, report progress, write this Samus's presence; the map-screen, demo and game-over cases have hooks too) and `CoopVBlank` (the game's vblank handler, then the drawing).
  - `partner.c`: draws the partner from the mailbox in the extension bank (their own sheet and palettes: every room, nothing of the game's touched), and recolours both Samuses to their suit colours.
  - `ext.c`: the extension bank's drawing each vblank, as commands (D49).
  - Through a door, `CoopVBlankLoad` (the game's loading-time vblank, hooked) draws the partner on through your room's fade out and the next one's fade in, the bank's palettes faded to the level the game just applied (D52).
  - `progress.c`: reports this file's collected items and abilities as events; adds the partner's, idempotently, with the game's own side effects (D26).
  - `item_taken.c`: an ability the partner took leaves this room too: its sprite (the Morph Ball, Charge Beam, Power Grip, a Chozo statue's ball), still waiting to be taken, is sent to its own "taken" pose, from `rando.c`'s wrapper (#49, D78).
  - `power_bomb.c`: the partner's power bomb blast plays in your game when you share the room, seen only: its hitbox is kept outside the room and it reveals nothing (D54).
  - `shots.c`: publishes this player's projectiles (frame pointer, position, flips) and Samus's own effects (shot flashes, hit sparks, bombs, trails, charging: D53) with its presence, and draws the partner's after the partner's Samus, as `ProjectileDraw` and `ParticleDraw` do (in the bank, from the game's tiles, or a copy with the partner's own beam loaded, D50). Drawn only: their damage comes from the partner's game (D32).
  - `bosses.c`: one boss, fought together (M6, D36). Boss rooms are shared by room authority; the guest also takes the fight's state and frame counters, so its game runs the same fight. Aggro: the boss's AI runs with the partner's Samus while it's after them. Health: boss functions read our stats rows, scaled by the Difficulty (D37).
  - `damage.c`: Damage taken: rescales each drop in Samus's energy (D37).
  - `save.c`: joint saves: reports a station save; on the partner's, saves this file at their place with `SramSaveFile` (D39). Fills both first, with "Saving refills partner" (D41).
  - `revive.c`: a death held short of the Game Over while the host decides; a revive loads the partner's room and puts Samus at their place; boss kills shared through presence (D38).
  - `enemies.c`: shared enemies (M4). A guest takes the authority's sprites from the snapshot and reports its own hits; an authority applies the partner's hits with the game's damage code and scales new enemies' health. An enemy that changes its own id while alive (a Metroid freezing, a waiting pirate) stays the same one (`LivingId`, D80).
  - `latch.c`: a Metroid holding one of the two (D81). The game whose Samus it touches, or whose bomb frees her, decides; a guest reports it as a hit (`COOP_HIT_LATCH`, `COOP_HIT_UNLATCH`).
  - `on_screen.c`: in the authority's game, enemies that wait to be on screen count the partner's screen too (D81).
  - `locked_rooms.c`: a room locked until its enemies are dead unlocks once its event is set, even if this game never ran the last death (D80).
  - `escape.c`: escapes together (D46): one timer, the ships wait for both.
  - `aim.c`: regular enemies go for the nearer Samus (D47).
  - `broken_blocks.c`: the partner's never-reform blocks into this game's lists (D45).
  - `map_partner.c`: the partner on the pause map (D44), drawn from the map-screen hook into the last hardware sprite, opposite to your icon's blink, or by its own count on another area's map (D80).
  - `shared_world.c`: the shared world (D43): the partner's events, scenes seen, explored map, hatches and map stations, OR'd in from the host's `COOP_CMD_WORLD`; the HUD minimap redrawn, and opened hatches in this room made plain.
  - `world.c`: `CoopWarp` (any room, through the game's own room load: tests and the D35 pull); going to the partner from the map (L, hooked into the main loop's map-screen case), onto their last spot standing (D40).
  - `rando.c`: the randomizer's abilities (D66): around each sprite that hands one out, swaps what it gave for the seed's item from the table in the ROM (`COOP_RANDO_TABLE`), and the message banner with it.
  - `exports.c` (not linked): struct offsets and enum values for `generated/game.ts`.
- **Patch** (`tools/make_patch.ts` writes `web/public/coop.patch.json`; `web/src/patch.ts` applies it): pads the ROM to a whole MB, places the module, and swaps each hook's pointer, keeping the old one in the module's chain slot. Hook sites are found from the decompilation's function symbols. The patch is committed, with a hash of its sources (D31).
- **Generated symbols** (`web/src/generated/game.ts`, by `tools/gen_game.ts`): every game address, object size, struct offset and constant the TypeScript uses (D24). Committed.
- **Mailbox** (`module/coop.h`, `web/src/link/mailbox.ts`): presence both ways, plus a command ring (host to game) and an event ring (game to host). The module's header at 0x08C00000 lists the offsets, so the host reads them rather than hard-coding them (D25).
- **Host** (`web/src/link/host.ts`): `CoopHost.step(keys)` runs one frame, then: passes progress both ways, sets the suit colours, sends this player's presence and a ping each second, and writes a newly arrived partner presence into the mailbox. A partner unheard for two seconds is cleared. `together.ts` pulls the partner into boss rooms and scenes, and holds this game (doesn't run its frame) while waiting for them (D35). `revive.ts` decides what a death becomes: up beside the partner, down while they fight a boss, or the Game Over (D38). `joint_save.ts` passes station saves to the partner's game, and the session writes saves to the browser at once (D39). `go.ts` says when a partner is linked, for L on the map (D40). `world.ts` reads the shared world's bit sets twice a second and trades what's new (D43); `room_blocks.ts` gives a room's late arrival its blocks (D42) and passes a shared room's block changes live (but not a tank's presence, which follows each game's own items: D79); `never_reform.ts` trades never-reform blocks (D45); `escape.ts` trades escape timers and who's aboard (D46).
- **Randomizer** (`web/src/rando/`, D66): `logic.ts` sweeps the logic (`logic.json`, from the Archipelago world) for what a set of items reaches; `fill.ts` makes a seed by assumed fill and writes its spoiler log; `rom.ts` writes a seed into a copy of the retail ROM (tank blocks, per-area counts, hints, and the abilities' table for `rando.c`) before the co-op patch goes on. `play/game_rom.ts` makes the ROM a game runs from the player's ROM and seed; `play/rando_menu.ts` is the menu. The generators are in `tools/rando/`.
- **Save files** (`web/src/play/saves.ts`): a world's save exported as a `.sav`, or a checked one imported (D41).
- **Backups** (`web/src/play/backup.ts`, `backup_menu.ts`): every world in one JSON file: settings, randomizer seed, both couch saves, never the ROM (D75).
- **Progress** (`web/src/link/progress.ts`): sends the module's item and ability events to the partner; turns the partner's into commands; sends everything again (a `sync`) on link and on each file start (D26).
- **Enemies** (`web/src/link/enemies.ts`, D29, [design](design/shared-enemies.md)): decides who is the room's authority (the senior decides: whoever came in first), sends the authority's shared sprite slots every frame (`SNAP`), writes the newest into a guest's mailbox, and passes the guest's hits back.
- **Link** (`web/src/link/`): `protocol.ts` defines the messages and `localPair()`; `rtc.ts` is WebRTC, signalled through our relay (`tools/signal-relay/`, D76). See [link-protocol.md](link-protocol.md).
- **Page** (`web/src/main.ts`, `ui/`, `play/`): the ROM drop, the app loop, menus and the play session. `play/report.ts`: the F9 bug report, emailed through `tools/report-relay/` (D59, D61); `tools/open_report.ts` unpacks one.

## Memory

| What | Where | Size |
|---|---|---|
| Module code | ROM 0x08C00000 | ~18.6 KB |
| Mailbox (`CoopLink`) | EWRAM 0x0203F300 | 0xA44 of 0xAC0 |
| Module RAM (`gCoopState`) | EWRAM 0x0203FDC0 | 0x220 of 0x240 |
| Partner graphics | extension bank tile rows 0-3 (a Samus sheet) | 4 KB of 128 KB |
| Partner palettes | extension bank palettes 0-1 | 64 B of 2 KB |
| Partner, shot and effect objects | extension bank objects | up to ~60 of 256 |

`CoopLink` is `magic, version, size, frame, options, partnerOamCount, suitSelf, suitPartner`, `role, partnerShotOam, enemyHealth, damageTaken, sharedMask, aggro, bossHere, bossTarget, deathHold, saveBg[8]`, the two rings (`head, tail`, 16 messages of `type` + 7 bytes), then `self`, `partner`, and the enemy `snapshot` (`seq, area, room, spriteset, flags, mask`, 24 sprite slots, then the `CoopBossState` block). Each is a `CoopSamus`: `valid, area, room, onTop, paletteSize, frame, camX, camY`, then `SamusData`, `SamusPhysics`, 32 palette colours, `shotCount, flags, bossEvents, beamLook, particleCount, powerBombs, powerBombX, powerBombY`, up to 16 shots and 8 effects (8 bytes each: `frame` from ROM_START in 24 bits with the status above, `x, y`). Test `memory` walks rooms in every area and checks the game never writes the free space around these.

## The page

- `main.ts`: a bootstrap. It loads the core and patch, asks for the ROM (first visit) or takes it from IndexedDB, identifies it (retail by SHA-1; any other `BMXE` counts as randomized or modified), patches it, and runs the main menu loop.
- `ui/app.ts`: one 480×270 surface scaled to the window (whole multiples where it fits), stepped at the GBA's 59.73 Hz. `App.run(screen)` runs one screen until it returns a result, like a function call. The backdrop is a hidden game running the title screen.
- `ui/surface.ts`: pixels, panels and text in the game's font. `ui/widgets.ts`: the list (rows, values, scrolling, mouse), help bars and button hints. `ui/screens/`: a file per screen (main menu, settings, text entry, wait, message, help). `ui/rom_drop.ts`: asking for the ROM. `ui/input.ts`: keyboard, gamepads and mouse, menu actions and GBA keys, through `controls.ts` (the four rebindable layouts, D56).
- `settings.ts`: every setting's definition (`ADVENTURE`, `PLAYER`), presets and preset codes, kept in `localStorage`.
- `play/lobby.ts`: starting each mode (solo, couch, online host and join) and the handshake.
- `play/session.ts`: the play screen for one or two games. It steps each game with its seat's device, pumps local links, plays audio, saves, and draws the partner finder and the co-op menu. `play/audio.ts` schedules each game's samples into Web Audio.

## Testing

Three tiers (AGENTS.md):
- `npm run test:pure`: settings, protocol, progress union, suit colours, struct sizes. No ROM, no emulator.
- `npm test` (`harness/run.ts`): 170+ tests across 27 files in Node, headless, a child process per file in parallel, skipping what passed on this build. Game tests need `roms/mzm_us.gba` and are skipped without it. Two linked games come from `linkedPair()`; rooms are reached with the module's warp; set-up state is kept as in-memory checkpoints.
- `npm run smoke` (`tools/browser_smoke.ts`): drives the built page in headless Chromium and saves screenshots to `.env/out/web/`. With `-- --online` it links two tabs through the real signalling server.
- `npm run typecheck`; `npm run doctor` for the toolchain.
