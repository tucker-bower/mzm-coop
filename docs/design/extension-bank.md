# The extension bank (D49)

Our mGBA gives the game hardware the GBA doesn't have: 512 KB at 0x01000000 (an address range the GBA leaves unused, so no retail code touches it). The module reads and writes it like any RAM; the core draws its objects with the game's own; and a command processor does the heavy work at once, so the mod's drawing costs the game's CPU next to nothing. The source of truth is `include/mgba/internal/gba/coop-ext.h` in `patches/mgba.patch`; `module/ext.h` mirrors it (test `extension bank layout`).

## Why

The GBA has 128 objects, 32 KB of sprite tiles and 16 sprite palettes, and a room's enemies can take all of them: 22 rooms (mostly bosses') fill all eight sprite graphics slots, and every palette is some sprite's somewhere. Drawing the partner in what was left (D23) failed there, and a marker (D48) was a poor substitute. Running the module's drawing on the game's CPU also costs it time: drawing the partner in Kraid's fight was enough to make the game lag. So the partner, and whatever the mod draws next, gets its own sprite hardware, and its own fast path.

## Layout

| Offset | What | Size |
|---|---|---|
| 0x00000 | Header: magic `CEXT`, version 5, control, object count, FRESH, RUN, REMAP, CLOCK, FAST window, FADE, FREE | 0x2E |
| 0x01000 | 64 palettes of 16 colours | 2 KB |
| 0x02000 | 256 objects: the GBA's attr0-2, then attr3 (tile bits 10-11, palette bits 4-5, FRONT, GAME) | 2 KB |
| 0x02800 | 32 affine matrices (pa, pb, pc, pd) | 256 B |
| 0x02900 | 64 commands of 16 bytes | 1 KB |
| 0x10000 | 4096 4bpp tiles (mapped 2D, 32 to a row, unless control says 1D) | 128 KB |
| 0x40000 | RAM for the mod | 256 KB |

What the mod keeps where (`module/ext.h`): tile rows 0-15 hold four Samus sheets (4 rows each, laid out as Samus's own in OBJ VRAM), palettes 0-7 two per partner. Rows 16-19 hold a copy of the game's beam rows with the partner's beam loaded, and palettes 16-31 a copy of the game's sprite palettes with the partner's beam colours (D50). Rows 20-127, palettes 8-15 and 32-63, and the RAM past its first 128 bytes (each particle slot's last frame and effect, D53) are free for features to come.

## Drawing

- **Objects** are drawn in the same pass as the game's, so layers, priorities, windows, blending and mosaic all apply. At equal priority they're behind the game's objects, as the partner always was; FRONT puts one in front. GAME draws from the game's own tiles and palettes (the partner's shots, in the beams' graphics). There's no per-line object budget, so they never flicker or crowd out the game's.
- **Lifetime** (control PER_FRAME): whoever writes objects sets FRESH; a frame ending without FRESH drops them. The module writes them each vblank, for the next frame, so a feature that stops drawing, or a game mode without our vblank (the pause screen, scenes), leaves nothing behind.
- **Commands** (store n at RUN): `COPY` copies from any address into the bank (graphics from ROM, in no game time); `LIST` draws a sprite frame in the game's own OAM-list format (a count, then attr0-2 per part, relative) at a screen position, with flips, priority, and the tiles and palettes moved into the bank (or GAME); `REMAP` makes GAME lists draw a range of the game's tiles from a copy in the bank instead (the partner's beam, D50). Copies may write anywhere but the header and the commands. The module's whole partner is about ten commands a frame.

## Fades

The game fades a room in and out through a door by fading its palettes in RAM, which the bank's palettes don't share. FADE (a kind and a level, 0-32) fades the bank's palettes by the game's own formulas (`ApplySpecialBackgroundFadingColor`); the module sets it each vblank to the level the game just applied (D52).

## Speed

- **The mod's code runs fast** (FAST_START, FAST_END; D51). The module names its code's cartridge window each frame, and the core fetches instructions there with no wait states, as from IWRAM; the game's own code keeps its cartridge timing. The game runs with the cartridge's prefetch off, so this halves the mod's cost or better: in Kraid's fight the guest's game lagged on a third of its frames for the mod's work, and now lags as little as the game alone (test `bosses`).
- **The mod's bookkeeping is free** (FREE; D68, D79). Between a store of 1 and a store of 0 the core charges the game no cycles, up to 500,000. The module wraps its own work in `CoopFreeBegin`/`CoopFreeEnd` (`ext.h`): the partner's body, the snapshot, presence, drawing, and what goes round each boss part's and enemy's AI. Never the game's own code that we wrap (the AI itself), never a DMA, and never nested: the first End ends it. Without it the big fights ran in slow motion (#66; test `boss_speed`).
- **A clock** (CLOCK): a store there latches the CPU's cycles so far, so the module can time its own code (a frame is 280,896 cycles).

## Everything else

- **States** carry the bank (`core/coop_core.c` appends it to mGBA's state), so a checkpoint, rollback or rewind restores it.
- **The host** reads and writes it as region 1 (`Region.EXT` in `web/src/core.ts`): host-side drawing (names, pings, chat) can go straight in.
- **Other emulators** have no bank: stores go nowhere and nothing is drawn. The patched ROM is only meant for our page.
- **Determinism:** the bank is plain emulated state, and commands run at a store, so both games stay deterministic.

## Acceptance criteria (tests)

- The partner is drawn whole, arm cannon included, in Brinstar's room 10 (every slot the room's) and room 26; the game's VRAM, palettes and OAM are byte for byte a control game's (`presence`).
- The partner's shots are drawn as their game draws them, from the game's tiles (`shots`).
- Kraid's fight runs the same in both games with the partner drawn (`bosses`).
- The bank by itself: magic and version on reset, states keep it, every tile and palette bit, 2D and 1D, behind the game's objects and in front with FRONT, GAME, affine, no per-line limit, PER_FRAME, commands and their guard (`ext`).
