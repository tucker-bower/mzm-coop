/* Shared progression (M2), on the game's side: report what this player has, and add what
 * the partner found, the way the game's own pickup code would.
 *
 * Progress is a union that only grows (D26): the items each player took (by location)
 * and the abilities each has. Adding an item twice, or abilities already owned, changes
 * nothing, so the host can send everything again whenever it likes (a partner joining
 * late, a reconnect, a file reloaded) and nothing is counted twice. Capacity follows
 * from the items: a tank adds what the game's table says, once, when it enters this
 * file's collected list.
 */
#include "module.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "constants/block.h"
#include "constants/clipdata.h"
#include "constants/game_state.h"
#include "constants/samus.h"
#include "structs/bg_clip.h"
#include "structs/clipdata.h"
#include "structs/game_state.h"
#include "structs/samus.h"
#include "data/block_data.h"
#include "bg_clip.h"
#include "minimap.h"

extern u8 gDifficulty; /* declared only in menu data headers */

#define AREAS MAX_AMOUNT_OF_AREAS
#define PER_AREA MAX_AMOUNT_OF_ITEMS_PER_AREA

void CoopProgressReset(void) {
    u32 i;
    for (i = 0; i < AREAS; i++) {
        gCoopState.reported[i] = 0;
    }
    gCoopState.abilitiesSent = FALSE;
    gCoopState.hasPendingAbilities = FALSE;
    for (i = 0; i < 4; i++) {
        gCoopState.pendingAbilities[i] = 0;
    }
    CoopEscapeReset();
}

/* Sends new entries of the collected lists, and abilities when they change. */
void CoopProgressReport(void) {
    struct Equipment* e = &gEquipment;
    u32 area, n;
    struct ItemInfo* it;
    u8* seen;

    for (area = 0; area < AREAS; area++) {
        n = gNumberOfItemsCollected[area];
        if (n > PER_AREA) {
            n = PER_AREA;
        }
        seen = &gCoopState.reported[area];
        if (*seen > n) {
            *seen = 0; /* a smaller list: another file. Report it from the start. */
        }
        while (*seen < n) {
            it = &gItemsCollected[area][*seen];
            if (!CoopEmit(COOP_EV_ITEM, area, it->room, it->type, it->xPosition, it->yPosition, 0, 0)) {
                return;
            }
            (*seen)++;
        }
    }

    if (gSubGameMode1 == SUB_GAME_MODE_PLAYING && gCoopState.hasPendingAbilities && e->suitType != SUIT_SUITLESS) {
        u8 pending[4];
        u32 i;
        for (i = 0; i < 4; i++) {
            pending[i] = gCoopState.pendingAbilities[i];
            gCoopState.pendingAbilities[i] = 0;
        }
        gCoopState.hasPendingAbilities = FALSE;
        CoopGrantAbilities(pending);
    }

    if (!gCoopState.abilitiesSent || gCoopState.abilities[0] != e->beamBombs ||
        gCoopState.abilities[1] != e->beamBombsActivation || gCoopState.abilities[2] != e->suitMisc ||
        gCoopState.abilities[3] != e->suitMiscActivation) {
        if (CoopEmit(COOP_EV_ABILITIES, e->beamBombs, e->beamBombsActivation, e->suitMisc, e->suitMiscActivation, 0, 0, 0)) {
            gCoopState.abilities[0] = e->beamBombs;
            gCoopState.abilities[1] = e->beamBombsActivation;
            gCoopState.abilities[2] = e->suitMisc;
            gCoopState.abilities[3] = e->suitMiscActivation;
            gCoopState.abilitiesSent = TRUE;
        }
    }
}

void CoopGrantAbilities(const u8* arg) {
    struct Equipment* e = &gEquipment;
    u32 newBeams, newSuit;

    /* The Zero Suit section takes everything; hold the partner's gear until the suit returns (#16). */
    if (e->suitType == SUIT_SUITLESS) {
        u32 i;
        for (i = 0; i < 4; i++) {
            gCoopState.pendingAbilities[i] |= arg[i];
        }
        gCoopState.hasPendingAbilities = TRUE;
        return;
    }
    newBeams = arg[0] & ~e->beamBombs;
    newSuit = arg[2] & ~e->suitMisc;
    e->beamBombs |= arg[0];
    e->beamBombsActivation |= arg[1] & e->beamBombs;
    e->suitMisc |= arg[2];
    e->suitMiscActivation |= arg[3] & e->suitMisc;
    if (newBeams | newSuit) {
        CoopEmit(COOP_EV_GRANTED, 2, newBeams, newSuit, 0, 0, 0, 0);
    }
}

