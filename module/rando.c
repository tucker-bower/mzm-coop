/* The randomizer's abilities (D66). A randomized ROM (web/src/rando/) moves tanks itself, by
 * rewriting their blocks in the room data; abilities come from sprites, whose code checks
 * gEquipment for their vanilla ability on spawn and sets it on pickup.
 *
 * In split pools, the 14 ability locations hold a bijection of the 14 abilities, so a location
 * has been collected iff Samus already owns the ability placed there (`to = Placed(from)`).
 * Wrapping every ability sprite (all 11 Chozo statues + their balls/parts, Morph Ball,
 * Charge Beam, Power Grip) projects `from`'s equipment bit to match whether Samus owns `to`
 * while the sprite's AI runs, restores the real bits afterwards, and grants `to` (swapping
 * the banner) if the AI newly set `from`'s bit. This prevents both cycle softlocks (a statue
 * refusing to spawn because its vanilla item was found elsewhere) and infinite respawns.
 */
#include "module.h"
#include "gba.h"
#include "macros.h"
#include "globals.h"
#include "constants/game_state.h"
#include "constants/samus.h"
#include "constants/sprite.h"
#include "constants/text.h"
#include "structs/game_state.h"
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

/* The vanilla ability associated with a primary sprite id, or 0 for none (e.g. hint statues). */
static u32 VanillaOf(u32 primaryId) {
    switch (primaryId) {
        case PSPRITE_CHOZO_STATUE_LONG: return RANDO_LONG;
        case PSPRITE_CHARGE_BEAM: return RANDO_CHARGE;
        case PSPRITE_CHOZO_STATUE_ICE: return RANDO_ICE;
        case PSPRITE_CHOZO_STATUE_WAVE: return RANDO_WAVE;
        case PSPRITE_CHOZO_STATUE_PLASMA_BEAM: return RANDO_PLASMA;
        case PSPRITE_CHOZO_STATUE_BOMB: return RANDO_BOMB;
        case PSPRITE_CHOZO_STATUE_VARIA: return RANDO_VARIA;
        case PSPRITE_CHOZO_STATUE_GRAVITY: return RANDO_GRAVITY;
        case PSPRITE_MORPH_BALL: return RANDO_MORPH;
        case PSPRITE_CHOZO_STATUE_SPEEDBOOSTER: return RANDO_SPEED;
        case PSPRITE_CHOZO_STATUE_HIGH_JUMP: return RANDO_HI;
        case PSPRITE_CHOZO_STATUE_SCREW: return RANDO_SCREW;
        case PSPRITE_CHOZO_STATUE_SPACE_JUMP: return RANDO_SPACE;
        case PSPRITE_POWER_GRIP: return RANDO_GRIP;
    }
    return 0;
}

/* What the table puts in this room in place of `from`, or 0 for no change. */
static u32 Placed(u32 from) {
    const struct CoopRandoTable* t = RANDO;
    u32 i;
    for (i = 0; i < t->count; i++) {
        const struct CoopRandoEntry* e = &t->entries[i];
        boolu32 sameRoom = e->area == gCurrentArea &&
                           (e->room == gCurrentRoom || (from == RANDO_CHARGE && gCurrentArea == 0 && gCurrentRoom == 19));
        if (sameRoom && e->from == from) {
            return e->to >= RANDO_LONG && e->to < RANDO_ITEMS && e->to != from ? e->to : 0;
        }
    }
    return 0;
}

