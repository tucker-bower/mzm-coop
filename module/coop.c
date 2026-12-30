/* The co-op module: runs inside each game (docs/TECHNICAL_SUMMARY.md).
 *
 * Hooks, each a size-neutral pointer swap (tools/make_patch.ts lists them):
 * - CoopFrame runs at the start of every in-game frame, in the main loop: a safe point,
 *   between the game's frames. It runs the host's commands, reports events, and writes
 *   this player's presence.
 * - CoopVBlank wraps the game's in-game vblank handler: suit colours and the partner.
 *
 * This file is the dispatcher; each feature has its own file (partner.c, progress.c,
 * enemies.c, world.c).
 */
#include "module.h"
#include "ext.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "constants/connection.h"
#include "constants/game_state.h"
#include "structs/game_state.h"
#include "structs/samus.h"
#include "structs/bg_clip.h"

/* Chain slots in hooks.s, filled by the patcher with what each hook replaced. */
extern void (*const gCoopVBlankOriginal)(void);
extern void (*const gCoopVBlankLoadOriginal)(void);

#define OFF(m) ((u16) __builtin_offsetof(struct CoopLink, m))
#define SOFF(m) ((u16) __builtin_offsetof(struct CoopSamus, m))

__attribute__((section(".coop_header"), used))
const struct CoopHeader gCoopHeader = {
    .magic = COOP_MAGIC,
    .version = COOP_VERSION,
    .linkSize = sizeof(struct CoopLink),
    .mailbox = COOP_MAILBOX,
    .offSelf = OFF(self),
    .offPartner = OFF(partner),
    .samusSize = sizeof(struct CoopSamus),
    .offValid = SOFF(valid),
    .offArea = SOFF(area),
    .offRoom = SOFF(room),
    .offPalette = SOFF(palette),
    .offData = SOFF(data),
    .offPhysics = SOFF(physics),
    .offOptions = OFF(options),
    .offFrame = OFF(frame),
    .offPartnerOamCount = OFF(partnerOamCount),
    .offDataX = SOFF(data) + __builtin_offsetof(struct SamusData, xPosition),
    .offDataY = SOFF(data) + __builtin_offsetof(struct SamusData, yPosition),
    .offCamX = SOFF(camX),
    .offCamY = SOFF(camY),
    .offSuitSelf = OFF(suitSelf),
    .offToGame = OFF(toGame),
    .offToHost = OFF(toHost),
    .ringSize = COOP_RING_SIZE,
    .offRole = OFF(role),
    .offEnemyHealth = OFF(enemyHealth),
    .offSnapshot = OFF(snapshot),
    .spriteSize = sizeof(struct SpriteData),
    .offSharedMask = OFF(sharedMask),
    .offPartnerShotOam = OFF(partnerShotOam),
    .offShotCount = SOFF(shotCount),
    .offSelfFlags = SOFF(flags),
    .offBossEvents = SOFF(bossEvents),
    .offDamageTaken = OFF(damageTaken),
    .offAggro = OFF(aggro),
    .offBossHere = OFF(bossHere),
    .offDeathHold = OFF(deathHold),
    .offSaveBg = OFF(saveBg),
    .offPartnerDraw = OFF(partnerDrawX),
    .offButtons = SOFF(buttons),
    .offPartnerInput = OFF(partnerInput),
    .offSnapBoss = OFF(snapshot) + __builtin_offsetof(struct CoopSnapshot, boss),
    .bossSize = sizeof(struct CoopBossState),
};

