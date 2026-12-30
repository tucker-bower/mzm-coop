# Research

What we learned about the game, the emulator and the tools. Each finding says how we know it.

## Addresses

Every address, size and offset the TypeScript uses is generated into `web/src/generated/game.ts` from the decompilation (D24): look there, not here. Notes on a few:
- `gSamusData` is 30 bytes to GCC, 32 in the game (agbcc pads every struct to 4; D28). x and y are in sub-pixels (÷4 for pixels, ÷64 for blocks).
- `gSamusPhysics` holds ROM pointers to this frame's graphics and OAM, so they're valid in the partner's game too.
- `gBg1XPosition`, `gBg1YPosition`: the camera, in sub-pixels.
- `gMainGameMode` 5 (`GM_MAP_SCREEN`) is also the status screen a major item opens after its banner.

Keys (GBA bit order): A 0, B 1, Select 2, Start 3, Right 4, Left 5, Up 6, Down 7, R 8, L 9.

## Hook sites

`tools/make_patch.ts` finds both from function symbols and prints them.

| Hook | Pointer at | Retail value | What it is |
|---|---|---|---|
| `ingame_frame` | 0x08000294 | 0x080003CC | the `GM_INGAME` entry of `agbmain`'s jump table (the switch with a case per game mode; `agbmain` has a second, 9-case switch) |
| `ingame_vblank` | 0x0800C730 | 0x0800CA6D | the literal `VBlankCodeInGame` in `SetVBlankCodeInGame`. 0x0800C720 next to it is `VBlankCodeInGameLoad`: the first attempt hooked that by mistake, and the patch guard caught it |

## Free space

