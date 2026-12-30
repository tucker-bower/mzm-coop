/* Rooms that lock until their enemies are dead (#65). The game starts the doors' unlocking, and
 * sets the room's event, inside the last enemy's death. A game that never ran that death (the
 * partner's snapshot just took the enemy away, or the partner cleared the room while ours was
 * loading) has the event from the partner (shared_world.c) but doors locked for good. So: doors
 * locked by one of these rooms, with its event set, unlock.
 *
 * Bosses' rooms aren't here: a boss's death runs in both games (enemies.c DieHere). */
#include "module.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "event.h"
#include "constants/connection.h"
#include "constants/event.h"
#include "structs/connection.h"

/* Every room whose sprites lock it by LOCK_DOORS and unlock it by dying, less the bosses'. */
static const struct {
    u8 area, room, event;
} sLockedRooms[] = {
    { AREA_BRINSTAR, 9, EVENT_LONG_BEAM_DESSGEEGA_KILLED },
    { AREA_BRINSTAR, 24, EVENT_BUGS_KILLED },
    { AREA_KRAID, 7, EVENT_KRAID_BARISTUTES_KILLED },
    { AREA_NORFAIR, 42, EVENT_CATERPILLAR_KILLED },
    { AREA_TOURIAN, 14, EVENT_FIRST_METROID_ROOM_CLEARED },
    { AREA_TOURIAN, 15, EVENT_SECOND_METROID_ROOM_CLEARED },
    { AREA_TOURIAN, 1, EVENT_THIRD_METROID_ROOM_CLEARED },
    { AREA_TOURIAN, 19, EVENT_FOURTH_METROID_ROOM_CLEARED },
    { AREA_TOURIAN, 2, EVENT_FIFTH_METROID_ROOM_CLEARED },
    { AREA_TOURIAN, 16, EVENT_SIXTH_METROID_ROOM_CLEARED },
};

void CoopLockedRoomFrame(void) {
    u32 i;

    if (gDoorUnlockTimer <= 0) {
        return; /* not locked, or unlocking already */
    }
    for (i = 0; i < ARRAY_SIZE(sLockedRooms); i++) {
        if (sLockedRooms[i].area == gCurrentArea && sLockedRooms[i].room == gCurrentRoom) {
            if (CHECK_EVENT(sLockedRooms[i].event)) {
                gDoorUnlockTimer = -ONE_THIRD_SECOND; /* as the enemies' deaths do */
            }
            return;
        }
    }
}
