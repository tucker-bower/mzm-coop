# Research

What we learned about the game, the emulator and the tools. Each finding says how we know it.

## Addresses (USA, from the decompilation's symbols, checked in the running game)

| Symbol | Address | Notes |
|---|---|---|
| `gMainGameMode` | 0x03000C70 | 0 soft reset, 1 title, 3 file select, 4 in game, 10 cutscene |
| `gSubGameMode1` | 0x03000C72 | 2 = playing |
| `gCurrentArea`, `gCurrentRoom` | 0x03000054, 0x03000055 | |
| `gSamusData` | 0x030013D4 | 30 bytes; x at +0x12, y at +0x14, in sub-pixels (÷4) |
| `gSamusPhysics` | 0x03001588 | 0x78 bytes, ROM pointers to this frame's graphics and OAM |
| `gEquipment` | 0x03001530 | 20 bytes |
| `gSamusPalette` | 0x030053E0 | `gSamusPaletteSize` bytes, up to 64 |
| `gNextOamSlot` | 0x03001382 | u8 |
| `gBg1XPosition`, `gBg1YPosition` | 0x030013B8, 0x030013BA | camera, sub-pixels |

Keys (GBA bit order): A 0, B 1, Select 2, Start 3, Right 4, Left 5, Up 6, Down 7, R 8, L 9.

## Hook sites

| Hook | Pointer at | Retail value | What it is |
|---|---|---|---|
| `ingame_frame` | 0x08000294 | 0x080003CC | the in-game case in the main loop's jump table |
| `ingame_vblank` | 0x0800C730 | 0x0800CA6D | `VBlankCodeInGame` in the vblank callback table. 0x0800C720 next to it is `VBlankCodeInGameLoad`: the first attempt hooked that by mistake, and the patch guard caught it |

## Free space

- **ROM:** the game is 8 MB. Anything from 0x08800000 is ours, and the ROM is padded with 0xFF to a whole MB.
- **EWRAM 0x0203F300-0x0203FFFF:** painted with a pattern, then played from the title into the game and through rooms; untouched. Not yet checked: saving, the map screen, bosses, cutscenes, other areas. A test now runs ten seconds in game and checks the mailbox survives.
- **OBJ VRAM rows 28-31, palettes 6-7:** empty in Brinstar's first rooms by scanning VRAM and OAM each frame. Not yet checked: boss rooms, other areas.

## The font

A 4bpp sheet at ROM 0x415460. Glyph *c*'s top tile is *c*, its bottom tile *c* + 32, 16 px tall. Widths in bytes at 0x40D7B0. Codes from the decomp's `charmap.txt`: space 0x40, `!`-`/` 0x41-0x4F, digits 0x50, `:` 0x5A, `?` 0x5F, A-Z 0x81, a-z 0xC1. Pixel 1 is the outline, 4 the fill. There are no `<`, `>`, `_` or arrows below 0x200.

## Game behaviour

- On a new file, the game is in play (mode 4, sub 2) for about three seconds before the intro text (mode 10). Samus ignores the pad for about a second after the intro.
- The first room's right side is a wall, so tests walk left.
- A savestate resumes the CPU wherever it was, including inside our module. After the module is rebuilt, an old state runs into the wrong code, and the game soft-reset (DECISION_LOG D19).

## The emulator

- mGBA at 134f589 builds with Emscripten once given `-D_GNU_SOURCE -include limits.h`. Its default logger prints every DMA, so the adapter installs a quiet one.
- Headless in Node it runs at about 40× real time on this machine (WSL2).
- `skipBios` with the high-level BIOS: no BIOS file needed.

## Existing co-op (the survey that picked this game)

- *A Link to the Past*: ALttPO, working online co-op. Why we shelved ALttP.
- *Zero Mission* and *Fusion*: bizhawk-co-op shares items, health and ammo by script. Fusion's version also shows players roughly. No co-op draws a real second Samus or plays in the browser.
