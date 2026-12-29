/* Escapes together (M6, D46): Zebes's after Mother Brain, Chozodia's after Mecha Ridley.
 * - One timer. Each game runs the game's own; the host sends this game the partner's time
 *   left (COOP_CMD_ESCAPE), and a game more than a second behind takes it. So both show the
 *   lower, and a pause gives nobody time.
 * - Out together. Boarding the ship (the gunship, the escape ship) sets the game's "escaped"
 *   event, as alone; then the ship waits, closed, until the partner has boarded theirs, and
 *   both take off. If the partner's time runs out first, both fail: the one waiting in the
 *   ship too, with the game's own escape-failed effect.
 * A partner who isn't linked waits for nobody. docs/design/escapes.md. */
#include "module.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "escape.h"
#include "event.h"
#include "color_fading.h"
#include "constants/escape.h"
#include "constants/event.h"
#include "constants/color_fading.h"
#include "constants/sprite.h"
#include "constants/samus.h"
#include "structs/samus.h"
#include "structs/escape.h"
#include "structs/sprite.h"

#define GUNSHIP_POSE_START_ESCAPING 0x13 /* (gunship.c) closed, Samus aboard, counting to take off */
#define GUNSHIP_POSE_DO_NOTHING_ESCAPE 0x19 /* (gunship.c) flown off: the last of its escape poses */
#define ESCAPE_SHIP_POSE_CLOSED 0x25    /* (escape_ship.c) closed, Samus aboard, counting to move */
#define ESCAPE_SHIP_CLOSED_WAIT (CONVERT_SECONDS(.5f))
#define CATCH_UP 100 /* hundredths: closer than a second is latency, not a pause */

static u32 TimeLeft(void) {
    const struct EscapeDigits* d = &gEscapeTimerDigits;
    return ((d->minutesTens * 10 + d->minutesOnes) * 60 + d->secondsTens * 10 + d->secondsOnes) * 100 + d->tenths * 10 +
           d->hundredths;
}

static void SetTimeLeft(u32 left) {
    u32 seconds = left / 100;

    if (seconds / 60 > 99) {
        return;
    }
    CREATE_ESCAPE_TIMER(seconds / 60, seconds % 60, left % 100);
}

void CoopEscapeReset(void) {
    gCoopState.escapeFailed = FALSE;
    gCoopState.partnerEscape = 0;
}

/* What this game is in: COOP_ESCAPE_* bits for the host. */
u32 CoopEscapeState(void) {
    u32 s = 0;

    if (gCurrentEscapeStatus == ESCAPE_STATUS_NONE && gCoopState.escapeFailed && gPreventMovementTimer == 0) {
        gCoopState.escapeFailed = FALSE;
    }
    if (gCurrentEscapeStatus == ESCAPE_STATUS_HAPPENNING && EscapeDetermineTimer() != ESCAPE_NONE) {
        s |= COOP_ESCAPE_RUNNING;
    }
    if (gCurrentEscapeStatus == ESCAPE_STATUS_FAILED || gCoopState.escapeFailed) {
        s |= COOP_ESCAPE_FAILED;
    }
    if (CHECK_EVENT(EVENT_ESCAPED_ZEBES)) {
        s |= COOP_ESCAPE_OUT_OF_ZEBES;
    }
    if (CHECK_EVENT(EVENT_ESCAPED_CHOZODIA)) {
        s |= COOP_ESCAPE_OUT_OF_CHOZODIA;
    }
    return s;
}

/* time left (3 bytes, hundredths), the partner's COOP_ESCAPE_* bits. */
void CoopEscapeCommand(const u8* a) {
    struct CoopState* st = &gCoopState;
    u32 left = a[0] | (a[1] << 8) | (a[2] << 16), theirs = a[3];

    st->partnerEscape = theirs | COOP_ESCAPE_HEARD;
    if (!(CoopEscapeState() & COOP_ESCAPE_RUNNING)) {
        return;
    }
    if (theirs & COOP_ESCAPE_FAILED) {
        left = 0; /* the game fails ours at its next second */
    } else if (!(theirs & COOP_ESCAPE_RUNNING)) {
        return;
    }
    if (left + CATCH_UP < TimeLeft() || (left == 0 && TimeLeft() != 0)) {
        SetTimeLeft(left);
        st->escapeSyncs++;
    }
}

/* Whether a ship with this "out" bit waits: linked, and the partner hasn't boarded theirs. */
static boolu32 Waiting(u32 out) {
    u32 theirs = gCoopState.partnerEscape;

    return (gCoopLink.options & COOP_OPT_LINKED) && (theirs & COOP_ESCAPE_HEARD) && !(theirs & out);
}

/* Aboard and waiting, the partner fails: so do we, as the game fails an escape. */
static void FailAboard(void) {
    if ((gCoopState.partnerEscape & COOP_ESCAPE_FAILED) && !gCoopState.escapeFailed) {
        gCoopState.escapeFailed = TRUE;
        gPreventMovementTimer = SAMUS_ITEM_PMT;
        StartEffectForCutscene(EFFECT_CUTSCENE_ESCAPE_FAILED);
    }
}

/* Before a ship's AI: hold its count while the partner is still out there. */
void CoopShipAI(u32 primary) {
    struct CoopState* st = &gCoopState;

    if (primary == PSPRITE_GUNSHIP && gCurrentSprite.pose == GUNSHIP_POSE_START_ESCAPING && Waiting(COOP_ESCAPE_OUT_OF_ZEBES)) {
        gCurrentSprite.work0 = CONVERT_SECONDS(2.f); /* as it starts: the doors just closed */
        st->shipWaits++;
        FailAboard();
    } else if (primary == PSPRITE_ESCAPE_SHIP && gCurrentSprite.pose == ESCAPE_SHIP_POSE_CLOSED &&
               gCurrentSprite.work0 != 0 && Waiting(COOP_ESCAPE_OUT_OF_CHOZODIA)) {
        gCurrentSprite.work0 = ESCAPE_SHIP_CLOSED_WAIT;
        st->shipWaits++;
        FailAboard();
    }
}

/* COOP_SELF_ABOARD while Samus is inside the gunship with its hatch shut, from its doors
 * closing to the flight off: the game hides her behind the ship then. The two ships close
 * and lift off a little apart, so the partner's game hides her too, rather than drawing
 * her where her own ship is (partner.c, #55). */
u32 CoopAboardFlag(void) {
    const struct SpriteData* s;
    u32 i;

    if (gSamusData.pose != SPOSE_SAVING_LOADING_GAME) {
        return 0;
    }
    for (i = 0; i < COOP_SPRITES; i++) {
        s = &gSpriteData[i];
        if ((s->status & SPRITE_STATUS_EXISTS) && !(s->properties & SP_SECONDARY_SPRITE) && s->spriteId == PSPRITE_GUNSHIP &&
            s->pose >= GUNSHIP_POSE_START_ESCAPING && s->pose <= GUNSHIP_POSE_DO_NOTHING_ESCAPE) {
            return COOP_SELF_ABOARD;
        }
    }
    return 0;
}