_Static_assert(sizeof(struct CoopLink) <= COOP_MAILBOX_MAX, "the mailbox must leave room for the module's own RAM");
_Static_assert(sizeof(struct CoopMsg) == 8, "a ring message is 8 bytes");
/* The host finds each pair by its first field (mailbox.ts): the second follows it. */
_Static_assert(__builtin_offsetof(struct CoopLink, suitPartner) == __builtin_offsetof(struct CoopLink, suitSelf) + 1, "suitPartner follows suitSelf");
_Static_assert(__builtin_offsetof(struct CoopLink, partnerDrawY) == __builtin_offsetof(struct CoopLink, partnerDrawX) + 2 &&
               __builtin_offsetof(struct CoopLink, partnerDrawValid) == __builtin_offsetof(struct CoopLink, partnerDrawX) + 4 &&
               __builtin_offsetof(struct CoopLink, enemyLead) == __builtin_offsetof(struct CoopLink, partnerDrawX) + 5,
               "mailbox.ts writes partnerDraw as u16 x, u16 y, u8 valid, u8 enemyLead");
_Static_assert(__builtin_offsetof(struct CoopRing, head) == 0 && __builtin_offsetof(struct CoopRing, tail) == 1 &&
               __builtin_offsetof(struct CoopRing, msg) == 4, "mailbox.ts reads a ring as head, tail, then messages at 4");

_Static_assert(__builtin_offsetof(struct CoopBossState, work) == 8 &&
               __builtin_offsetof(struct CoopBossState, sub1) == 8 + sizeof(struct BossWork) &&
               __builtin_offsetof(struct CoopBossState, sub2) == 8 + sizeof(struct BossWork) + sizeof(struct SubSpriteData) &&
               sizeof(struct CoopBossState) == 8 + sizeof(struct BossWork) + 2 * sizeof(struct SubSpriteData),
               "enemies.ts sends a boss fight as 8 bytes of head, gBossWork, gSubSpriteData1 and 2");
_Static_assert(__builtin_offsetof(struct CoopBossState, frame16) == 4 && __builtin_offsetof(struct CoopBossState, effectYOffset) == 6,
               "enemies.ts: present, target, frame8, pad, frame16, effectYOffset");
_Static_assert(__builtin_offsetof(struct CoopSnapshot, mask) == 8 && __builtin_offsetof(struct CoopSnapshot, sprite) == 12,
               "mailbox.ts and enemies.ts write a snapshot as seq, area, room, spriteset, pad, mask, sprites");

struct CoopState gCoopState;

static void CopyHalves(void* dst, const void* src, u32 bytes) {
    u16* d = dst;
    const u16* s = src;
    for (bytes /= 2; bytes != 0; bytes--) {
        *d++ = *s++;
    }
}

static void Clear(void* p, u32 bytes) {
    vu32* w = p;
    for (bytes /= 4; bytes != 0; bytes--) {
        *w++ = 0;
    }
}

static void InitLink(void) {
    struct CoopLink* l = &gCoopLink;
    if (l->magic == COOP_MAGIC && l->version == COOP_VERSION && gCoopState.magic == COOP_MAGIC) {
        return;
    }
    /* EWRAM was cleared at boot; a stale or foreign mailbox is reset here. */
    Clear(l, sizeof(*l));
    Clear(&gCoopState, sizeof(gCoopState));
    l->magic = COOP_MAGIC;
    l->version = COOP_VERSION;
    l->size = sizeof(*l);
    l->options = COOP_OPT_SHOW_PARTNER;
    l->enemyHealth = 100;
    l->damageTaken = 100;
    l->aggro = 50;
    gCoopState.magic = COOP_MAGIC;
    CoopEnemiesReset();
    CoopBossesReset();
    CoopPartnerBodyReset();
}

/* Queues an event for the host. FALSE if the ring is full: try again next frame. */
boolu32 CoopEmit(u32 type, u32 a0, u32 a1, u32 a2, u32 a3, u32 a4, u32 a5, u32 a6) {
    struct CoopRing* r = &gCoopLink.toHost;
    struct CoopMsg* m;

    if ((u8) (r->head - r->tail) >= COOP_RING_SIZE) {
        return FALSE;
    }
    m = &r->msg[r->head % COOP_RING_SIZE];
    m->type = type;
    m->arg[0] = a0;
    m->arg[1] = a1;
    m->arg[2] = a2;
    m->arg[3] = a3;
    m->arg[4] = a4;
    m->arg[5] = a5;
    m->arg[6] = a6;
    r->head++;
    return TRUE;
}

