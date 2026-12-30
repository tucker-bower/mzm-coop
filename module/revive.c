/* Death with a partner (D38, as sotn-coop's D24): get up beside them, except in a boss fight.
 *
 * Samus dies the game's own way: her last hit, the death animation, the screen fading. At
 * its end, where the game would go to the Game Over, the host decides (web/src/link/
 * revive.ts) by CoopLink.deathHold:
 *   - COOP_DEATH_GAME_OVER: the game's own Game Over (alone, both down, or no revives).
 *   - COOP_DEATH_HOLD: stay down. The game stays at the end of the death, so the partner
 *     fights on (a boss fight: they have to clutch it).
 *   - COOP_DEATH_REVIVE: get up beside the partner with full energy. The partner's room
 *     loads by a door, and Samus is put where the partner is before the screen fades in.
 *
 * Boss kills are shared too (the union of D26): each presence carries the bosses its file
 * has killed, and a partner's kill is set in this file. So a boss your partner finished
 * while you were down stays dead when you get up in its room.
 */
#include "module.h"
#include "ext.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "constants/event.h"
#include "constants/game_state.h"
#include "constants/samus.h"
#include "structs/audio.h"
#include "structs/bg_clip.h"
#include "structs/color_effects.h"
#include "structs/cutscene.h"
#include "structs/connection.h"
#include "structs/game_state.h"
#include "structs/room.h"
#include "structs/samus.h"
#include "structs/scroll.h"
#include "structs/visual_effects.h"
#include "color_fading.h"
#include "constants/color_fading.h"
#include "event.h"
#include "music_wrappers.h"
#include "room.h"
#include "samus.h"
#include "scroll.h"

/* SamusDying goes to the Game Over when its timer reaches this. */
#define DEATH_END 120
/* Fallen and held this long, the Game Over screen shows (D63): a revive comes sooner. */
#define HOLD_TO_GAME_OVER 60
/* A gSubGameMode1 that GameOverHandler's switch has no case for: it does nothing. */
#define GAME_OVER_IDLE 10
/* Frames of invincibility on getting up (a hit right away would be unfair). */
#define REVIVE_INVINCIBLE 120

/* The bosses whose kills both files share (bit n: sBossEvents[n]). Not Deorem's "encountered
 * or killed" pair: they say where it is, and are cleared as it moves (shared_world.c, D43). */
static const u8 sBossEvents[] = {
    EVENT_DEOREM_KILLED_AT_SECOND_LOCATION, EVENT_ACID_WORM_KILLED, EVENT_KRAID_KILLED,
    EVENT_IMAGO_COCOON_KILLED, EVENT_IMAGO_KILLED, EVENT_RIDLEY_KILLED, EVENT_MOTHER_BRAIN_KILLED,
    EVENT_ZEBETITE_ONE_DESTROYED, EVENT_ZEBETITE_TWO_DESTROYED, EVENT_ZEBETITE_THREE_DESTROYED,
    EVENT_ZEBETITE_FOUR_DESTROYED, EVENT_MECHA_RIDLEY_KILLED,
};

u32 CoopBossEvents(void) {
    u32 i, mask = 0;
    for (i = 0; i < ARRAY_SIZE(sBossEvents); i++) {
        if (CHECK_EVENT(sBossEvents[i])) {
            mask |= 1 << i;
        }
    }
    return mask;
}

/* The partner's kills, set in this file. Not while a boss is alive in the room we play in:
 * there, its own death sets its event (enemies.c DieHere). */
