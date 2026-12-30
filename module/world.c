/* Moving through the world: warps, and going to the partner (M3, D40).
 *
 * A warp loads a room the way a save file does: the area, the room and the door Samus
 * enters by, then the in-game loop's first state, which loads everything (tiles,
 * sprites, music) for that room.
 *
 * Going to the partner (as sotn-coop's D30, D45): L on the map, while a partner is linked,
 * in place of Easy Sleep. The map closes the game's own way; on the first in-game frame
 * after it, the partner's room loads by a door instead of ours coming back, and Samus is
 * put on the partner's last spot standing on the ground (revive.c's Place). A partner who
 * can't be reached (loading, paused, down) gets the menu's refusal sound, and the map stays.
 *
 * A boss room's blocks: a fight changes its room (the Acid Worm's pit floor, Deorem's walls).
 * A partner who arrives mid-fight loaded the room as it was, so their host asks the room's
 * authority for its blocks and sends those that differ here (COOP_CMD_BLOCK). */
#include "module.h"
#include "block.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "constants/connection.h"
#include "constants/game_state.h"
#include "structs/connection.h"
#include "structs/game_state.h"
#include "color_fading.h"
#include "constants/color_fading.h"
#include "constants/cutscene.h"
#include "structs/cutscene.h"
#include "constants/samus.h"
#include "constants/audio.h"
#include "constants/menus/pause_screen.h"
#include "structs/samus.h"
#include "data/shortcut_pointers.h"
#include "audio_wrappers.h"
#include "menus/pause_screen_map.h"
#include "dma.h"
#include "bg_clip.h"
#include "structs/bg_clip.h"
#include "oam.h"
#include "init_helpers.h"
#include "structs/room.h"
extern const struct Door* sAreaDoorsPointers[]; /* declared in connection.c only */

#define AREAS MAX_AMOUNT_OF_AREAS
/* A byte of the pause screen's data, at the game's offset (module.h COOP_PAUSE_OFF_*). */
#define PAUSE_BYTE(off) (((const volatile u8*) sNonGameplayRamPointer)[off])

/* The room's first door that isn't to another area (else its first; 0xFF: none). */
u32 CoopRoomDoor(u32 area, u32 room) {
    u32 i, any = UCHAR_MAX;
    const struct Door* d;
    const u8* p;

    if (area >= AREAS - 1) {
        return UCHAR_MAX;
    }
    p = (const u8*) sAreaDoorsPointers[area];

    for (i = 0; i < UCHAR_MAX; i++, p += COOP_DOOR_STRIDE) {
        d = (const struct Door*) p;
        if (d->sourceRoom == UCHAR_MAX) {
            break;
        }
        if (d->sourceRoom != room) {
            continue;
        }
        if ((d->type & DOOR_TYPE_NO_FLAGS) != DOOR_TYPE_AREA_CONNECTION) {
            return i;
        }
        if (any == UCHAR_MAX) {
            any = i;
        }
    }
    return any;
}

/* The screen as the game's own fades leave it for a room's load (ColorFadingProcess_Default's
 * end): the backgrounds' colours black but the door transition's, its picture on BG3, the
 * other backgrounds off, and no sprites. InitAndLoadGenerics shows BG3 and the sprites as
 * they are through the load (a door's way), so a warp straight from play, the map or a death
 * showed the new room's tiles over the old screen, lit, for a few frames (#51, #54). */
#define DOOR_TRANSITION_BLANK 0x60 /* sDoorTransitionTilemap's tile around its hatch */
static void HideForLoad(void) {
    BitFill(3, 0, PALRAM_BASE, PAL_SIZE, 32);
    ColorFadingFinishDoorFade();
    /* But not its hatch, which a door puts where Samus comes in: the blank tile it's drawn on,
     * everywhere (gDecompBg3Map keeps the picture; the fade-in sends the new room's) */
    BitFill(3, DOOR_TRANSITION_BLANK << 16 | DOOR_TRANSITION_BLANK, VRAM_BASE + 0x3000, sizeof(gDecompBg3Map), 32);
    gNextOamSlot = 0;
    ResetFreeOam();
    DmaTransfer(3, gOamData, OAM_BASE, OAM_SIZE, 32); /* the load's vblank copies none until its end */
}

/* area, room, door (0xFF: the room's first door that isn't to another area), cutscene.
 * room 0xFF: the door's own room. A cutscene plays on the way, as a door or an elevator
 * plays one: the screen fades, the cutscene runs, then the room loads (D35). */
