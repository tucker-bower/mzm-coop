/* Blocks that never reform (D45): broken in either game, broken in both. The game keeps them
 * per area, as (x, y) pairs grouped under a (0, room) marker; the ones broken in the room
 * Samus is in wait after the groups (gNumberOfNeverReformBlocks counts the groups' pairs) until
 * a door merges them in (BlockShiftNeverReformBlocks). The host reads the partner's lists and
 * sends what's new, one block at a time (COOP_CMD_BROKEN); it goes into this game's list as the
 * game would put it, and if it's in the room Samus is in, it's gone from the room at once. */
#include "module.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "bg_clip.h"
#include "constants/clipdata.h"
#include "structs/bg_clip.h"
#include "structs/clipdata.h"
#include "structs/game_state.h"

#define PAIR NEVER_REFORM_BLOCK_INFO_SIZE
#define ROOM_FOR(n) ((n) <= NEVER_REFORM_BLOCKS_SIZE - 4) /* as the game's own store leaves */

/* Moves the area's list up by `by` bytes from `at` (its end stays 0xFF-filled). */
static void OpenGap(u8* list, s32 at, s32 end, s32 by) {
    s32 i;

    for (i = end - 1; i >= at; i--) {
        list[i + by] = list[i];
    }
}

/* Gone from the room now: the block, and the rest of its 2x2 if it's a square's corner. */
static void RemoveHere(u32 x, u32 y) {
    u16 behavior;
    u32 size, i, j;

    if (x >= gBgPointersAndDimensions.clipdataWidth || y >= gBgPointersAndDimensions.clipdataHeight) {
        return;
    }
    behavior = gTilemapAndClipPointers.pClipBehaviors[GET_CLIP_BLOCK(x, y)];
    if (behavior < CLIP_BEHAVIOR_SHOT_BLOCK_NEVER_REFORM || behavior > CLIP_BEHAVIOR_SLOW_CRUMBLE_BLOCK) {
        return; /* not a block (any more) */
    }
    size = behavior == CLIP_BEHAVIOR_TOP_LEFT_SHOT_BLOCK_NEVER_REFORM ? 2 : 1;
    for (j = 0; j < size; j++) {
        for (i = 0; i < size; i++) {
            BgClipSetBg1BlockValue(0, y + j, x + i);
            BgClipSetClipdataBlockValue(CLIPDATA_AIR, y + j, x + i);
        }
    }
    gCoopState.blocksBrokenHere++;
}

/* area, room, x, y. */
void CoopNeverReform(const u8* a) {
    u32 area = a[0], room = a[1], x = a[2], y = a[3];
    u8* list;
    s32 n, end, i, group, groupEnd;
    boolu32 here;

    if (area >= MAX_AMOUNT_OF_AREAS || x * y == 0) {
        return; /* (0, room) is a marker: the game never stores a block at x or y 0 */
    }
    list = gNeverReformBlocks[area];
    n = gNumberOfNeverReformBlocks[area] * PAIR;
    for (end = n; end < NEVER_REFORM_BLOCKS_SIZE && list[end] != UCHAR_MAX; end += PAIR) {}

    /* The room's group, and whether it has the block. */
    group = groupEnd = -1;
    for (i = 0; i < n; i += PAIR) {
        if (list[i] == 0) {
            if (group >= 0) {
                break;
            }
            if (list[i + 1] == room) {
                group = i;
            }
        } else if (group >= 0 && list[i] == x && list[i + 1] == y) {
            return;
        }
    }
    groupEnd = i;

    here = area == gCurrentArea && room == gCurrentRoom;
    if (here) {
        for (i = n; i < end; i += PAIR) {
            if (list[i] == x && list[i + 1] == y) {
                return;
            }
        }
        /* As the game stores one broken here: after the groups, merged in at the next door. */
        if (!ROOM_FOR(end)) {
            return;
        }
        list[end] = x;
        list[end + 1] = y;
        RemoveHere(x, y);
    } else if (group >= 0) {
        if (!ROOM_FOR(end + PAIR) || gNumberOfNeverReformBlocks[area] >= UCHAR_MAX) {
            return;
        }
        OpenGap(list, groupEnd, end, PAIR);
        list[groupEnd] = x;
        list[groupEnd + 1] = y;
        gNumberOfNeverReformBlocks[area]++;
    } else {
        if (!ROOM_FOR(end + 2 * PAIR) || gNumberOfNeverReformBlocks[area] >= UCHAR_MAX - 1) {
            return;
        }
        OpenGap(list, n, end, 2 * PAIR);
        list[n] = 0;
        list[n + 1] = room;
        list[n + 2] = x;
        list[n + 3] = y;
        gNumberOfNeverReformBlocks[area] += 2;
    }
    gCoopState.neverReform++;
}