/* What one tank of `type` adds, or 0 if this file already has every tank of that kind. */
static void AddTank(u32 type, boolu32 refill) {
    struct Equipment* e = &gEquipment;
    const struct TankList* inc = &sTankIncreaseAmount[gDifficulty];
    const struct TankList* all = &sNumberOfTanksPerArea[AREAS - 1];

    switch (type) {
        case ITEM_TYPE_MISSILE:
            if (all->missile * inc->missile + sStartingHealthAmmo.missile >= e->maxMissiles + inc->missile) {
                e->maxMissiles += inc->missile;
                if (refill) e->currentMissiles += inc->missile;
            }
            break;
        case ITEM_TYPE_ENERGY:
            if (all->energy * inc->energy + sStartingHealthAmmo.energy >= e->maxEnergy + inc->energy) {
                e->maxEnergy += inc->energy;
                if (refill) e->currentEnergy = e->maxEnergy;
            }
            break;
        case ITEM_TYPE_SUPER_MISSILE:
            if (all->superMissile * inc->superMissile + sStartingHealthAmmo.superMissile >= e->maxSuperMissiles + inc->superMissile) {
                e->maxSuperMissiles += inc->superMissile;
                if (refill) e->currentSuperMissiles += inc->superMissile;
            }
            break;
        case ITEM_TYPE_POWER_BOMB:
            if (all->powerBomb * inc->powerBomb + sStartingHealthAmmo.powerBomb >= e->maxPowerBombs + inc->powerBomb) {
                e->maxPowerBombs += inc->powerBomb;
                if (refill) e->currentPowerBombs += inc->powerBomb;
            }
            break;
    }
}

/* The tank's block, in the room this player is in: gone, as BgClipFinishCollectingTank does. */
static void RemoveBlock(u32 x, u32 y) {
    u32 position, behavior, clip;

    if (x >= gBgPointersAndDimensions.clipdataWidth || y >= gBgPointersAndDimensions.clipdataHeight) {
        return;
    }
    position = gBgPointersAndDimensions.clipdataWidth * y + x;
    behavior = gTilemapAndClipPointers.pClipBehaviors[gBgPointersAndDimensions.pClipDecomp[position]];
    clip = CLIPDATA_TILEMAP_AIR;
    if (behavior == CLIP_BEHAVIOR_UNDERWATER_ENERGY_TANK || behavior == CLIP_BEHAVIOR_UNDERWATER_MISSILE_TANK ||
        behavior == CLIP_BEHAVIOR_UNDERWATER_SUPER_MISSILE_TANK || behavior == CLIP_BEHAVIOR_UNDERWATER_POWER_BOMB_TANK) {
        clip = CLIPDATA_TILEMAP_FLAG | CLIPDATA_TILEMAP_WATER;
    }
    BgClipSetBg1BlockValue(0, y, x);
    BgClipSetClipdataBlockValue(clip, y, x);
    MinimapUpdateForCollectedItem(x, y);
}

void CoopAddItem(const u8* arg) {
    u32 area = arg[0], room = arg[1], type = arg[2], x = arg[3], y = arg[4], flags = arg[5];
    u32 i, n;
    struct ItemInfo* it;

    if (area >= AREAS || room == UCHAR_MAX) {
        return;
    }
    n = gNumberOfItemsCollected[area];
    if (n >= PER_AREA) {
        return;
    }
    for (i = 0; i < n; i++) {
        it = &gItemsCollected[area][i];
        if (it->room == room && it->xPosition == x && it->yPosition == y) {
            return; /* already this file's */
        }
    }
    it = &gItemsCollected[area][n];
    it->room = room;
    it->type = type;
    it->xPosition = x;
    it->yPosition = y;
    gNumberOfItemsCollected[area] = n + 1;
    if (gCoopState.reported[area] == n) {
        gCoopState.reported[area] = n + 1; /* the partner's: no need to report it back */
    }
    AddTank(type, flags & COOP_ITEM_REFILL);
    if (area == gCurrentArea && room == gCurrentRoom && type != ITEM_TYPE_ABILITY) {
        RemoveBlock(x, y);
    }
    CoopEmit(COOP_EV_GRANTED, 1, type, 0, 0, 0, 0, 0);
}