static void ShareBossEvents(u32 theirs) {
    u32 i, mine;

    if (!gCoopLink.partner.valid && !(gCoopLink.partner.flags & COOP_SELF_DYING)) {
        return; /* no presence, or one from a partner out of play: their file may not be loaded */
    }
    CoopFreeBegin();
    mine = CoopBossEvents();
    CoopFreeEnd();
    theirs &= ~mine & ((1 << ARRAY_SIZE(sBossEvents)) - 1);
    if (theirs == 0 || (gSubGameMode1 == SUB_GAME_MODE_PLAYING && CoopBossHere())) {
        return;
    }
    for (i = 0; i < ARRAY_SIZE(sBossEvents); i++) {
        if (theirs & (1 << i)) {
            SET_EVENT(sBossEvents[i]);
        }
    }
}

static boolu32 Dying(void) {
    return gSubGameMode1 == SUB_GAME_MODE_DYING && gSamusData.pose == SPOSE_DYING;
}

/* Her death has played out: the game is at the Game Over, held. */
static boolu32 Fallen(void) {
    return Dying() && gSamusData.timer >= DEATH_END - 1;
}

u32 CoopDeathFlags(void) {
    if (gCoopState.downScreen) {
        return COOP_SELF_DYING | COOP_SELF_FALLEN; /* at the Game Over screen, held */
    }
    if (!Dying()) {
        return 0;
    }
    return COOP_SELF_DYING | (Fallen() ? COOP_SELF_FALLEN : 0);
}

/* Up beside the partner: their room loads by one of its doors (CoopGoTo); the death's fade
 * is cancelled, as a file's load does. FALSE: no way in. */
static boolu32 Revive(const struct CoopSamus* p) {
    if (CoopRoomDoor(p->area, p->room) == UCHAR_MAX) {
        return FALSE;
    }
    SamusSetPose(SPOSE_STANDING);
    gSamusData.xVelocity = 0;
    gSamusData.yVelocity = 0;
    gSamusData.timer = 0;
    gSamusData.lastWallTouchedMidAir = 0;
    gSamusData.walljumpTimer = 0;
    gSamusData.invincibilityTimer = REVIVE_INVINCIBLE;
    gSamusData.direction = p->data.direction;
    gEquipment.currentEnergy = gEquipment.maxEnergy;
    gMonochromeBgFading = MONOCHROME_FADING_NONE;
    ColorFadingStart(COLOR_FADING_CANCEL); /* the death's fade to white never ends */
    gDisableScrolling = FALSE;
    if (!CoopGoTo(p)) {
        return FALSE;
    }
    gCoopState.revives++;
    return TRUE;
}

/* Once the room has loaded, while the screen is still dark: from its door to the partner's
 * place, with the camera and backgrounds there, as RoomLoad puts them for a door. (Going to
 * the partner from the map lands the same way: world.c.) */
static void Place(void) {
    gCoopState.place = FALSE;
    gSamusData.xPosition = gCoopState.placeX;
    gSamusData.yPosition = gCoopState.placeY;
    gPreviousXPosition = gSamusData.xPosition;
    gPreviousYPosition = gSamusData.yPosition;
    ScrollProcessGeneral();
    gBg1YPosition = gCamera.yPosition;
    gBg1XPosition = gCamera.xPosition;
    ScrollBg3Related();
    ScrollProcessGeneral();
    RoomUpdateBackgroundsPosition();
    RoomSetInitialTilemap(0);
    RoomSetInitialTilemap(1);
    RoomSetInitialTilemap(2);
}

