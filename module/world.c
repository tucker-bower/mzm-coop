/* Moving through the world: warps (tests now; warp to partner, M3).
 *
 * A warp loads a room the way a save file does: the area, the room and the door Samus
 * enters by, then the in-game loop's first state, which loads everything (tiles,
 * sprites, music) for that room. */
#include "module.h"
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
extern const struct Door* sAreaDoorsPointers[]; /* declared in connection.c only */

#define AREAS MAX_AMOUNT_OF_AREAS

/* The room's first door that isn't to another area (else its first; 0xFF: none). */
u32 CoopRoomDoor(u32 area, u32 room) {
    u32 i, any = UCHAR_MAX;
    const struct Door* d;
    const u8* p = (const u8*) sAreaDoorsPointers[area];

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
        if (door == UCHAR_MAX) {
            return;
        }
        room = ((const struct Door*) ((const u8*) sAreaDoorsPointers[area] + door * COOP_DOOR_STRIDE))->sourceRoom;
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
    gSubGameMode1 = 0;
}