static boolu32 HasAbility(u32 item) {
    return (gEquipment.beamBombs & sAbilities(item).beam) != 0 || (gEquipment.suitMisc & sAbilities(item).suit) != 0;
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

/* Runs an ability sprite's AI, first sending it away if Samus already owns its item (#49). */
static void RunItem(u32 from, void (*ai)(void)) {
    if (HasAbility(from)) {
        CoopItemTaken();
    }
    ai();
}

/* Runs an ability/statue sprite with `from`'s equipment bit projected from whether Samus owns `to`. */
static void ItemAI(u32 from, void (*ai)(void)) {
    struct Equipment* e = &gEquipment;
    u32 to = from ? Placed(from) : 0;
    u8 realBeam, realSuit, fromBeam, fromSuit;
    boolu32 hadTo, gotFrom;

    if (to < RANDO_LONG) {
        RunItem(from, ai);
        return;
    }
    realBeam = e->beamBombs;
    realSuit = e->suitMisc;
    fromBeam = sAbilities(from).beam;
    fromSuit = sAbilities(from).suit;
    hadTo = HasAbility(to);
    if (hadTo) {
        e->beamBombs |= fromBeam;
        e->suitMisc |= fromSuit;
    } else {
        e->beamBombs &= ~fromBeam;
        e->suitMisc &= ~fromSuit;
    }
    RunItem(from, ai);
    gotFrom = !hadTo && ((e->beamBombs & fromBeam) != 0 || (e->suitMisc & fromSuit) != 0);
    e->beamBombs = realBeam;
    e->suitMisc = realSuit;
    if (gotFrom) {
        Give(to);
        gCoopState.bannerFrom = sAbilities(from).message;
        gCoopState.bannerTo = sAbilities(to).message;
        gCoopState.bannerTimer = BANNER_WAIT;
        gCoopState.randoSwaps++;
    }
}

/* A banner, before its first frame: the swapped item's, if it's the one we wait for. */
static void BannerAI(void (*ai)(void)) {
    if (gCoopState.bannerTimer && gCurrentSprite.pose == 0 && gCurrentSprite.roomSlot == gCoopState.bannerFrom) {
        gCurrentSprite.roomSlot = gCoopState.bannerTo;
        gCoopState.bannerTimer = 0;
    }
    ai();
}

void CoopRandoFrame(void) {
    if (gCoopState.bannerTimer) {
        gCoopState.bannerTimer--;
    }
    /* Starting items (#28): grant and activate any unowned starting bits as soon as a game
     * enters GM_INGAME (runs before InitAndLoadGenerics() spawns room 0's sprites). Checking
     * ~beamBombs / ~suitMisc preserves manual Status Screen toggles (which only clear *Activation). */
    if (TableValid() && gMainGameMode == GM_INGAME && gEquipment.suitType != SUIT_SUITLESS) {
        const struct CoopRandoTable* t = RANDO;
        u8 newBeams = t->startBeams & ~gEquipment.beamBombs;
        u8 newSuit = t->startSuit & ~gEquipment.suitMisc;
        if (newBeams) {
            gEquipment.beamBombs |= newBeams;
            gEquipment.beamBombsActivation |= newBeams;
        }
        if (newSuit) {
            gEquipment.suitMisc |= newSuit;
            gEquipment.suitMiscActivation |= newSuit;
        }
    }
}

/* From CoopBossAI, for the sprites it wraps for us. TRUE when it ran the AI. */
boolu32 CoopRandoAI(u32 key, void (*ai)(void)) {
    u32 from;

    if (key == PSPRITE_MESSAGE_BANNER) {
        BannerAI(ai);
        return TRUE;
    }
    if (key == (SSPRITE_CHOZO_BALL | COOP_AI_SECONDARY) ||
        key == (SSPRITE_CHOZO_STATUE_PART | COOP_AI_SECONDARY) ||
        key == (SSPRITE_UNKNOWN_ITEM_CHOZO_STATUE_PART | COOP_AI_SECONDARY)) {
        u32 slot = gCurrentSprite.primarySpriteRamSlot;
        from = slot < COOP_SPRITES ? VanillaOf(gSpriteData[slot].spriteId) : 0;
    } else {
        from = (key & COOP_AI_SECONDARY) ? 0 : VanillaOf(key);
        if (!from) {
            return FALSE;
        }
    }
    if (TableValid() && from) {
        ItemAI(from, ai);
    } else if (from) {
        RunItem(from, ai);
    } else {
        ai();
    }
    return TRUE;
}