/* Each frame, before the game's. TRUE: revived, and the room is loading. */
boolu32 CoopReviveFrame(void) {
    struct CoopLink* l = &gCoopLink;
    struct CoopState* st = &gCoopState;
    const struct CoopSamus* p = &l->partner;

    ShareBossEvents(p->bossEvents);
    CoopTrackPartner();
    if (st->place && gSubGameMode1 == SUB_GAME_MODE_DOOR_TRANSITION) {
        Place();
    }
    if (st->restartMusic && gSubGameMode1 == SUB_GAME_MODE_PLAYING) {
        if (gMusicInfo.musicTrack != gCurrentRoomEntry.musicTrack) { /* (the death changed it) */
            PlayMusic(gCurrentRoomEntry.musicTrack, 0);
        }
        st->restartMusic = 0;
    }
    if (st->reviveAfterLoad && gSubGameMode1 == SUB_GAME_MODE_PLAYING) {
        /* Back from the Game Over screen, in the room we fell in: now beside the partner. */
        st->reviveAfterLoad = FALSE;
        if (p->valid && (l->options & COOP_OPT_LINKED) && Revive(p)) {
            return TRUE;
        }
    }
    if (!Dying() || l->deathHold == COOP_DEATH_GAME_OVER) {
        st->heldFrames = 0;
        return FALSE;
    }
    if (l->deathHold == COOP_DEATH_REVIVE && Fallen() && p->valid && Revive(p)) {
        st->heldFrames = 0;
        return TRUE;
    }
    /* Down, held: the death stays at its end (SamusDying's timer never reaches it), and after
     * a second, the game's Game Over screen shows while the partner fights on (D63). */
    if (Fallen() && st->heldFrames < HOLD_TO_GAME_OVER) {
        st->heldFrames++;
    }
    if (gSamusData.timer >= DEATH_END) {
        if (st->heldFrames >= HOLD_TO_GAME_OVER) {
            st->downScreen = TRUE; /* the game goes to its Game Over this frame */
            st->downScreens++;
            st->heldFrames = 0;
        } else {
            gSamusData.timer = DEATH_END - 1;
        }
    }
    return FALSE;
}

/* The Game Over screen, each frame before the game's (agbmain's GM_GAMEOVER case). While our
 * death is held, the screen shows but takes no choice (Continue would load the last save).
 * When the host says to get up (the partner won), the game goes back to its in-game loop,
 * from the start, with everything in memory as it was: the room we fell in loads, and then
 * we go to the partner. If the partner falls too, the screen is the game's own again. */
void CoopGameOverFrame(void) {
    struct CoopLink* l = &gCoopLink;
    struct CoopState* st = &gCoopState;

    if (!st->downScreen || st->leaveDownScreen) {
        return;
    }
    if (l->deathHold == COOP_DEATH_REVIVE && l->partner.valid) {
        gMainGameMode = GM_INGAME;
        gSubGameMode1 = GAME_OVER_IDLE; /* the Game Over's own code does nothing this frame */
        st->leaveDownScreen = TRUE;
        return;
    }
    if (l->deathHold == COOP_DEATH_HOLD) {
        gChangedInput = 0;
        gButtonInput = 0;
    }
}

/* The in-game loop's first frame after the Game Over screen (CoopFrame): start it over, as
 * the game does on a load, and get up with full energy. TRUE: this frame is that. */
boolu32 CoopLeaveDownScreen(void) {
    struct CoopState* st = &gCoopState;

    if (st->downScreen && !st->leaveDownScreen && gMainGameMode == GM_INGAME) {
        st->downScreen = FALSE; /* the player chose Continue (both down): the game's own load */
    }
    if (!st->leaveDownScreen) {
        return FALSE;
    }
    st->leaveDownScreen = FALSE;
    st->downScreen = FALSE;
    gSubGameMode1 = 0; /* InGameHandler's start: everything loads, as for a file... */
    gSubGameMode3 = 0;
    gIsLoadingFile = TRUE; /* ...but from memory: a load keeps Samus's equipment and place (SamusInit, RoomLoad) */
    gColorFading.type = COLOR_FADING_CANCEL;
    gCurrentCutscene = 0;
    SamusSetPose(SPOSE_STANDING);
    gSamusData.timer = 0;
    gSamusData.invincibilityTimer = REVIVE_INVINCIBLE;
    gEquipment.currentEnergy = gEquipment.maxEnergy;
    gMonochromeBgFading = MONOCHROME_FADING_NONE;
    st->reviveAfterLoad = TRUE;
    st->restartMusic = TRUE;
    return TRUE;
}
