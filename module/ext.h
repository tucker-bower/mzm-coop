/* The extension bank (D49): 512 KB the GBA doesn't have, at 0x01000000, which our mGBA
 * (patches/mgba.patch, coop-ext.h there) maps and draws. This copy of its layout must match
 * that header: test `extension bank layout` checks. docs/design/extension-bank.md. */
#ifndef COOP_EXT_H
#define COOP_EXT_H

#include "types.h"

#define COOP_EXT_BASE 0x01000000
#define COOP_EXT_SIZE 0x80000
#define COOP_EXT_HEADER 0x00000
#define COOP_EXT_PALETTE 0x01000
#define COOP_EXT_OAM 0x02000
#define COOP_EXT_MATRIX 0x02800
#define COOP_EXT_COMMAND 0x02900
#define COOP_EXT_RESERVED_END 0x03000
#define COOP_EXT_VRAM 0x10000
#define COOP_EXT_RAM 0x40000
#define COOP_EXT_PALETTES 64
#define COOP_EXT_OBJECTS 256
#define COOP_EXT_MATRICES 32
#define COOP_EXT_COMMANDS 64
#define COOP_EXT_TILES 4096
#define COOP_EXT_VRAM_SIZE 0x20000
#define COOP_EXT_RAM_SIZE 0x40000
#define COOP_EXT_MAGIC 0x54584543
#define COOP_EXT_VERSION 5
#define COOP_EXT_H_MAGIC 0x0
#define COOP_EXT_H_VERSION 0x4
#define COOP_EXT_H_CONTROL 0x8
#define COOP_EXT_H_OBJECTS 0xA
#define COOP_EXT_H_FRESH 0xC
#define COOP_EXT_H_RUN 0x10
#define COOP_EXT_H_REMAP_LO 0x14
#define COOP_EXT_H_REMAP_HI 0x16
#define COOP_EXT_H_REMAP_TILE 0x18
#define COOP_EXT_H_REMAP_PALETTE 0x1A
#define COOP_EXT_H_FAST_START 0x20
#define COOP_EXT_H_FAST_END 0x24
#define COOP_EXT_H_FADE 0x28
#define COOP_EXT_H_FREE 0x2C
#define COOP_EXT_FADE_NONE 0
#define COOP_EXT_FADE_DARK 1
#define COOP_EXT_FADE_OUT 2
#define COOP_EXT_FADE_WHITE 3
#define COOP_EXT_FADE_WHITE_OUT 4
#define COOP_EXT_H_CLOCK 0x1C
#define COOP_EXT_CTL_ENABLE 0x0001
#define COOP_EXT_CTL_1D 0x0002
#define COOP_EXT_CTL_PER_FRAME 0x0004
#define COOP_EXT_A3_TILE_HI 0x0003
#define COOP_EXT_A3_PAL_HI 0x0030
#define COOP_EXT_A3_PAL_HI_SHIFT 4
#define COOP_EXT_A3_FRONT 0x0100
#define COOP_EXT_A3_GAME 0x0200
#define COOP_EXT_OP_COPY 1
#define COOP_EXT_OP_LIST 2
#define COOP_EXT_OP_REMAP 3
#define COOP_EXT_LIST_LOW_BYTE_COUNT 0x0001
#define COOP_EXT_LIST_XFLIP 0x0002
#define COOP_EXT_LIST_YFLIP 0x0004
#define COOP_EXT_LIST_GAME 0x0008
#define COOP_EXT_LIST_FRONT 0x0010
/* A list's look (COOP_EXT_OP_LIST's d): tiles added, priority, the bank palettes for the
 * list's palette 0 and the rest. */
#define COOP_EXT_LOOK(tileAdd, priority, palette0, paletteRest) \
    ((u32) (tileAdd) | ((u32) (priority) << 12) | ((u32) (palette0) << 16) | ((u32) (paletteRest) << 24))

/* What the mod keeps where in the bank (docs/design/extension-bank.md). Tiles are mapped 2D,
 * 32 to a row, like the game's: a Samus sheet is 4 rows, at the rows her own are in OBJ VRAM. */
#define COOP_EXT_SAMUS_ROWS 4
#define COOP_EXT_PLAYERS 4              /* sheets and palettes for up to 4 partners */
#define COOP_EXT_SHEET_ROW(p) ((p) * COOP_EXT_SAMUS_ROWS) /* rows 0-15 */
#define COOP_EXT_SAMUS_PALETTE(p) ((p) * 2) /* her two: body, and the rest of a 32-colour one */
#define COOP_EXT_BEAM_ROW 16      /* rows 16-19: the game's beam rows (OBJ VRAM 0x11000), with the partner's beam */
#define COOP_EXT_GAME_PALETTES 16 /* palettes 16-31: the game's OBJ palettes, with the partner's beam colours */
/* Rows 16-127 and palettes 8-63 are free for features to come. */

/* The bank's RAM, as the module uses it. */
#define COOP_EXT_PARTICLE_FRAMES (COOP_EXT_RAM + 0x0) /* u32 frame, u32 effect, per particle slot (16 = 128 B) */
/* COOP_EXT_RAM + 0x100..0x40000 (~255.75 KB): module .bss (gCoopState, boss HP rows, M5 rollback state, #41). */

#define EXT_ADDR(off) (COOP_EXT_BASE + (off))
#define EXT16(off) (*(vu16*) EXT_ADDR(off))
#define EXT32(off) (*(vu32*) EXT_ADDR(off))

/* ext.c: this vblank's drawing, as bank commands (run at once by the core, costing the game
 * no time). Begin; queue copies and lists; Flush runs what's queued (so a feature can count
 * its objects); End publishes them for the next frame. Objects last one frame. */
void CoopExtFastCode(void);

/* The mod's own bookkeeping (looking things up, copying state in and out) costs the game no
 * time between these: the core stops charging cycles (COOP_EXT_H_FREE). Never around the
 * game's code that we wrap (an AI must cost what it costs), nor a DMA, and never nested: the
 * first End ends it. */
static inline void CoopFreeBegin(void) {
    EXT16(COOP_EXT_HEADER + COOP_EXT_H_FREE) = 1;
}
static inline void CoopFreeEnd(void) {
    EXT16(COOP_EXT_HEADER + COOP_EXT_H_FREE) = 0;
}

void CoopExtBegin(void);
void CoopExtCopy(const void* source, u32 bankOffset, u32 bytes);
void CoopExtList(const void* list, s32 x, s32 y, u32 flags, u32 look);
void CoopExtRemap(u32 lo, u32 hi, u32 bankTile, u32 bankPalette);
void CoopExtFlush(void);
u32 CoopExtCount(void);
void CoopExtEnd(void);
boolu32 CoopExtPresent(void);

#endif