- **ROM:** the game is 8 MB. Anything from 0x08800000 is ours, and the ROM is padded with 0xFF to a whole MB.
- **EWRAM 0x0203F300-0x0203FFFF:** test `memory` paints the space around the mailbox and module RAM, warps through rooms in all seven areas (80+), plays each a little, and checks nothing was written. Not yet checked: saving, cutscenes, the escape sequences.
- **OBJ VRAM and palettes: nothing is free everywhere.** OBJ tiles 512-1023 are eight 2 KB sprite graphics slots, two rows of 32 tiles each, loaded per room from the spriteset (`gSpritesetSpritesId`, `gSpritesetGfxSlots`; a graphic bigger than 2 KB fills the next slots too: its LZ77 header in `sSpritesGraphicsPointers` gives the size). Slot *s* uses palette 8 + *s*. Palettes 6 and 7 are not free: a frozen enemy uses palette 15 − (slot + offset), wrapping to 7 and 6. Slot 6 also holds the item banner's graphics. Rows 28-31 (the first build's choice) are slots 6-7: enemies drew from the partner and vice versa.
- **Free tiles in Samus's own sheet.** Samus's graphics are per pose: shoulders from row 0's tile 0, legs from its tile 20, torso from row 1's tile 0, lower body from its tile 20. The largest are 14, 12, 8 and 6 tiles (the decomp's `samus_graphics.c`, every pose of every suit). So row 0's tiles 14-19 and 28-31 and row 1's tiles 12-19 and 26-31 are never written: the partner's marker uses 14-15 in both rows (D48). OBJ palettes 1-5 are all used in some room, and 6-7 are the freeze palettes, so the marker uses palette 0, Samus's.
- **Free slots per room** (all 340 rooms, by the spriteset): 286 rooms leave two or more free; 32 leave one; 22 leave none, mostly boss rooms, Tourian, Crateria and Chozodia.

## The font

A 4bpp sheet at ROM 0x415460. Glyph *c*'s top tile is *c*, its bottom tile *c* + 32, 16 px tall. Widths in bytes at 0x40D7B0. Codes from the decomp's `charmap.txt`: space 0x40, `!`-`/` 0x41-0x4F, digits 0x50, `:` 0x5A, `?` 0x5F, A-Z 0x81, a-z 0xC1. Pixel 1 is the outline, 4 the fill. There are no `<`, `>`, `_` or arrows below 0x200.

## Game behaviour

- On a new file, the game is in play (mode 4, sub 2) for about three seconds before the intro text (mode 10). Samus ignores the pad for about a second after the intro.
- The first room's right side is a wall, so tests walk left.
- **Pickups:** a tank's capacity is added the moment Samus touches it, but it enters `gItemsCollected` only once the banner is dismissed with A. A major item's banner then opens the status screen (`GM_MAP_SCREEN`), and only there is the item switched on (`suitMiscActivation`); A closes it. The module reports items from the collected list, so a tank is reported after its banner.
- **Sprites:** `SpriteUpdate` runs every existing sprite's AI every frame, on screen or not (unless Samus is in a pose that stops sprites). `SpriteCheckOnScreen` then sets the on-screen bit from this game's camera. `struct SpriteData` (56 bytes) holds no RAM pointers, so a slot copies between games whole. Damage: `ProjectileDealDamage` (and the ice beam's twin) lowers health, or sets `SP_DESTROYED` and pose 98; the dying sprite becomes its drop in the same slot. A green Skree (Brinstar room 4, on the ceiling at x 9, 12 and 39) dives at Samus about 30 frames after she's beneath it: the enemy tests use it.
- **Ability items check the equipment only when they spawn.** The Morph Ball, Charge Beam and Power Grip sprites, and a Chozo statue's ball, kill themselves in their init if Samus owns their item; nothing checks again. An item the partner takes while you're in its room stays drawn until the module sends it to its own "taken" pose (`item_taken.c`, #49). Each one's flashing pose removes it once `gPreventMovementTimer` is below `SAMUS_ITEM_PMT - 1`, which is at once when no banner holds the game. Statues poll their behaviour every frame and settle by themselves.
- **An item's banner holds the game with `gPreventMovementTimer`:** the banner sets it to `SAMUS_ITEM_PMT` (1000) every frame and the main loop runs no `SamusUpdate` while it's nonzero, so the buttons are ignored. The partner body (`partner_body.c`) can't see the item that set it. It resyncs when the timer starts or stops in the partner's presence (#50).
- **Morphing** needs a fresh Down press while crouching, with `SMF_MORPH_BALL` in `suitMiscActivation` (owned is not enough).
- **Room loading by door:** setting `gLastDoorUsed`, `gCurrentArea` and `gSubGameMode1 = 0` makes the game load the door's `sourceRoom`, its own way. Doors are 9-byte structs stored 12 apart. This is the module's warp. The load (`InitAndLoadGenerics`) takes ~8 frames and shows BG3 and the sprites through them, unless it's the pause screen's, a cutscene's or a file's load (then `DISPCNT` is 0): a door's fade leaves the background palettes black but the door transition's rows, its picture on BG3 (tile 0x60 everywhere but the hatch) and hardware OAM empty-ish. A load started from play, the map or a death without that showed the new room's tiles lit for 4-5 frames (#51, #54); `world.c`'s `HideForLoad` puts the screen in that state first. Mean brightness through a door's load is ~5 of 255 (`loadBrightness` in `harness/lib.ts`).
- A savestate resumes the CPU wherever it was, including inside our module. After the module is rebuilt, an old state runs into the wrong code, and the game soft-reset (DECISION_LOG D19).

## The emulator

- mGBA at 134f589 builds with Emscripten once given `-D_GNU_SOURCE -include limits.h`. Its default logger prints every DMA, so the adapter installs a quiet one.
- Headless in Node it runs at about 40× real time on this machine (WSL2).
- `skipBios` with the high-level BIOS: no BIOS file needed.
- **Finding where the time goes:** store to the bank's CLOCK before and after a piece of module code, add the differences up in the bank's RAM, and read them from the harness each frame (a frame is 280,896 cycles). For a retail figure, load a co-op game's state into the retail ROM and point `gVBlankCallback` back at the game's `VBlankCodeInGame`. Boss fights are where it matters: anything done per sprite runs twenty times a frame at Deorem (#66).

## Releasing on GitHub Pages

- **A release tag on a commit Pages has already deployed can leave the live site unchanged, with a green run.** v0.6.0 was tagged five days after its commit had deployed from `main` (when the newest tag was still v0.5.1). The tag's Site run built the right page and reported success, but over 20 minutes later Pages still served the earlier files, uncached pages included. Likely cause, not confirmed: `actions/deploy-pages` identifies a deployment by its commit (`GITHUB_SHA`), so Pages takes the second as already done. A re-run uses the same commit, so it probably won't help.
- What to do: after tagging, check the live `main.js` for text new in the release, not just the run's result. If it's old after the 10-minute cache, merge any commit to `main`: it deploys under a new commit, and `/` is built from the newest tag.

## Existing co-op (the survey that picked this game)

- *A Link to the Past*: ALttPO, working online co-op. Why we shelved ALttP.
- *Zero Mission* and *Fusion*: bizhawk-co-op shares items, health and ammo by script. Fusion's version also shows players roughly. No co-op draws a real second Samus or plays in the browser.

## Public services and the core (2026-12-28)
- **ntfy.sh refuses publishes from web pages** since 16 Dec 2026: 403 `{"code":40399,"error":"blocked"}` for any request with `Sec-Fetch-Site: cross-site` (every browser sends it; a page can't drop it, no-cors GETs included). Subscribing still works. It's their abuse policy: don't route around it. Room codes now meet on our own relay (D76).
- **mGBA's master volume comes from `core->opts.volume`**, which `mCoreLoadConfig` leaves at 0 unless a config sets it: a silent core. `mzc_create` sets it (#47).
- **Muting MZM's music but not its sound effects** (trailer footage): zero `unk_5` (volume) of each live `TrackVariables` (stride 0x50) of `gTrackData0`, and set bit 4 of its `unk_0`. The other track groups (gTrackData1-8) are sound effects.