/* Runs the host's commands. Only in play: not while loading a room, a tank's fanfare or a
 * cutscene, so each runs where the game's own code would. */
static void RunCommands(void) {
    struct CoopRing* r = &gCoopLink.toGame;
    struct CoopMsg* m;

    while (r->tail != r->head) {
        m = &r->msg[r->tail % COOP_RING_SIZE];
        if (m->type != COOP_CMD_SESSION && (gSubGameMode1 != SUB_GAME_MODE_PLAYING || gCollectingTank)) {
            return; /* keep it for a safer frame */
        }
        switch (m->type) {
            case COOP_CMD_SESSION:
                CoopProgressReset();
                break;
            case COOP_CMD_ABILITIES:
                CoopGrantAbilities(m->arg);
                break;
            case COOP_CMD_ITEM:
                CoopAddItem(m->arg);
                break;
            case COOP_CMD_HIT:
                CoopApplyHit(m->arg);
                break;
            case COOP_CMD_BLOCK:
                CoopSetBlock(m->arg);
                break;
            case COOP_CMD_WORLD:
                CoopWorldBits(m->arg);
                break;
            case COOP_CMD_BROKEN:
                CoopNeverReform(m->arg);
                break;
            case COOP_CMD_ESCAPE:
                CoopEscapeCommand(m->arg);
                break;
            case COOP_CMD_SAVE:
                if (!CoopJointSave(m->arg)) {
                    return; /* our own save is under way: next frame */
                }
                break;
            case COOP_CMD_WARP:
                CoopWarp(m->arg);
                r->tail++;
                return; /* the room is reloading: the rest wait for play */
        }
        r->tail++;
    }
}

static void WritePresence(struct CoopLink* l) {
    struct CoopSamus* s = &l->self;
    u16 size;

    CoopFreeBegin();
    s->valid = gMainGameMode == GM_INGAME && gSubGameMode1 == SUB_GAME_MODE_PLAYING; /* (not a Game Over's stage) */
    s->area = gCurrentArea;
    s->room = gCurrentRoom;
    s->onTop = gSamusOnTopOfBackgrounds;
    s->frame = (u16) l->frame;
    s->camX = gBg1XPosition;
    s->camY = gBg1YPosition;
    CopyHalves(&s->data, &gSamusData, sizeof(gSamusData));
    CopyHalves(&s->physics, &gSamusPhysics, sizeof(gSamusPhysics));
    size = gSamusPaletteSize;
    if (size > sizeof(s->palette)) {
        size = sizeof(s->palette);
    }
    s->paletteSize = size;
    CopyHalves(s->palette, gSamusPalette, size);
    CoopWriteShots(s);
    s->flags = (CoopBossHere() ? COOP_SELF_BOSS : 0) | CoopDeathFlags() | CoopAboardFlag();
    s->bossEvents = CoopBossEvents();
    s->beamLook = CoopBeamLook();
    CoopPowerBombWrite(s);
    s->alarmHalf = gAlarmTimer ? (u8) (((gAlarmTimer + 1) >> 1) > 255 ? 255 : ((gAlarmTimer + 1) >> 1)) : 0;
    s->buttons = gButtonInput;
    s->preventMovement = gPreventMovementTimer;
    s->frame8 = gFrameCounter8Bit;
    s->suitType = gEquipment.suitType;
    s->beamBombsAct = gEquipment.beamBombsActivation;
    s->suitMiscAct = gEquipment.suitMiscActivation;
    s->weapon = gSamusWeaponInfo;
    CoopCopy32(&s->screwSpeed, &gScrewSpeedAnimation, sizeof(s->screwSpeed));
    CoopFreeEnd();
}

/* Chozodia stealth alarm (D69, #16): shared ship-wide while both players are in Chozodia.
 * Hysteresis (30-frame start floor, 60-frame refresh margin) prevents latency ping-pong loops. */
