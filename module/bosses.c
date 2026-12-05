/* Shared bosses (M6): docs/design/shared-bosses.md.
 *
 * Both games run their own boss: its AI, its background, its cutscenes and the events
 * its death sets are each game's own, so nothing about them needs to be in step. What's
 * shared is its health. Each frame, while the partner is in the room, a drop in a boss
 * sprite's health that our command didn't cause is our Samus's hit: it goes out as
 * COOP_EV_BOSS_HIT, with the health it left. The partner's game takes it off the same
 * sprite, down to the lower of the two, so both fight one health pool. A kill kills it
 * with the game's own ProjectileDealDamage, and each game then plays its own death.
 */
#include "module.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "constants/game_state.h"
#include "constants/sprite.h"
#include "structs/connection.h"
#include "structs/game_state.h"
#include "structs/sprite.h"
#include "projectile_util.h"

/* The bosses (and minibosses) whose health is shared. Their secondary sprites (Mother
 * Brain's eye, Deorem's eye, the cocoon's vines) are shared with them. */
static const u8 sBossIds[] = {
    PSPRITE_KRAID, PSPRITE_RIDLEY, PSPRITE_MOTHER_BRAIN, PSPRITE_MECHA_RIDLEY, PSPRITE_IMAGO,
    PSPRITE_IMAGO_COCOON, PSPRITE_DEOREM_FIRST_LOCATION, PSPRITE_DEOREM_SECOND_LOCATION, PSPRITE_ACID_WORM,
    PSPRITE_ZEBETITE_ONE_AND_THREE, PSPRITE_ZEBETITE_TWO_AND_FOUR, /* Mother Brain's barriers */
};

static boolu32 BossId(u32 id) {
    u32 i;
    for (i = 0; i < sizeof(sBossIds); i++) {
        if (sBossIds[i] == id) {
            return TRUE;
        }
    }
    return FALSE;
}

/* Whether slot n holds a boss or one of its parts. */
static boolu32 Boss(u32 n) {
    const struct SpriteData* s = &gSpriteData[n];
    const struct SpriteData* parent;

    if (!(s->status & SPRITE_STATUS_EXISTS)) {
        return FALSE;
    }
    if (!(s->properties & SP_SECONDARY_SPRITE)) {
        return BossId(s->spriteId);
    }
    if (s->primarySpriteRamSlot >= COOP_SPRITES) {
        return FALSE;
    }
    parent = &gSpriteData[s->primarySpriteRamSlot];
    return (parent->status & SPRITE_STATUS_EXISTS) && !(parent->properties & SP_SECONDARY_SPRITE) &&
           BossId(parent->spriteId);
}

static u32 Kind(const struct SpriteData* s) {
    return (s->properties & SP_SECONDARY_SPRITE) ? COOP_BOSS_SECONDARY : 0;
}

/* Whether a living boss is in the room: entering one brings the partner (D35). */
boolu32 CoopBossHere(void) {
    u32 i;
    for (i = 0; i < COOP_SPRITES; i++) {
        if (Boss(i) && gSpriteData[i].health != 0 && !(gSpriteData[i].properties & SP_DESTROYED)) {
            return TRUE;
        }
    }
    return FALSE;
}

void CoopBossesReset(void) {
    u32 i;
    for (i = 0; i < COOP_SPRITES; i++) {
        gCoopState.boss[i].id = COOP_SLOT_NONE;
    }
}

/* Each frame, after the partner's hits were applied: report ours, remember the rest. */
void CoopBossesFrame(void) {
    struct CoopBoss* b;
    const struct SpriteData* s;
    u32 i, flags, damage;
    boolu32 together = gCoopLink.role != COOP_ROLE_ALONE;

    if (gSubGameMode1 != SUB_GAME_MODE_PLAYING) {
        return;
    }
    for (i = 0; i < COOP_SPRITES; i++) {
        b = &gCoopState.boss[i];
        s = &gSpriteData[i];
        if (!Boss(i)) {
            b->id = COOP_SLOT_NONE;
            continue;
        }
        if (b->id != s->spriteId || b->kind != Kind(s)) {
            b->id = s->spriteId; /* new here: its health so far is the game's, not a hit */
            b->kind = Kind(s);
            b->health = s->health;
            continue;
        }
        if (together && s->health < b->health) {
            damage = b->health - s->health;
            flags = b->kind;
            if (s->health == 0 || (s->properties & SP_DESTROYED)) {
                flags |= COOP_BOSS_KILLED;
            }
            if (!CoopEmit(COOP_EV_BOSS_HIT, i | flags, s->spriteId, damage & 0xFF, damage >> 8, s->health & 0xFF,
                          s->health >> 8, gCurrentRoom)) {
                continue; /* the ring is full: report it next frame */
            }
        }
        b->health = s->health;
    }
}

/* The partner's hit on their copy of this boss: take it off ours, down to their health.
 * Even while ours is in its intro and can't be shot: it keeps the health, and its AI acts
 * on it (a boss at 0 dies) once its fight starts. */
void CoopApplyBossHit(const u8* arg) {
    struct SpriteData* s;
    struct CoopBoss* b;
    u32 slot = arg[0] & COOP_BOSS_SLOT, flags = arg[0] & ~COOP_BOSS_SLOT;
    u32 damage = arg[2] | (arg[3] << 8), theirs = arg[4] | (arg[5] << 8), target, applied;

    if (slot >= COOP_SPRITES || arg[6] != gCurrentRoom || !Boss(slot)) {
        return;
    }
    s = &gSpriteData[slot];
    if (s->spriteId != arg[1] || Kind(s) != (flags & COOP_BOSS_SECONDARY)) {
        return;
    }
    if (s->health == 0 || (s->properties & SP_DESTROYED)) {
        return; /* already dying here */
    }
    target = s->health > damage ? s->health - damage : 0;
    if (theirs < target) {
        target = theirs; /* they're further on (they fought it before we came in) */
    }
    if (flags & COOP_BOSS_KILLED) {
        target = 0;
    }
    if (target >= s->health) {
        return;
    }
    applied = s->health - target;
    if (target == 0) {
        ProjectileDealDamage(s, s->health); /* as the game kills it: SP_DESTROYED, its dying pose */
    } else {
        s->health = target;
        s->properties |= SP_DAMAGED;
        if (SPRITE_GET_ISFT(*s) < 2) {
            SPRITE_CLEAR_AND_SET_ISFT(*s, 2); /* a flash, without making it invincible to our own shots */
        }
    }
    b = &gCoopState.boss[slot];
    if (b->id == s->spriteId && b->kind == Kind(s)) {
        b->health = b->health > applied ? b->health - applied : 0; /* not ours to report */
    }
}
