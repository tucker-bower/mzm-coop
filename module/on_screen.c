/* Enemies that wait to be on screen (#74, D81): a Metroid to wake, a Skree to dive, a Polyp or a
 * cannon to shoot. That's the screen of the game that runs them, so for a guest away from the
 * authority they never did. In the authority's game, the partner's screen counts too. Only at
 * the step that waits: elsewhere the same check is for sounds, which stay the partner's. */
#include "module.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "sprite.h"
#include "constants/sprite.h"
#include "structs/bg_clip.h"
#include "structs/sprite.h"

/* The poses are private to each enemy's file in sprites_ai. */
static boolu32 Waits(void) {
    u32 pose = gCurrentSprite.pose;

    switch (gCurrentSprite.spriteId) {
        case PSPRITE_METROID:
            return pose == 0x1; /* METROID_POSE_CHECK_SPAWN */
        case PSPRITE_SKREE_GREEN:
        case PSPRITE_SKREE_BLUE:
            return pose == 0x9; /* SKREE_POSE_IDLE */
        case PSPRITE_DESSGEEGA_AFTER_LONG_BEAM:
            return pose == 0x11; /* DESSGEEGA_POSE_LONG_BEAM_DETECT */
        case PSPRITE_POLYP:
            return pose == 0x9; /* POLYP_POSE_IDLE */
        case PSPRITE_BLACK_SPACE_PIRATE:
            return pose == 0x1; /* BLACK_SPACE_PIRATE_POSE_INACTIVE */
        case PSPRITE_RINKA_ORANGE:
        case PSPRITE_RINKA_GREEN:
        case PSPRITE_RINKA_MOTHER_BRAIN:
        case PSPRITE_RINKA_MOTHER_BRAIN2:
        case PSPRITE_RINKA_MOTHER_BRAIN3:
        case PSPRITE_RINKA_MOTHER_BRAIN4:
        case PSPRITE_RINKA_MOTHER_BRAIN5:
        case PSPRITE_RINKA_MOTHER_BRAIN6:
        case PSPRITE_CANNON:
        case PSPRITE_CANNON2:
        case PSPRITE_CANNON3:
            return TRUE; /* no sounds to keep home */
        default:
            return FALSE;
    }
}

/* Before the AI, with the partner here. The game sets the bit for our own screen again after. */
void CoopOnPartnerScreen(void) {
    u16 x, y;

    if (gCoopLink.role != COOP_ROLE_AUTHORITY || (gCurrentSprite.status & SPRITE_STATUS_ONSCREEN) || !Waits()) {
        return;
    }
    x = gBg1XPosition;
    y = gBg1YPosition;
    gBg1XPosition = gCoopLink.partner.camX;
    gBg1YPosition = gCoopLink.partner.camY;
    SpriteCheckOnScreen(&gCurrentSprite);
    gBg1XPosition = x;
    gBg1YPosition = y;
}
