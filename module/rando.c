/* The randomizer's abilities (D66). A randomized ROM (web/src/rando/) moves tanks itself, by
 * rewriting their blocks in the room data; abilities come from sprites, whose code decides
 * the item, so the ROM carries a table (COOP_RANDO_TABLE) and the module swaps them here.
 *
 * Each sprite that hands out an ability (the Chozo statues' balls, the unknown-item statues,
 * the Morph Ball, the Charge Beam, the Power Grip) runs as the game has it, and if it gave
 * an ability, the table's item for this room is given instead. Its message banner, spawned
 * then or soon after, is changed to the new item's, and the game's own banner code then
 * turns it on (gCurrentItemBeingAcquired, the status screen), as for the item it names.
 * The game's events stay as it sets them: they're the place's (a statue used, a room's
 * state after it), which is how the randomizer's logic counts them too.
 */
#include "module.h"
#include "gba.h"
#include "macros.h"
#include "globals.h"
#include "constants/samus.h"
#include "constants/sprite.h"
#include "constants/text.h"
#include "structs/samus.h"
#include "structs/sprite.h"
#include "structs/connection.h"

#define RANDO ((const struct CoopRandoTable*)COOP_RANDO_TABLE)
#define UNKNOWN_SUIT (SMF_GRAVITY_SUIT | SMF_SPACE_JUMP) /* the unknown items: these and Plasma */
#define BANNER_WAIT CONVERT_SECONDS(10.f) /* an unknown-item statue's banner comes after its ball opens */

/* Each ability: its bit in beamBombs (beam) or suitMisc (suit), and its banner. */
static const struct {
    u8 item; /* itself, and fields in this order: the table is unlike any of the game's (the patch holds no retail runs) */
    u8 message;
    u8 beam;
    u8 suit;
} sAbilityTable[RANDO_ITEMS - RANDO_LONG] = {
    [RANDO_LONG - RANDO_LONG] = { RANDO_LONG, MESSAGE_LONG_BEAM, BBF_LONG_BEAM, 0 },
    [RANDO_CHARGE - RANDO_LONG] = { RANDO_CHARGE, MESSAGE_CHARGE_BEAM, BBF_CHARGE_BEAM, 0 },
    [RANDO_ICE - RANDO_LONG] = { RANDO_ICE, MESSAGE_ICE_BEAM, BBF_ICE_BEAM, 0 },
    [RANDO_WAVE - RANDO_LONG] = { RANDO_WAVE, MESSAGE_WAVE_BEAM, BBF_WAVE_BEAM, 0 },
    [RANDO_PLASMA - RANDO_LONG] = { RANDO_PLASMA, MESSAGE_UKNOWN_ITEM_PLASMA, BBF_PLASMA_BEAM, 0 },
    [RANDO_BOMB - RANDO_LONG] = { RANDO_BOMB, MESSAGE_BOMB, BBF_BOMBS, 0 },
    [RANDO_VARIA - RANDO_LONG] = { RANDO_VARIA, MESSAGE_VARIA_SUIT, 0, SMF_VARIA_SUIT },
    [RANDO_GRAVITY - RANDO_LONG] = { RANDO_GRAVITY, MESSAGE_UNKNOWN_ITEM_GRAVITY, 0, SMF_GRAVITY_SUIT },
    [RANDO_MORPH - RANDO_LONG] = { RANDO_MORPH, MESSAGE_MORPH_BALL, 0, SMF_MORPH_BALL },
    [RANDO_SPEED - RANDO_LONG] = { RANDO_SPEED, MESSAGE_SPEED_BOOSTER, 0, SMF_SPEEDBOOSTER },
    [RANDO_HI - RANDO_LONG] = { RANDO_HI, MESSAGE_HIGH_JUMP, 0, SMF_HIGH_JUMP },
    [RANDO_SCREW - RANDO_LONG] = { RANDO_SCREW, MESSAGE_SCREW_ATTACK, 0, SMF_SCREW_ATTACK },
    [RANDO_SPACE - RANDO_LONG] = { RANDO_SPACE, MESSAGE_UNKNOWN_ITEM_SPACE_JUMP, 0, SMF_SPACE_JUMP },
    [RANDO_GRIP - RANDO_LONG] = { RANDO_GRIP, MESSAGE_POWER_GRIP, 0, SMF_POWER_GRIP },
};

