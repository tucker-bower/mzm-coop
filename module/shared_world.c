/* The shared world (D43, as sotn-coop's D21): the story's events, the scenes seen, the explored
 * map, the maps downloaded at map stations and the hatches opened are one world for both
 * players. The host reads this game's (they're plain bit sets) and sends what's new to the
 * partner; the partner's come back as COOP_CMD_WORLD, one word at a time, applied here. A bit
 * only ever goes one way: on (a hatch: off, the game's "opened"), so a word sent twice
 * changes nothing. docs/design/shared-world.md. */
#include "module.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "event.h"
#include "constants/connection.h"
#include "constants/event.h"
#include "constants/minimap.h"
#include "structs/connection.h"
#include "structs/game_state.h"
#include "structs/in_game_cutscene.h"
#include "structs/minimap.h"
#include "structs/samus.h"
#include "menus/pause_screen.h"
#include "minimap.h"
#include "connection.h"
#include "dma.h"

/* Events that aren't the world's: a file's difficulty, and where Deorem is (set and cleared as
 * it moves; both players are at its fights, D35, so both games move it the same way). */
#define EVENT_BIT(e) (1u << ((e) % 32))
static const u32 sPrivateEvents0 = EVENT_BIT(EVENT_NONE) | EVENT_BIT(EVENT_EASY) | EVENT_BIT(EVENT_HARD) |
                                   EVENT_BIT(EVENT_DEOREM_ENCOUNTERED_AT_FIRST_LOCATION_OR_KILLED) |
                                   EVENT_BIT(EVENT_DEOREM_ENCOUNTERED_AT_SECOND_LOCATION_OR_KILLED);
_Static_assert(EVENT_DEOREM_ENCOUNTERED_AT_SECOND_LOCATION_OR_KILLED < 32, "the private events are in word 0");

/* The HUD's minimap, rebuilt for this area as a door into it would (MinimapCheckOnTransition). */
static void RedrawMinimap(void) {
    PauseScreenGetMinimapData(gCurrentArea, gDecompressedMinimapData);
    DMA3_COPY_16(gDecompressedMinimapData, gDecompressedMinimapVisitedTiles, sizeof(gDecompressedMinimapData) / 2);
    MinimapSetDownloadedTiles(gCurrentArea, gDecompressedMinimapVisitedTiles);
    gUpdateMinimapFlag = MINIMAP_UPDATE_FLAG_UPPER_LINE;
    MinimapDraw();
    gUpdateMinimapFlag = MINIMAP_UPDATE_FLAG_MIDDLE_LINE;
    MinimapDraw();
    gUpdateMinimapFlag = MINIMAP_UPDATE_FLAG_LOWER_LINE;
    MinimapDraw();
    gUpdateMinimapFlag = MINIMAP_UPDATE_FLAG_NONE;
}

/* kind (COOP_WORLD_*), word, bits (4 bytes, little-endian). */
void CoopWorldBits(const u8* a) {
    u32 kind = a[0], i = a[1];
    u32 bits = a[2] | (a[3] << 8) | (a[4] << 16) | ((u32) a[5] << 24);
    u32* w;
    u32 before;

    switch (kind) {
        case COOP_WORLD_EVENTS:
            if (i >= ARRAY_SIZE(gEventsTriggered)) {
                return;
            }
            if (i == 0) {
                bits &= ~sPrivateEvents0;
            }
            gEventsTriggered[i] |= bits;
            break;
        case COOP_WORLD_SCENES:
            if (i >= ARRAY_SIZE(gInGameCutscenesTriggered)) {
                return;
            }
            gInGameCutscenesTriggered[i] |= bits;
            break;
        case COOP_WORLD_MAP:
            if (i >= AREA_NORMAL_COUNT * MINIMAP_SIZE) {
                return;
            }
            w = &gVisitedMinimapTiles[i / MINIMAP_SIZE][i % MINIMAP_SIZE];
            before = *w;
            *w |= bits;
            if (*w != before && i / MINIMAP_SIZE == gCurrentArea) {
                gCoopState.minimapStale = TRUE;
            }
            break;
        case COOP_WORLD_HATCHES:
            if (i >= AREA_NORMAL_COUNT * ARRAY_SIZE(gHatchesOpened[0])) {
                return;
            }
            gHatchesOpened[i / ARRAY_SIZE(gHatchesOpened[0])][i % ARRAY_SIZE(gHatchesOpened[0])] &= ~bits; /* opened */
            if (i / ARRAY_SIZE(gHatchesOpened[0]) == gCurrentArea) {
                gCoopState.hatchesStale = TRUE;
            }
            break;
        case COOP_WORLD_MAP_STATIONS:
            before = gEquipment.downloadedMapStatus;
            gEquipment.downloadedMapStatus |= bits & ((1 << AREA_NORMAL_COUNT) - 1);
            if (gEquipment.downloadedMapStatus != before && ((gEquipment.downloadedMapStatus ^ before) >> gCurrentArea) & 1) {
                gCoopState.minimapStale = TRUE;
            }
            break;
        default:
            return;
    }
    gCoopState.worldWords++;
}

/* A hatch here the partner opened (a missile hatch, say) becomes a plain one, as the game makes
 * an opened hatch when it loads the room (ConnectionLoadDoors). */
static void OpenHatches(void) {
    u32 i;

    for (i = 0; i < MAX_AMOUNT_OF_HATCHES; i++) {
        if (!gHatchData[i].exists || gHatchData[i].state != HATCH_STATE_CLOSED ||
            gHatchData[i].type < HATCH_MISSILE || gHatchData[i].type > HATCH_POWER_BOMB) {
            continue;
        }
        if (!ConnectionSetHatchAsOpened(HATCH_ACTION_CHECKING_OPENED, gHatchData[i].sourceDoor)) {
            ConnectionOverrideOpenedHatch(i, HATCH_NORMAL);
            gCoopState.hatchesOpened++;
        }
    }
}

/* After the commands: the HUD's minimap shows what the partner explored here, and the
 * hatches they opened here are open. */
void CoopWorldFrame(void) {
    if (gCoopState.hatchesStale) {
        gCoopState.hatchesStale = FALSE;
        OpenHatches();
    }
    if (gCoopState.minimapStale && gCurrentArea < AREA_NORMAL_COUNT) {
        gCoopState.minimapStale = FALSE;
        RedrawMinimap();
        gCoopState.minimapRedraws++;
    }
}
