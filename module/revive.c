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
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "constants/event.h"
#include "constants/game_state.h"
#include "constants/samus.h"
#include "structs/audio.h"
#include "structs/bg_clip.h"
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
/* Frames of invincibility on getting up (a hit right away would be unfair). */
#define REVIVE_INVINCIBLE 120

/* The bosses whose kills both files share (bit n: sBossEvents[n]). */
static const u8 sBossEvents[] = {
    EVENT_DEOREM_ENCOUNTERED_AT_FIRST_LOCATION_OR_KILLED, EVENT_DEOREM_ENCOUNTERED_AT_SECOND_LOCATION_OR_KILLED,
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
    mine = CoopBossEvents();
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
    if (!Dying()) {
        return 0;
    }
    return COOP_SELF_DYING | (Fallen() ? COOP_SELF_FALLEN : 0);
}

/* Up beside the partner: their room loads by one of its doors, as a warp does; the
 * death's fade is cancelled, as a file's load does. */
static void Revive(const struct CoopSamus* p) {
    u32 door = CoopRoomDoor(p->area, p->room);

    if (door == UCHAR_MAX) {
        return;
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
    gCurrentArea = p->area;
    gCurrentRoom = p->room;
    gLastDoorUsed = door;
    gSubGameMode1 = 0;
    gCoopState.placeX = p->data.xPosition;
    gCoopState.placeY = p->data.yPosition;
    gCoopState.place = TRUE;
    gCoopState.revives++;
    gCoopState.reviveMusic = TRUE;
}

/* Once the room has loaded, while the screen is still dark: from its door to the partner's
 * place, with the camera and backgrounds there, as RoomLoad puts them for a door. */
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
    const struct CoopSamus* p = &l->partner;

    ShareBossEvents(p->bossEvents);
    if (gCoopState.place && gSubGameMode1 == SUB_GAME_MODE_DOOR_TRANSITION) {
        Place();
    }
    if (gCoopState.reviveMusic && gSubGameMode1 == SUB_GAME_MODE_PLAYING) {
        gCoopState.reviveMusic = FALSE;
        PlayMusic(gCurrentRoomEntry.musicTrack, 0);
    }
    if (!Dying() || l->deathHold == COOP_DEATH_GAME_OVER) {
        return FALSE;
    }
    if (l->deathHold == COOP_DEATH_REVIVE && Fallen() && p->valid) {
        Revive(p);
        return TRUE;
    }
    /* Down, held: the death stays at its end (SamusDying's timer never reaches it). */
    if (gSamusData.timer >= DEATH_END) {
        gSamusData.timer = DEATH_END - 1;
    }
    return FALSE;
}