void CoopWarp(const u8* arg) {
    u32 area = arg[0], room = arg[1], door = arg[2], cutscene = arg[3];

    if (area >= AREAS - 1) {
        return;
    }
    if (door == UCHAR_MAX) {
        door = CoopRoomDoor(area, room);
        if (door == UCHAR_MAX) {
            return;
        }
    }
    if (room == UCHAR_MAX) {
        u32 i;
        const u8* p = (const u8*) sAreaDoorsPointers[area];
        for (i = 0; i <= door; i++, p += COOP_DOOR_STRIDE) {
            if (((const struct Door*) p)->sourceRoom == UCHAR_MAX) {
                return; /* out of bounds door index */
            }
        }
        room = ((const struct Door*) ((const u8*) sAreaDoorsPointers[area] + door * COOP_DOOR_STRIDE))->sourceRoom;
    }
    /* As a door does as it starts its fade: the blocks broken here for good join this room's
     * group, before the room changes (D45). In play the area before is the area. */
    if (gAreaBeforeTransition == gCurrentArea && gCurrentArea < MAX_AMOUNT_OF_AREAS) {
        BlockShiftNeverReformBlocks();
    }
    gCurrentArea = area;
    gCurrentRoom = room;
    gLastDoorUsed = door;
    if (cutscene != 0 && cutscene < CUTSCENE_COUNT) {
        gCurrentCutscene = cutscene;
        ColorFadingStart(COLOR_FADING_CANCEL);
        gSubGameMode1 = SUB_GAME_MODE_LOADING_ROOM;
        return;
    }
    HideForLoad();
    gSubGameMode1 = 0;
    gCoopState.restartMusic = TRUE;
}

/* On the ground, standing up: a spot to land on. Not mid-air, not in the morph ball (a
 * tunnel), not crouching (a low gap): Samus lands standing. */
static boolu32 Grounded(const struct SamusData* d) {
    if (d->standingStatus != STANDING_GROUND) {
        return FALSE;
    }
    switch (d->pose) {
        case SPOSE_RUNNING:
        case SPOSE_STANDING:
        case SPOSE_TURNING_AROUND:
        case SPOSE_SHOOTING:
        case SPOSE_SKIDDING:
        case SPOSE_LANDING:
            return TRUE;
    }
    return FALSE;
}

/* Each frame, in play or on the map: the partner's last spot standing, in their room. */
void CoopTrackPartner(void) {
    const struct CoopSamus* p = &gCoopLink.partner;
    struct CoopState* s = &gCoopState;

    if (!p->valid) {
        return;
    }
    if (p->area != s->groundArea || p->room != s->groundRoom) {
        s->groundArea = p->area;
        s->groundRoom = p->room;
        s->groundKnown = FALSE;
    }
    if (Grounded(&p->data)) {
        s->groundX = p->data.xPosition;
        s->groundY = p->data.yPosition;
        s->groundKnown = TRUE;
    }
}

/* To the partner: their room loads by one of its doors, and Samus is put on their last spot
 * standing there (else where they are) before the screen fades in. FALSE: no way in. */
boolu32 CoopGoTo(const struct CoopSamus* p) {
    struct CoopState* s = &gCoopState;
    u32 door = CoopRoomDoor(p->area, p->room);

    if (p->area >= AREAS - 1 || door == UCHAR_MAX) {
        return FALSE;
    }
    if (gAreaBeforeTransition == gCurrentArea && gCurrentArea < MAX_AMOUNT_OF_AREAS) {
        BlockShiftNeverReformBlocks();
    }
    gCurrentArea = p->area;
    gCurrentRoom = p->room;
    gLastDoorUsed = door;
    HideForLoad();
    gSubGameMode1 = 0;
    if (s->groundKnown && s->groundArea == p->area && s->groundRoom == p->room) {
        s->placeX = s->groundX;
        s->placeY = s->groundY;
    } else {
        s->placeX = p->data.xPosition;
        s->placeY = p->data.yPosition;
    }
    s->place = TRUE;
    s->restartMusic = TRUE;
    return TRUE;
}

/* Poses where Samus occupies a 1-block tunnel: unsafe to land standing on if no ground spot is known (#17). */
static boolu32 LowPose(u8 pose) {
    if (pose == SPOSE_MORPH_BALL || pose == SPOSE_ROLLING || pose == SPOSE_MORPH_BALL_MIDAIR) {
        return TRUE;
    }
    return pose >= SPOSE_CROUCHING_TO_CRAWL && pose <= SPOSE_SHOOTING_WHILE_CRAWLING;
}

