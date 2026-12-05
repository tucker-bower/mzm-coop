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

- **Core** (`core/`): mGBA built to WebAssembly by `core/build.sh`, wrapped by `core/coop_core.c`. The `mzc_*` API covers lifecycle, a frame with keys, video, audio, memory regions, savestates and battery saves. `web/src/core.ts` is the TypeScript side: `Core.newGame(rom)` returns a `Game`.
- **Module** (`module/`): C and a little assembly, compiled against the decompilation's headers by `module/build.sh` and linked at 0x08C00000. It runs inside the game:
  - `CoopFrame`, each in-game frame (hooked into the main loop's in-game case): copies this Samus's data, physics, palette and camera into the mailbox's `self`.
  - `CoopVBlank`, each in-game vblank: calls the game's own vblank handler, then `DrawPartner`. That draws `partner` from the mailbox, if she's in this room and on screen.
- **Patch** (`tools/make_patch.ts` writes `web/public/coop.patch.json`; `web/src/patch.ts` applies it): pads the ROM to a whole MB, places the module, and swaps each hook's pointer, keeping the old one in the module's chain slot.
- **Mailbox** (`web/src/link/mailbox.ts`): the module's header at 0x08C00000 lists the offsets of every field, so the host reads them rather than hard-coding them.
- **Host** (`web/src/link/host.ts`): `CoopHost.step(keys)` runs one frame, writes the options, sends this player's presence and a ping each second, and writes the newest partner presence (tinted to their suit colour) into the mailbox. A partner unheard for two seconds is cleared.
- **Progress** (`web/src/link/progress.ts`): watches `gEquipment` and the collected-items list between frames, sends what this player gained, and applies the partner's gains when the game is next in play (M2).
- **Link** (`web/src/link/`): `protocol.ts` defines the messages and `localPair()`; `rtc.ts` is WebRTC with ntfy.sh signalling. See [link-protocol.md](link-protocol.md).
- **Page** (`web/src/main.ts`, `ui/`, `play/`): the ROM drop, the app loop, menus and the play session.

## Memory

| What | Where | Size |
|---|---|---|
| Module code | ROM 0x08C00000 | ~1.5 KB |
| Mailbox (`CoopLink`) | EWRAM 0x0203F300 | ~0x290 |
| Module RAM | EWRAM 0x0203F900 | 0x700 reserved |
| Partner graphics | OBJ VRAM tile 896 up (rows 28-31) | 4 KB |
| Partner palettes | OBJ palettes 6 and 7 | 64 B |
| Partner OAM | hardware OAM from `gNextOamSlot` | up to ~20 entries |

`CoopLink` is `magic, version, size, frame, options, palBody, palAlt, partnerOamCount, pad`, then `self` and `partner`. Each is a `CoopSamus`: `valid, area, room, onTop, paletteSize, frame, camX, camY`, then `SamusData` (30 bytes), `SamusPhysics` (0x78 bytes) and 32 palette colours.

## The page

- `main.ts`: loads the core and patch, asks for the ROM (first visit) or takes it from IndexedDB, identifies it (retail by SHA-1; any other `BMXE` counts as randomized or modified), patches it, and runs the main menu loop.
- `ui/app.ts`: one 480×270 surface scaled to the window (whole multiples where it fits), stepped at the GBA's 59.73 Hz. `App.run(screen)` runs one screen until it returns a result, like a function call. The backdrop is a hidden game running the title screen.
- `ui/surface.ts`: pixels, panels and text in the game's font. `ui/widgets.ts`: the list (rows, values, scrolling, mouse), help bars and button hints. `ui/screens.ts`: main menu, settings, text entry, wait, message and help screens. `ui/input.ts`: keyboard, gamepads and mouse, menu actions and GBA keys.
- `settings.ts`: every setting's definition (`ADVENTURE`, `PLAYER`), presets and preset codes, kept in `localStorage`.
- `play/session.ts`: the play screen for one or two games. It steps each game with its seat's device, pumps local links, plays audio, saves, and draws the partner finder and the co-op menu. `play/audio.ts` schedules each game's samples into Web Audio.

## Testing

- `npm test` (`harness/run.ts`): 18 tests in Node, headless, at about 40× real time. Pure ones need nothing. Game ones need `roms/mzm_us.gba` and are skipped without it.
- `npm run smoke` (`tools/browser_smoke.ts`): drives the built page in headless Chromium and saves screenshots to `.env/out/web/`. With `-- --online` it links two tabs through the real signalling server.
- `npm run typecheck`.
