/* Enemies go for the nearer Samus (M4, D47): either of you can be their target. Each shared
 * enemy's AI (enemies.c's list, not drops) is wrapped: when the partner is in the room, in
 * play, and nearer to it than ours by more than a margin (and back again likewise, so an
 * enemy between you doesn't flicker), the AI runs seeing the partner's Samus, as a boss's does
 * when it goes for them (bosses.c). What it does to "Samus" then is undone: the partner's game
 * does that, to them. Both games take the same view (each has the other as its partner), so a
 * guest's prediction goes the way the authority's game does. docs/design/shared-enemies.md. */
#include "module.h"
#include "ext.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "constants/sprite.h"
#include "structs/samus.h"
#include "structs/sprite.h"
#include "structs/game_state.h"
#include "structs/connection.h"

#define MARGIN (BLOCK_SIZE * 2) /* nearer by this much to turn to the other */

/* The AIs we wrap, at their sprite ids (hooks.s; the patcher fills the hooked ones). */
extern void (*const gCoopEnemyAIOriginal[256])(void);

static u32 Distance(const struct SamusData* d) {
    s32 dx = (s32) gCurrentSprite.xPosition - d->xPosition;
    s32 dy = (s32) gCurrentSprite.yPosition - d->yPosition;

    return (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy);
}

/* Whether the partner is here to be gone for. */
static boolu32 PartnerHere(void) {
    const struct CoopSamus* p = &gCoopLink.partner;

    return (gCoopLink.options & COOP_OPT_LINKED) && p->valid && p->area == gCurrentArea && p->room == gCurrentRoom &&
           !(p->flags & (COOP_SELF_DYING | COOP_SELF_FALLEN));
}

void CoopEnemyAI(void) {
    void (*ai)(void) = gCoopEnemyAIOriginal[gCurrentSprite.spriteId];
    const struct CoopSamus* p = &gCoopLink.partner;
    struct CoopState* st = &gCoopState;
    struct CoopSlot* c;
    struct SamusData samus;
    struct SamusPhysics physics;
    u16 energy;
    u8 grabbed;
    u32 mine, theirs;

    if (gCoopLink.magic != COOP_MAGIC) {
        ai();
        return;
    }
    CoopFreeBegin();
    c = &st->slot[CoopCurrentSlot()];
    if (!PartnerHere()) {
        CoopLatchPartnerGone(c);
        ai();
        return;
    }
    mine = Distance(&gSamusData);
    theirs = Distance(&p->data);
    if (CoopLatched(&gCurrentSprite)) {
        /* a Metroid stays on the one it holds */
    } else if (c->flags & COOP_SLOT_AIM_PARTNER) {
        if (mine + MARGIN < theirs) {
            c->flags &= ~COOP_SLOT_AIM_PARTNER;
        }
    } else if (theirs + MARGIN < mine) {
        c->flags |= COOP_SLOT_AIM_PARTNER;
    }
    if (CoopLatchTouch(c)) {
        return;
    }
    CoopOnPartnerScreen();
    if (!(c->flags & COOP_SLOT_AIM_PARTNER)) {
        CoopFreeEnd();
        ai();
        CoopLatchMark(c);
        return;
    }
    samus = gSamusData;
    physics = gSamusPhysics;
    energy = gEquipment.currentEnergy;
    grabbed = gEquipment.grabbedByMetroid;
    gSamusData = p->data;
    gSamusPhysics = p->physics;
    CoopFreeEnd();
    ai();
    CoopFreeBegin();
    gSamusData = samus;
    gSamusPhysics = physics;
    gEquipment.currentEnergy = energy;
    gEquipment.grabbedByMetroid = grabbed;
    CoopLatchMark(c);
    st->enemyAims++;
    CoopFreeEnd();
}