static void SyncChozodiaAlarm(const struct CoopLink* l) {
    const struct CoopSamus* p = &l->partner;
    u32 theirs;

    if (gCurrentArea != AREA_CHOZODIA || !(l->options & COOP_OPT_LINKED) || !p->valid || p->area != AREA_CHOZODIA) {
        return;
    }
    theirs = (u32) p->alarmHalf << 1;
    if ((gAlarmTimer == 0 && theirs > 30) || (gAlarmTimer != 0 && theirs > (u32) gAlarmTimer + 60)) {
        gAlarmTimer = (u16) (theirs > ALARM_TIMER_ACTIVE_TIMER ? ALARM_TIMER_ACTIVE_TIMER : theirs);
        gCoopState.alarmSyncs++;
    }
}

/* Main loop, before InGameMainLoop. */
void CoopFrame(void) {
    struct CoopLink* l = &gCoopLink;

    InitLink();
    CoopExtFastCode();
    l->frame++;
    if (CoopLeaveDownScreen()) {
        return; /* back from the Game Over screen: the in-game loop starts over */
    }
    if (CoopGoFrame()) {
        WritePresence(l);
        return; /* going to the partner: their room is loading */
    }
    RunCommands();
    if (gSubGameMode1 == SUB_GAME_MODE_PLAYING) {
        CoopWorldFrame();
        CoopLockedRoomFrame();
        SyncChozodiaAlarm(l);
        CoopSoundsFrame();
    }
    CoopPowerBombFrame();
    if (CoopReviveFrame()) {
        WritePresence(l);
        return; /* revived: the room is loading */
    }
    CoopDamageFrame();
    CoopRandoFrame();
    CoopEnemiesFrame();
    CoopBossesFrame();
    CoopSaveFrame();
    CoopTrackPartnerMap();
    CoopProgressReport();
    CoopPartnerBodyFrame();
    WritePresence(l);
}

/* The Game Over screen (revive.c): while down and held, presence still says so. */
void CoopGameOverScreenFrame(void) {
    struct CoopLink* l = &gCoopLink;

    InitLink();
    if (l->magic != COOP_MAGIC || !gCoopState.downScreen) {
        return;
    }
    l->frame++;
    CoopGameOverFrame();
    WritePresence(l);
}

/* The map screen (a pause): L there goes to the partner (world.c). */
void CoopMapScreenFrame(void) {
    InitLink();
    CoopMapFrame();
    CoopMapPartnerDraw();
}

/* The title's demos run the game's own frames too, bosses included: their stats rows
 * need the game's health. */
void CoopDemoFrame(void) {
    InitLink();
    CoopBossHealth(100);
}

/* Replaces VBlankCodeInGame as the in-game vblank callback. */
void CoopVBlank(void) {
    gCoopVBlankOriginal();
    if (gCoopLink.magic != COOP_MAGIC) {
        return;
    }
    CoopFreeBegin();
    CoopSoundsCapture();
    CoopFreeEnd();
    CoopSoundsPlay();
    CoopFreeBegin();
    CoopRecolorSelf();
    CoopExtBegin();
    EXT16(COOP_EXT_HEADER + COOP_EXT_H_FADE) = 0; /* playing: the game's palettes as they are */
    CoopDrawPartner();
    CoopDrawPartnerShots();
    CoopExtEnd();
    CoopFreeEnd();
}

/* Replaces VBlankCodeInGameLoad, the vblank callback through a door's fades: the partner is
 * drawn on as the room fades out and in, faded with it (partner.c CoopDoorFade). */
void CoopVBlankLoad(void) {
    gCoopVBlankLoadOriginal();
    if (gCoopLink.magic != COOP_MAGIC) {
        return;
    }
    CoopExtBegin();
    if (CoopDoorFade()) {
        CoopDrawPartner();
        CoopDrawPartnerShots();
    } else {
        gCoopLink.partnerOamCount = 0;
        gCoopLink.partnerShotOam = 0;
    }
    CoopExtEnd();
}
