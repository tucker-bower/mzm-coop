/* Joint saves (D39, as sotn-coop's D31): saving in either game saves both.
 *
 * - A save at a station is seen when the station's yes/no cursor finishes saving
 *   (SaveYesNoCursor's saving pose ends), and reported as COOP_EV_SAVED.
 * - The partner's host then sends COOP_CMD_SAVE with the saver's presence in the partner
 *   slot. This game writes its own save, with the game's own SramSaveFile, to the file it's
 *   playing, but as if it stood where the saver stands: their room, their place on the
 *   station, their camera. So loading either file puts you both in that save room.
 *   Everything else in it (energy, items, the map, the timer) is this player's own.
 * - The save is written whole in one frame (SramSaveFile works in chunks a frame at a time
 *   at a station, but needs nothing between them), so no room load can come between.
 *
 * The page keeps each game's save in the browser (web/src/play/session.ts), written at once
 * after a save.
 */
#include "module.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "constants/game_state.h"
#include "constants/samus.h"
#include "constants/sprite.h"
#include "structs/audio.h"
#include "structs/bg_clip.h"
#include "structs/connection.h"
#include "structs/game_state.h"
#include "structs/room.h"
#include "structs/samus.h"
#include "structs/scroll.h"
#include "structs/sprite.h"
#include "save_file.h"

extern const struct RoomEntryRom* sAreaRoomEntryPointers[]; /* declared in room.c only */

#define CURSOR_SAVING 0x43 /* SaveYesNoCursor's pose while it saves (message_banner.c) */
/* gBg0XPosition to gBg3YPosition: eight u16s, one after another (test `background
 * positions are one block` checks), walked as one so our code has no copy of the game's
 * literal pool for them (D7). */
#define BG (Layers())
#define MAX_STAGES 64      /* SramSaveFile calls: a file is a few KB, 512 bytes a call */

static u16* Layers(void) {
    u16* p = &gBg0XPosition;
    __asm__("" : "+r"(p)); /* the compiler can't see the other seven past the one it knows */
    return p;
}

static boolu32 StationSaving(void) {
    u32 i;
    const struct SpriteData* s;

    for (i = 0; i < MAX_AMOUNT_OF_SPRITES; i++) {
        s = &gSpriteData[i];
        if ((s->status & SPRITE_STATUS_EXISTS) && (s->properties & SP_SECONDARY_SPRITE) &&
            s->spriteId == SSPRITE_SAVE_YES_NO_CURSOR && s->pose == CURSOR_SAVING) {
            return TRUE;
        }
    }
    return FALSE;
}

/* Energy and every ammo to full ("Saving refills partner"). */
static void Refill(void) {
    gEquipment.currentEnergy = gEquipment.maxEnergy;
    gEquipment.currentMissiles = gEquipment.maxMissiles;
    gEquipment.currentSuperMissiles = gEquipment.maxSuperMissiles;
    gEquipment.currentPowerBombs = gEquipment.maxPowerBombs;
}

/* Each frame, before the game's: a station save starting is filled first, if the host says
 * so (its first SramSaveFile call, later this frame, copies the equipment); one that just
 * finished is reported. */
void CoopSaveFrame(void) {
    boolu32 saving = StationSaving();

    if (saving && !gCoopState.stationSaving && (gCoopLink.options & COOP_OPT_SAVE_REFILL)) {
        Refill();
        gCoopState.saveRefilled = TRUE;
    }
    if (gCoopState.stationSaving && !saving && !gDisableSoftReset) {
        CoopEmit(COOP_EV_SAVED, gCurrentArea, gCurrentRoom, gCoopState.saveRefilled, 0, 0, 0, 0);
        gCoopState.saveRefilled = FALSE;
    }
    gCoopState.stationSaving = saving;
}

/* The partner saved: write ours, at their place. FALSE: not now (a save of our own is
 * under way), try again next frame. */
boolu32 CoopJointSave(const u8* arg) {
    const struct CoopLink* l = &gCoopLink;
    const struct CoopSamus* p = &l->partner;
    struct SamusData data;
    struct Camera camera;
    u16 bg[8], track;
    u8 area, room, door, at;
    u32 i;

    if (gDisableSoftReset) {
        return FALSE;
    }
    at = CoopRoomDoor(p->area, p->room);
    if (!p->valid || p->area >= MAX_AMOUNT_OF_AREAS - 1 || at == UCHAR_MAX) {
        return TRUE; /* no place to save at: drop it */
    }
    if (arg[0]) {
        Refill(); /* the saver was filled: so are we, in play and in the file */
    }
    data = gSamusData;
    camera = gCamera;
    for (i = 0; i < 8; i++) {
        bg[i] = BG[i];
    }
    area = gCurrentArea;
    room = gCurrentRoom;
    door = gLastDoorUsed;
    track = gMusicInfo.musicTrack;

    gSamusData = p->data;
    gSamusData.pose = SPOSE_SAVING_LOADING_GAME;
    gCamera.xPosition = p->camX;
    gCamera.yPosition = p->camY;
    gCamera.xVelocity = 0;
    gCamera.yVelocity = 0;
    /* All four layers where the saver's are (their host sent them): a file's load draws
     * them where it says, and this game's own, from another room, can be out of the save
     * room's bounds (RoomSetInitialTilemap then never ends). */
    for (i = 0; i < 8; i++) {
        BG[i] = l->saveBg[i];
    }
    BG[2] = p->camX;
    BG[3] = p->camY;
    gCurrentArea = p->area;
    gCurrentRoom = p->room;
    gLastDoorUsed = at;
    gMusicInfo.musicTrack = sAreaRoomEntryPointers[p->area][p->room].musicTrack;
    for (i = 0; i < MAX_STAGES && !SramSaveFile(); i++) {
    }

    gSamusData = data;
    gCamera = camera;
    for (i = 0; i < 8; i++) {
        BG[i] = bg[i];
    }
    gCurrentArea = area;
    gCurrentRoom = room;
    gLastDoorUsed = door;
    gMusicInfo.musicTrack = track;
    gCoopState.jointSaves++;
    CoopEmit(COOP_EV_JOINT_SAVED, p->area, p->room, arg[0], 0, 0, 0, 0);
    return TRUE;
}
