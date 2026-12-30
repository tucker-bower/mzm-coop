/* The partner on the pause screen's map (M1, D44): where they are, as the game marks Samus,
 * with their head icon tinted, shown while yours blinks off (as sotn-coop's partner map marker).
 * On another area's map yours isn't there and the game stops its animation: theirs blinks by a
 * count of its own, in the same rhythm, on first (#68).
 *
 * The map's sprites are rebuilt by the pause screen each frame and copied to the hardware at
 * vblank. Our map-screen hook runs right after that copy, before the pause screen's frame, so
 * it can't add to the game's list; it writes the icon straight into the last hardware sprite,
 * which the next vblank's copy clears again. */
#include "module.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "constants/connection.h"
#include "constants/menus/pause_screen.h"
#include "structs/room.h"
#include "structs/samus.h"
#include "structs/game_state.h"
#include "data/shortcut_pointers.h"
#include "temp_globals.h"
#include "structs/cutscene.h"

extern const struct RoomEntryRom* sAreaRoomEntryPointers[]; /* declared in room.c only */

/* The pause screen's data, at the game's offsets (its PauseScreenProcessOam: agbcc's layout). */
#define PAUSE_U8(off) (((const volatile u8*) sNonGameplayRamPointer)[off])
#define PAUSE_OFF_CURRENT_AREA 0x12

#define ICON_ON_FROM 3       /* yours turns, goes blank (frame 4) and turns back: theirs is on */
/* The same rhythm where yours is stopped, in frames (sSamusIconOam_Suit's timers: 66, 30 from frame 3). */
#define BLINK_FRAMES 66
#define BLINK_ON 30

/* While the partner is in play: the map tile they're on, as the minimap works out Samus's
 * (MinimapCheckForUnexploredTile). Kept while they pause or load, so the map still shows them. */
void CoopTrackPartnerMap(void) {
    struct CoopState* st = &gCoopState;
    const struct CoopSamus* p = &gCoopLink.partner;
    const struct RoomEntryRom* e;
    s32 x, y;

    if (!p->valid || p->area >= AREA_NORMAL_COUNT) {
        return;
    }
    e = &sAreaRoomEntryPointers[p->area][p->room];
    x = p->data.xPosition - BLOCK_SIZE * 2;
    y = p->data.yPosition - BLOCK_SIZE * 2;
    st->partnerMapX = e->mapX + (x < 0 ? 0 : x) / BLOCK_SIZE / SCREEN_SIZE_X_BLOCKS;
    st->partnerMapY = e->mapY + (y < 0 ? 0 : y) / BLOCK_SIZE / SCREEN_SIZE_Y_BLOCKS;
    st->partnerMapArea = p->area + 1; /* 0: never seen */
}

/* The partner's colours: Samus's icon row with red and blue swapped (orange becomes blue). */
static void TintPalette(void) {
    const vu16* src = (const vu16*) PALRAM_OBJ + COOP_MAP_ICON_PALETTE * 16;
    vu16* dst = (vu16*) PALRAM_OBJ + COOP_MAP_PARTNER_PALETTE * 16;
    u32 i, c;

    for (i = 0; i < 16; i++) {
        c = src[i];
        dst[i] = ((c & 0x1F) << 10) | (c & 0x3E0) | ((c >> 10) & 0x1F);
    }
}

/* Whether theirs is on this frame, on the map of `area`. */
static boolu32 BlinkOn(u32 area) {
    struct CoopState* st = &gCoopState;
    boolu32 on;

    if (area == gCurrentArea) {
        st->mapBlink = 0;
        return PAUSE_U8(COOP_PAUSE_OFF_SAMUS_ICON_FRAME) >= ICON_ON_FROM;
    }
    on = st->mapBlink < BLINK_ON;
    if (++st->mapBlink >= BLINK_FRAMES) {
        st->mapBlink = 0;
    }
    return on;
}

/* Each map-screen frame, before the pause screen's. */
void CoopMapPartnerDraw(void) {
    struct CoopState* st = &gCoopState;
    vu16* oam = (vu16*) OAM_BASE + COOP_MAP_ICON_SLOT * 4;
    s32 x, y;

    CoopTrackPartnerMap();
    if (!(gCoopLink.options & COOP_OPT_LINKED) || st->partnerMapArea == 0) {
        return;
    }
    if (gSubGameModeStage != COOP_PAUSE_RUNNING || PAUSE_U8(COOP_PAUSE_OFF_STATE) != PAUSE_SCREEN_STATE_MAP_SCREEN ||
        PAUSE_U8(COOP_PAUSE_OFF_ON_WORLD_MAP) || PAUSE_U8(COOP_PAUSE_OFF_CHANGING_MAP) ||
        PAUSE_U8(PAUSE_OFF_CURRENT_AREA) != st->partnerMapArea - 1) {
        st->mapBlink = 0; /* (changing maps, the screen still shows the last one) */
        return;
    }
    TintPalette();
    if (!BlinkOn(st->partnerMapArea - 1)) {
        return; /* off (while yours shows, on your own area's map): the next vblank's copy has cleared the slot */
    }
    /* As the pause screen places Samus's icon: bound to the map's background. */
    x = st->partnerMapX * 8 - SUB_PIXEL_TO_PIXEL_((s16) gBg3HOFS_NonGameplay) + gOamXOffset_NonGameplay - 8;
    y = st->partnerMapY * 8 - SUB_PIXEL_TO_PIXEL_((s16) gBg3VOFS_NonGameplay) + gOamYOffset_NonGameplay - 4;
    /* (The map's scroll is large: positions wrap in the hardware, as the game's own icon's do.) */
    oam[0] = (y & 0xFF) | (1 << 14);                              /* wide */
    oam[1] = (x & 0x1FF);                                         /* 16x8 */
    oam[2] = COOP_MAP_ICON_TILE | (1 << 10) | (COOP_MAP_PARTNER_PALETTE << 12); /* over the map */
    st->mapIcons++;
}