/* A partner we can go to now: in play, in the same suit phase (#16), not mid-elevator or
 * in an ungrounded 1-block tunnel (#17), in a room with a way in. */
static boolu32 Reachable(const struct CoopSamus* p) {
    const struct CoopState* s = &gCoopState;
    boolu32 haveGround;

    if ((gEquipment.suitType == SUIT_SUITLESS) != (p->suitType == SUIT_SUITLESS)) {
        return FALSE;
    }
    if (p->data.pose == SPOSE_USING_AN_ELEVATOR || p->data.pose == SPOSE_GRABBED_BY_CHOZO_STATUE) {
        return FALSE;
    }
    haveGround = s->groundKnown && s->groundArea == p->area && s->groundRoom == p->room;
    if (!haveGround && LowPose(p->data.pose)) {
        return FALSE;
    }
    return p->valid && !(p->flags & COOP_SELF_DYING) && p->area < AREAS - 1 && CoopRoomDoor(p->area, p->room) != UCHAR_MAX;
}

/* Each map-screen frame, before the game's: L goes to the partner (else Easy Sleep, alone). */
void CoopMapFrame(void) {
    struct CoopState* s = &gCoopState;
    boolu32 ok;

    CoopTrackPartner();
    if (!(gCoopLink.options & COOP_OPT_LINKED) || s->goPending || !(gChangedInput & KEY_L)) {
        return;
    }
    /* PauseScreenHandler's stage 2 runs the screens; the others fade them in and out. */
    if (gPauseScreenFlag != PAUSE_SCREEN_PAUSE_OR_CUTSCENE || gSubGameModeStage != COOP_PAUSE_RUNNING ||
        PAUSE_BYTE(COOP_PAUSE_OFF_STATE) != PAUSE_SCREEN_STATE_MAP_SCREEN ||
        PAUSE_BYTE(COOP_PAUSE_OFF_CHANGING_MAP) || (gButtonInput & KEY_A)) {
        return; /* not the map, or busy with it: L is the game's */
    }
    gChangedInput &= ~KEY_L;
    ok = Reachable(&gCoopLink.partner);
    CoopEmit(COOP_EV_GO, ok, 0, 0, 0, 0, 0, 0);
    if (!ok) {
        SoundPlay(SOUND_REFUSE_MENU);
        return;
    }
    SoundPlay(SOUND_ACCEPT_CONFIRM_MENU);
    MapScreenToggleWorldMap(TRUE); /* the world map holds the map open */
    gChangedInput |= gButtonAssignments.pause; /* close it, as Start does */
    s->goPending = TRUE;
}

/* The first in-game frame after the map: the partner's room instead of ours. TRUE: it's
 * loading. If the partner can't be reached any more, ours comes back as usual. */
boolu32 CoopGoFrame(void) {
    struct CoopState* s = &gCoopState;

    if (!s->goPending || gSubGameMode1 != 0) {
        return FALSE;
    }
    s->goPending = FALSE;
    if (gPauseScreenFlag != PAUSE_SCREEN_PAUSE_OR_CUTSCENE || !Reachable(&gCoopLink.partner)) {
        return FALSE;
    }
    gPauseScreenFlag = PAUSE_SCREEN_NONE; /* a new room, not the paused one restored */
    /* But the sprite graphics the HUD uses, which the pause screen drew over, as unpausing
     * restores them (InitAndLoadGenerics) */
    DmaTransfer(3, EWRAM_BASE + 0x1E000, VRAM_OBJ, 0x4000, 16);
    if (!CoopGoTo(&gCoopLink.partner)) {
        return FALSE;
    }
    s->goes++;
    return TRUE;
}

/* A block (its background tile and its clipdata) as the room's authority has it. Through the
 * game's own setters, which redraw it if it's on screen. */
void CoopSetBlock(const u8* a) {
    u32 x = a[0], y = a[1];
    u16 bg1 = a[2] | (a[3] << 8), clip = a[4] | (a[5] << 8);

    if (a[6] != gCurrentRoom || x >= gBgPointersAndDimensions.clipdataWidth ||
        y >= gBgPointersAndDimensions.clipdataHeight || x >= gBgPointersAndDimensions.backgrounds[1].width ||
        y >= gBgPointersAndDimensions.backgrounds[1].height) {
        return; /* another room's, by now */
    }
    if (GET_BG_BLOCK(1, x, y) != bg1) {
        BgClipSetBg1BlockValue(bg1, y, x);
    }
    if (GET_CLIP_BLOCK(x, y) != clip) {
        BgClipSetClipdataBlockValue(clip, y, x);
    }
    gCoopState.blocks++;
}
