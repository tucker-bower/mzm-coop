/* A Metroid holding on to one of you (#73, D81). The game knows one Samus: the Metroid AI takes
 * hold of the one it sees, lets go for the bombs it sees, and slows her by one flag. With two,
 * each game speaks for its own Samus: a Metroid that touches her holds her, and a bomb there
 * makes it let go. A guest's game does it at once and tells the authority (enemies.c ReportHits,
 * COOP_HIT_LATCH and COOP_HIT_UNLATCH), whose Metroid does the same.
 *
 * Who is held: COOP_SLOT_AIM_PARTNER of its slot, fixed while it holds (aim.c), and for the
 * partner's game the sprite's xPositionSpawn, which a Metroid doesn't use. */
#include "module.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "constants/sprite.h"
#include "structs/samus.h"
#include "structs/sprite.h"
#include "structs/connection.h"
#include "data/sprites/metroid.h"

/* sprites_ai/metroid.c's own */
#define METROID_POSE_MOVING 0x9
#define METROID_POSE_GRAB_SAMUS_INIT 0x42
#define METROID_POSE_SAMUS_GRABBED 0x43

#define HOLDER_MINE 1
#define HOLDER_PARTNER 2

boolu32 CoopLatched(const struct SpriteData* s) {
    return (s->status & SPRITE_STATUS_EXISTS) && !(s->properties & SP_SECONDARY_SPRITE) &&
           s->spriteId == PSPRITE_METROID &&
           (s->pose == METROID_POSE_GRAB_SAMUS_INIT || s->pose == METROID_POSE_SAMUS_GRABBED);
}

/* The authority's Metroid `a`, as a guest: whether it holds our Samus (its partner). */
boolu32 CoopLatchedOnGuest(const struct SpriteData* a) {
    return CoopLatched(a) && a->xPositionSpawn == HOLDER_PARTNER;
}

/* Whether a Metroid already holds this Samus (the partner's, or ours). One each. */
static boolu32 Held(u32 partner) {
    u32 i;

    for (i = 0; i < COOP_SPRITES; i++) {
        if (CoopLatched(&gSpriteData[i]) && !(gCoopState.slot[i].flags & COOP_SLOT_AIM_PARTNER) == !partner) {
            return TRUE;
        }
    }
    return FALSE;
}

static boolu32 CanLatch(const struct SpriteData* s) {
    return s->spriteId == PSPRITE_METROID && !(s->properties & (SP_SECONDARY_SPRITE | SP_DESTROYED)) &&
           s->pose == METROID_POSE_MOVING && s->freezeTimer == 0 && s->health != 0;
}

/* Takes hold, as MetroidMovement does. */
static void Latch(struct SpriteData* s, struct CoopSlot* c, u32 partner) {
    s->pose = METROID_POSE_GRAB_SAMUS_INIT;
    s->status |= SPRITE_STATUS_IGNORE_PROJECTILES;
    s->xPositionSpawn = partner ? HOLDER_PARTNER : HOLDER_MINE;
    c->flags = partner ? c->flags | COOP_SLOT_AIM_PARTNER : c->flags & ~COOP_SLOT_AIM_PARTNER;
}

/* Lets go, as MetroidSamusGrabbed does for a bomb. */
static void Unlatch(struct SpriteData* s) {
    u32 velocity = MOD_AND(gSpriteRng, 2) ? HALF_BLOCK_SIZE - PIXEL_SIZE : QUARTER_BLOCK_SIZE;

    s->pose = METROID_POSE_MOVING;
    s->paletteRow = 0;
    s->ignoreSamusCollisionTimer = CONVERT_SECONDS(.25f);
    s->status &= ~(SPRITE_STATUS_FACING_DOWN | SPRITE_STATUS_IGNORE_PROJECTILES);
    s->work0 = 0;
    s->work3 = velocity;
    s->work1 = 0;
    s->work2 = velocity;
    s->pOam = sMetroidOam_Moving;
    s->animationDurationCounter = 0;
    s->currentAnimationFrame = 0;
    s->frozenPaletteRowOffset = 0;
}

/* Before a Metroid's AI: if it touches our Samus, and none has her, it takes hold of her,
 * whichever of you it was after. TRUE if it did: that's its frame, as in the game. */
boolu32 CoopLatchTouch(struct CoopSlot* c) {
    if (!(gCurrentSprite.status & SPRITE_STATUS_SAMUS_COLLIDING) || !CanLatch(&gCurrentSprite) || Held(FALSE)) {
        return FALSE;
    }
    Latch(&gCurrentSprite, c, FALSE);
    return TRUE;
}

/* After its AI: who it holds, for the partner's game. */
void CoopLatchMark(const struct CoopSlot* c) {
    if (CoopLatched(&gCurrentSprite)) {
        gCurrentSprite.xPositionSpawn = (c->flags & COOP_SLOT_AIM_PARTNER) ? HOLDER_PARTNER : HOLDER_MINE;
    }
}

/* The partner is down, gone or elsewhere: a Metroid that had them lets go. */
void CoopLatchPartnerGone(struct CoopSlot* c) {
    if (CoopLatched(&gCurrentSprite) && (c->flags & COOP_SLOT_AIM_PARTNER)) {
        c->flags &= ~COOP_SLOT_AIM_PARTNER;
        Unlatch(&gCurrentSprite);
    }
}

/* Authority: a Metroid took hold of the partner in their game, or let go of one of you there. */
void CoopLatchApply(struct SpriteData* s, struct CoopSlot* c, u32 flags) {
    if (flags & COOP_HIT_UNLATCH) {
        if (CoopLatched(s)) {
            Unlatch(s);
        }
    } else if (CanLatch(s) && !Held(TRUE)) {
        Latch(s, c, TRUE);
    }
}

/* The flag that slows Samus: exactly while a Metroid holds ours. The game sets and clears it in
 * the AI's own steps, which a guest can miss (the snapshot moves the pose). */
void CoopLatchFrame(void) {
    if (gCoopLink.options & COOP_OPT_LINKED) {
        gEquipment.grabbedByMetroid = Held(FALSE);
    }
}