#define sAbilities(i) sAbilityTable[(i) - RANDO_LONG]

static boolu32 TableValid(void) {
    const struct CoopRandoTable* t = RANDO;
    return t->magic[0] == COOP_RANDO_MAGIC0 && t->magic[1] == COOP_RANDO_MAGIC1 &&
           t->version == COOP_RANDO_VERSION && t->count <= COOP_RANDO_MAX;
}

/* The ability these new bits are, or 0. */
static u32 AbilityOf(u32 beam, u32 suit) {
    u32 i;
    for (i = RANDO_LONG; i < RANDO_ITEMS; i++) {
        if ((sAbilities(i).beam && sAbilities(i).beam == beam && !suit) ||
            (sAbilities(i).suit && sAbilities(i).suit == suit && !beam)) {
            return i;
        }
    }
    return 0;
}

/* What the table puts in this room in place of `from`, or 0 for no change. */
static u32 Placed(u32 from) {
    const struct CoopRandoTable* t = RANDO;
    u32 i;
    for (i = 0; i < t->count; i++) {
        const struct CoopRandoEntry* e = &t->entries[i];
        if (e->area == gCurrentArea && e->room == gCurrentRoom && e->from == from) {
            return e->to < RANDO_ITEMS && e->to != from ? e->to : 0;
        }
    }
    return 0;
}

static void Give(u32 item) {
    struct Equipment* e = &gEquipment;
    e->beamBombs |= sAbilities(item).beam;
    e->suitMisc |= sAbilities(item).suit;
    /* After the suit, an unknown item works at once (the suit turned on the ones held then). */
    if (e->suitType == SUIT_FULLY_POWERED && (sAbilities(item).suit & UNKNOWN_SUIT)) {
        e->suitMiscActivation |= sAbilities(item).suit;
    }
    if (e->suitType == SUIT_FULLY_POWERED && (sAbilities(item).beam & BBF_PLASMA_BEAM)) {
        e->beamBombsActivation |= BBF_PLASMA_BEAM;
    }
}

/* An item sprite's AI, then the swap if it gave an ability. */
static void ItemAI(void (*ai)(void)) {
    struct Equipment* e = &gEquipment;
    u32 beam = e->beamBombs, suit = e->suitMisc, from, to;

    ai();
    beam = e->beamBombs & ~beam;
    suit = e->suitMisc & ~suit;
    if (!(beam | suit)) {
        return;
    }
    from = AbilityOf(beam, suit);
    to = from ? Placed(from) : 0;
    if (to < RANDO_LONG) { /* none, or a tank: this table moves abilities only (tanks are in the rooms) */
        return;
    }
    e->beamBombs &= ~beam;
    e->suitMisc &= ~suit;
    Give(to);
    gCoopState.bannerFrom = sAbilities(from).message;
    gCoopState.bannerTo = sAbilities(to).message;
    gCoopState.bannerTimer = BANNER_WAIT;
    gCoopState.randoSwaps++;
}

/* A banner, before its first frame: the swapped item's, if it's the one we wait for. */
static void BannerAI(void (*ai)(void)) {
    if (gCoopState.bannerTimer && gCurrentSprite.pose == 0 && gCurrentSprite.roomSlot == gCoopState.bannerFrom) {
        gCurrentSprite.roomSlot = gCoopState.bannerTo;
        gCoopState.bannerTimer = 0;
    }
    ai();
}

/* From CoopBossAI, for the sprites it wraps for us. TRUE when it ran the AI. */
boolu32 CoopRandoAI(u32 key, void (*ai)(void)) {
    switch (key) {
        case SSPRITE_CHOZO_BALL | COOP_AI_SECONDARY:
        case PSPRITE_CHOZO_STATUE_SPACE_JUMP:
        case PSPRITE_CHOZO_STATUE_GRAVITY:
        case PSPRITE_CHOZO_STATUE_PLASMA_BEAM:
        case PSPRITE_MORPH_BALL:
        case PSPRITE_CHARGE_BEAM:
        case PSPRITE_POWER_GRIP:
            if (TableValid()) {
                ItemAI(ai);
            } else {
                ai();
            }
            return TRUE;
        case PSPRITE_MESSAGE_BANNER:
            if (gCoopState.bannerTimer) {
                gCoopState.bannerTimer--;
            }
            BannerAI(ai);
            return TRUE;
    }
    return FALSE;
}
