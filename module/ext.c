/* The extension bank's drawing, built each vblank (D49) as commands the core runs at once
 * (OP_COPY: graphics into the bank; OP_LIST: a sprite frame in the game's OAM-list format,
 * as objects), so the mod's drawing costs the game's CPU next to nothing and never makes
 * it lag. Objects are drawn in the next frame, in the order queued (earlier in front at
 * equal priority); one not written again by the end of the frame after is dropped
 * (PER_FRAME), so a feature that stops drawing, or a game mode without our vblank, leaves
 * nothing on screen. With nothing drawn, the bank is left alone. */
#include "module.h"
#include "ext.h"

static u32 sCommands;
static boolu32 sStarted; /* this vblank's objects begun: the count reset */

/* Whether this emulator has the bank (ours does; others don't). */
boolu32 CoopExtPresent(void) {
    return EXT32(COOP_EXT_HEADER + COOP_EXT_H_MAGIC) == COOP_EXT_MAGIC;
}

/* The module's code runs with no wait states, as from IWRAM: the core fetches it fast once
 * it knows where it is. The game's own code keeps its cartridge timing. */
extern const u8 gCoopCodeStart[], gCoopCodeEnd[];
void CoopExtFastCode(void) {
    EXT32(COOP_EXT_HEADER + COOP_EXT_H_FAST_START) = (u32) gCoopCodeStart;
    EXT32(COOP_EXT_HEADER + COOP_EXT_H_FAST_END) = (u32) gCoopCodeEnd;
}

void CoopExtBegin(void) {
    sCommands = 0;
    sStarted = FALSE;
}

static void Queue(u32 op, u32 flags, u32 b, u32 c, u32 d) {
    u32 at = COOP_EXT_COMMAND + sCommands * 16;

    if (sCommands >= COOP_EXT_COMMANDS) {
        CoopExtFlush();
        at = COOP_EXT_COMMAND;
    }
    EXT16(at) = op;
    EXT16(at + 2) = flags;
    EXT32(at + 4) = b;
    EXT32(at + 8) = c;
    EXT32(at + 12) = d;
    sCommands++;
}

/* Copies graphics (or anything) into the bank, from any address. */
void CoopExtCopy(const void* source, u32 bankOffset, u32 bytes) {
    if (source != NULL && bytes != 0) {
        Queue(COOP_EXT_OP_COPY, 0, (u32) source, bankOffset, bytes);
    }
}

/* Draws an OAM list (a sprite frame, as the game keeps them) at (x, y) on screen. */
void CoopExtList(const void* list, s32 x, s32 y, u32 flags, u32 look) {
    if (list != NULL) {
        Queue(COOP_EXT_OP_LIST, flags, (u32) list, (u16) x | ((u32) (u16) y << 16), look);
    }
}

/* From here on, the game's tiles [lo, hi) in GAME lists come from the bank's copy at
 * bankTile, in its palettes from bankPalette (OP_REMAP). hi 0: off. */
void CoopExtRemap(u32 lo, u32 hi, u32 bankTile, u32 bankPalette) {
    Queue(COOP_EXT_OP_REMAP, 0, lo | (hi << 16), bankTile, bankPalette);
}

/* Runs what's queued now. */
void CoopExtFlush(void) {
    if (sCommands == 0) {
        return;
    }
    if (!sStarted) {
        EXT16(COOP_EXT_HEADER + COOP_EXT_H_OBJECTS) = 0;
        sStarted = TRUE;
    }
    EXT16(COOP_EXT_HEADER + COOP_EXT_H_RUN) = sCommands;
    sCommands = 0;
}

/* Objects drawn so far this vblank. */
u32 CoopExtCount(void) {
    return sStarted ? EXT16(COOP_EXT_HEADER + COOP_EXT_H_OBJECTS) : 0;
}

void CoopExtEnd(void) {
    CoopExtFlush();
    if (!sStarted) {
        return;
    }
    EXT16(COOP_EXT_HEADER + COOP_EXT_H_CONTROL) = COOP_EXT_CTL_ENABLE | COOP_EXT_CTL_PER_FRAME;
    EXT16(COOP_EXT_HEADER + COOP_EXT_H_FRESH) = 1;
}
