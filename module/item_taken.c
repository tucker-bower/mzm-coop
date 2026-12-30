/* An upgrade the partner took, gone from this room too (#49).
 *
 * An ability's sprite (the Morph Ball, the Charge Beam, Power Grip, a Chozo statue's ball)
 * checks the equipment only when it spawns: when the partner takes it while this player is
 * in the room, the bit arrives (progress.c) but the item stays, drawn and touchable for
 * nothing. Each frame, before such a sprite's AI runs (rando.c wraps them all, with the bit
 * projected for a randomized seed), if this file now owns its item and it's still waiting
 * to be taken, it's sent to its own "being taken" pose: its flashing frame then sees no
 * banner holding the game (gPreventMovementTimer) and removes it, and its glow with it, as
 * the game does after the finder's banner.
 */
#include "module.h"
#include "gba.h"
#include "globals.h"
#include "constants/sprite.h"
#include "structs/sprite.h"
#include "sprites_ai/chozo_statue.h"

#define POSE_WAITING 0x9  /* the Morph Ball's, Charge Beam's and Power Grip's idle pose */
#define POSE_TAKEN 0x23   /* and their "being taken" pose, the Chozo ball's too */
#define CHARGE_BEAM_POSE_SPAWN_GLOW 0xA
#define CHARGE_BEAM_POSE_IDLE_INIT 0xB

void CoopItemTaken(void) {
    struct SpriteData* s = &gCurrentSprite;
    u32 pose = s->pose;

    if (s->properties & SP_SECONDARY_SPRITE) {
        if (s->spriteId == SSPRITE_CHOZO_BALL &&
            (pose == CHOZO_BALL_POSE_DO_NOTHING || pose == CHOZO_BALL_POSE_IDLE || pose == CHOZO_BALL_POSE_REVEALING)) {
            s->pose = CHOZO_BALL_POSE_GETTING;
        }
        return;
    }
    switch (s->spriteId) {
        case PSPRITE_CHARGE_BEAM:
            if (pose == POSE_WAITING || pose == CHARGE_BEAM_POSE_IDLE_INIT) {
                u32 glow = s->work1; /* the glow it spawned; its own pickup kills it the same way */
                if (glow < MAX_AMOUNT_OF_SPRITES) {
                    gSpriteData[glow].status = 0;
                }
                s->pose = POSE_TAKEN;
            } else if (pose == CHARGE_BEAM_POSE_SPAWN_GLOW) {
                s->pose = POSE_TAKEN; /* no glow yet */
            }
            break;
        case PSPRITE_MORPH_BALL: /* its glow copies its status */
        case PSPRITE_POWER_GRIP: /* its glow goes when it leaves its idle pose */
            if (pose == POSE_WAITING) {
                s->pose = POSE_TAKEN;
            }
            break;
    }
}
