/* The partner's power bomb (D54): their blast plays in your game too, when you're in the
 * same room, as the game's own blast (the flash, the haze, the shake, the sound). Only seen:
 * - Enemies: the partner's game hits them, and shared enemies take it from there (D32), so
 *   the blast here keeps its hitbox far outside the room.
 * - Blocks: it breaks the blocks it would there (never-reform ones are shared anyway, D45),
 *   but reveals nothing (the game's "owner" set, which skips the reveal).
 * One blast at a time, as the game has one: while one plays you can't lay your own, as alone. */
#include "module.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "power_bomb_explosion.h"
#include "constants/power_bomb_explosion.h"
#include "structs/power_bomb_explosion.h"
#include "constants/game_state.h"
#include "structs/game_state.h"
#include "structs/connection.h"

#define PARTNER_OWNER 1         /* gCurrentPowerBomb.owner: the partner's (the game's own is 0) */
#define OUT_OF_ROOM 0x6000      /* hitbox offset past any room (255 blocks is 0x3FC0) */

/* Our presence: a count of our blasts started, and where the last is. */
void CoopPowerBombWrite(struct CoopSamus* s) {
    struct CoopState* st = &gCoopState;
    boolu32 ours = gCurrentPowerBomb.animationState != PB_STATE_NONE && gCurrentPowerBomb.owner != PARTNER_OWNER;

    if (ours && !st->ownBlast) {
        st->powerBombs++;
    }
    st->ownBlast = ours;
    s->powerBombs = st->powerBombs;
    s->powerBombX = gCurrentPowerBomb.xPosition;
    s->powerBombY = gCurrentPowerBomb.yPosition;
}

/* Each frame, before the game's: start the partner's new blast here, and keep its hitbox away. */
void CoopPowerBombFrame(void) {
    struct CoopState* st = &gCoopState;
    const struct CoopSamus* p = &gCoopLink.partner;
    boolu32 here = (gCoopLink.options & COOP_OPT_LINKED) && p->valid && p->area == gCurrentArea && p->room == gCurrentRoom;

    if (p->powerBombs != st->partnerPowerBombs) {
        st->partnerPowerBombs = p->powerBombs;
        if (here && gSubGameMode1 == SUB_GAME_MODE_PLAYING && gCurrentPowerBomb.animationState == PB_STATE_NONE &&
            !gCurrentPowerBomb.powerBombPlaced) {
            PowerBombExplosionStart(p->powerBombX, p->powerBombY, PARTNER_OWNER);
            st->partnerBlasts++;
        }
    }
    if (gCurrentPowerBomb.animationState != PB_STATE_NONE && gCurrentPowerBomb.owner == PARTNER_OWNER) {
        gCurrentPowerBomb.hitboxTop = gCurrentPowerBomb.hitboxBottom = OUT_OF_ROOM;
        gCurrentPowerBomb.hitboxLeft = gCurrentPowerBomb.hitboxRight = OUT_OF_ROOM;
    }
}
