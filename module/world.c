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
extern const struct Door* sAreaDoorsPointers[]; /* declared in connection.c only */

#define AREAS MAX_AMOUNT_OF_AREAS

/* area, room, door (0xFF: the room's first door that isn't to another area). */
void CoopWarp(const u8* arg) {
    u32 area = arg[0], room = arg[1], door = arg[2], i, any = UCHAR_MAX;
    const struct Door* d;
    const u8* p;

    if (area >= AREAS - 1) {
        return;
    }
    if (door == UCHAR_MAX) {
        p = (const u8*) sAreaDoorsPointers[area];
        for (i = 0; i < UCHAR_MAX; i++, p += COOP_DOOR_STRIDE) {
            d = (const struct Door*) p;
            if (d->sourceRoom == UCHAR_MAX) {
                break;
            }
            if (d->sourceRoom != room) {
                continue;
            }
            if (any == UCHAR_MAX) {
                any = i;
            }
            if ((d->type & DOOR_TYPE_NO_FLAGS) != DOOR_TYPE_AREA_CONNECTION) {
                door = i;
                break;
            }
        }
        if (door == UCHAR_MAX) {
            door = any;
        }
        if (door == UCHAR_MAX) {
            return;
        }
    }
    gCurrentArea = area;
    gCurrentRoom = room;
    gLastDoorUsed = door;
    gSubGameMode1 = 0;
}
