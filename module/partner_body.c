/* The partner as a real second Samus (M5, #10 & #11, docs/design/partner-body.md).
 *
 * Each frame in play, swaps a second copy of Samus's IWRAM state in from COOP_EXT_RAM,
 * runs MZM's own SamusUpdate + side-effect-free collision + OAM/palette update with the
 * partner's GBA button stream, and restores local Samus, audio, and scratch globals.
 * Keeps a 32-frame snapshot ring in COOP_EXT_RAM so rollback (#11) can rewind and re-run
 * whenever newly arrived buttons differ from predicted ones.
 */
#include "module.h"
#include "ext.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "samus.h"
#include "clipdata.h"
#include "constants/game_state.h"
#include "constants/samus.h"
#include "constants/clipdata.h"
#include "structs/game_state.h"
#include "structs/samus.h"
#include "structs/audio.h"
#include "structs/clipdata.h"
#include "structs/connection.h"
#include "structs/screen_shake.h"
#include "structs/color_effects.h"
#include "structs/visual_effects.h"
#include "data/audio.h"
#include "data/samus/samus_animation_pointers.h"
#include "temp_globals.h"

#define COOP_BODY_RING 32       /* power of two: 32-frame rollback snapshot ring */
#define COOP_BODY_MAX_STEPS 24  /* cap simulation steps per frame */
#define COOP_BODY_EASE_SNAP 256 /* sub-pixels (4 blocks): snap visual ease above this (doors/warps) */
#define COOP_BODY_IDLE_DRIFT 8  /* sub-pixels (2 px): gently reseed if idle & off by >= 2 px */

struct CoopSamusSnap {
    struct SamusData data;
    struct SamusData dataCopy;
    struct WeaponInfo weapon;
    struct SamusEcho echo;
    struct ScrewSpeedAnimation screwSpeed;
    struct EnvironmentalEffect envEffects[5];
    struct SamusPhysics physics;
    struct HazardDamage hazard;
    u16 padAlign;
    u16 palette[48];
    u16 paletteSize;
    u16 prevX;
    u16 prevY;
    u16 preventMovement;
    u16 prevButtons;
    u8 onTop;
    u8 unk4fc9;
    u8 frame8;
    u8 pad;
};

struct CoopBodyHist {
    u32 seq;
    u16 usedButtons;
    u16 valid;
    struct CoopSamusSnap snap;
};

struct CoopPartnerBodyState {
    u8 active;
    u8 area;
    u8 room;
    u8 idleFrames;
    u32 seq;
    u32 lastAuthSeq;
    s16 easeX;
    s16 easeY;
    struct CoopSamusSnap cur;
    struct CoopBodyHist hist[COOP_BODY_RING];
};

/* All large structs live in .bss (COOP_EXT_RAM, 0 wait states), never on the GBA stack. */
struct CoopPartnerBodyState gCoopPartnerBody;
#define sBody gCoopPartnerBody
static struct CoopSamusSnap sLocalSnap;
static struct Equipment sLocalEquip;
static struct SoundQueue sSavedSoundQueue[9];
static const u8* sSavedTrackHeaders[9];

_Static_assert((sizeof(struct SamusData) & 1) == 0, "SamusData halfword-aligned");
_Static_assert((sizeof(struct SamusEcho) & 3) == 0, "SamusEcho word-aligned");
_Static_assert((sizeof(struct ScrewSpeedAnimation) & 3) == 0, "ScrewSpeedAnimation word-aligned");
_Static_assert((sizeof(struct EnvironmentalEffect) * 5 & 3) == 0, "envEffects word-aligned");
_Static_assert((sizeof(struct SamusPhysics) & 3) == 0, "SamusPhysics word-aligned");
_Static_assert((sizeof(struct Equipment) & 3) == 0, "Equipment word-aligned");
_Static_assert((sizeof(sSavedSoundQueue) & 3) == 0, "gSoundQueue word-aligned");
_Static_assert((sizeof(struct CoopSamusSnap) & 3) == 0, "CoopSamusSnap word-aligned");
_Static_assert((__builtin_offsetof(struct CoopSamusSnap, echo) & 3) == 0, "echo 4-byte aligned");
_Static_assert((__builtin_offsetof(struct CoopSamusSnap, screwSpeed) & 3) == 0, "screwSpeed 4-byte aligned");
_Static_assert((__builtin_offsetof(struct CoopSamusSnap, envEffects) & 3) == 0, "envEffects 4-byte aligned");
_Static_assert((__builtin_offsetof(struct CoopSamusSnap, physics) & 3) == 0, "physics 4-byte aligned");
_Static_assert((__builtin_offsetof(struct CoopSamusSnap, palette) & 3) == 0, "palette 4-byte aligned");

static void CopyHalves(void* dst, const void* src, u32 bytes) {
    u16* d = (u16*) dst;
    const u16* s = (const u16*) src;
    for (bytes >>= 1; bytes != 0; bytes--) {
        *d++ = *s++;
    }
}

static void ZeroWords(void* dst, u32 bytes) {
    u32* d = (u32*) dst;
    u32 n = bytes >> 2;
    while (n--) {
        *d++ = 0;
    }
}

static void SaveSnapFromGame(struct CoopSamusSnap* s) {
    CopyHalves(&s->data, &gSamusData, sizeof(gSamusData));
    CopyHalves(&s->dataCopy, &gSamusDataCopy, sizeof(gSamusDataCopy));
    s->weapon = gSamusWeaponInfo;
    CoopCopy32(&s->echo, &gSamusEcho, sizeof(gSamusEcho));
    CoopCopy32(&s->screwSpeed, &gScrewSpeedAnimation, sizeof(gScrewSpeedAnimation));
    CoopCopy32(s->envEffects, gSamusEnvironmentalEffects, sizeof(gSamusEnvironmentalEffects));
    CoopCopy32(&s->physics, &gSamusPhysics, sizeof(gSamusPhysics));
    s->hazard = gSamusHazardDamage;
    CopyHalves(s->palette, gSamusPalette, sizeof(s->palette));
    s->paletteSize = gSamusPaletteSize;
    s->prevX = gPreviousXPosition;
    s->prevY = gPreviousYPosition;
    s->preventMovement = gPreventMovementTimer;
    s->onTop = gSamusOnTopOfBackgrounds;
    s->unk4fc9 = gUnk_03004FC9;
    s->frame8 = gFrameCounter8Bit;
}

static void LoadSnapToGame(const struct CoopSamusSnap* s) {
    CopyHalves(&gSamusData, &s->data, sizeof(gSamusData));
    CopyHalves(&gSamusDataCopy, &s->dataCopy, sizeof(gSamusDataCopy));
    gSamusWeaponInfo = s->weapon;
    CoopCopy32(&gSamusEcho, &s->echo, sizeof(gSamusEcho));
    CoopCopy32(&gScrewSpeedAnimation, &s->screwSpeed, sizeof(gScrewSpeedAnimation));
    CoopCopy32(gSamusEnvironmentalEffects, s->envEffects, sizeof(gSamusEnvironmentalEffects));
    CoopCopy32(&gSamusPhysics, &s->physics, sizeof(gSamusPhysics));
    gSamusHazardDamage = s->hazard;
    CopyHalves(gSamusPalette, s->palette, sizeof(s->palette));
    gSamusPaletteSize = s->paletteSize;
    gPreviousXPosition = s->prevX;
    gPreviousYPosition = s->prevY;
    gPreventMovementTimer = s->preventMovement;
    gSamusOnTopOfBackgrounds = s->onTop;
    gUnk_03004FC9 = s->unk4fc9;
    gFrameCounter8Bit = s->frame8;
}

/* Pure collision step: mirrors SamusUpdateHitboxMovingDirection + SamusCheckCollisions
 * without calling SamusCheckScrewSpeedboosterAffectingEnvironment (room_blocks.ts syncs
 * broken blocks authoritatively, and rollback re-runs must never mutate room clipdata). */
static void PartnerCollisionsReadOnly(struct SamusData* pData, struct SamusPhysics* pPhysics) {
    SamusPose newPose;
    s32 xOffset;
    u32 blockPrevent, blockGrabbing, blockAbove;
    s32 movementBlock;

    if (pPhysics->standingStatus > STANDING_NOT_IN_CONTROL) {
        return;
    }
    newPose = SPOSE_NONE;
    if (pPhysics->verticalMovingDirection == VDMOVING_UP) {
        newPose = SamusCheckTopCollision(pData, pPhysics);
    } else if (pPhysics->verticalMovingDirection == VDMOVING_DOWN) {
        newPose = SamusCheckLandingCollision(pData, pPhysics);
    } else if (pPhysics->horizontalMovingDirection != HDMOVING_NONE) {
        if (pPhysics->standingStatus == STANDING_MIDAIR) {
            newPose = SamusCheckLandingCollision(pData, pPhysics);
        } else {
            newPose = SamusCheckWalkingSidesCollision(pData, pPhysics);
            if (newPose == SPOSE_NONE) {
                newPose = unk_5AD8(pData, pPhysics);
            }
        }
    } else if (pPhysics->standingStatus == STANDING_GROUND) {
        newPose = SamusCheckStandingOnGroundCollision(pData, pPhysics);
    }

    if (newPose == SPOSE_NONE && (gEquipment.suitMiscActivation & SMF_POWER_GRIP) &&
        (gButtonInput & pData->direction) && pData->yVelocity < 1) {
        xOffset = (pData->direction & KEY_RIGHT) ? (HALF_BLOCK_SIZE - ONE_SUB_PIXEL) : -(HALF_BLOCK_SIZE - ONE_SUB_PIXEL);
        blockPrevent = ClipdataProcessForSamus(pData->yPosition + HALF_BLOCK_SIZE, pData->xPosition);
        if (blockPrevent == CLIPDATA_TYPE_AIR) {
            blockPrevent = ClipdataProcessForSamus(pData->yPosition - (BLOCK_SIZE * 2 + HALF_BLOCK_SIZE), pData->xPosition) & CLIPDATA_TYPE_SOLID_FLAG;
            blockGrabbing = ClipdataProcessForSamus(pData->yPosition - (BLOCK_SIZE + HALF_BLOCK_SIZE + EIGHTH_BLOCK_SIZE), pData->xPosition + xOffset) & CLIPDATA_TYPE_SOLID_FLAG;
            blockAbove = ClipdataProcessForSamus(pData->yPosition - BLOCK_SIZE * 2, pData->xPosition + xOffset) & CLIPDATA_TYPE_SOLID_FLAG;
            switch (pData->pose) {
                case SPOSE_MIDAIR:
                case SPOSE_STARTING_SPIN_JUMP:
                case SPOSE_SPINNING:
                case SPOSE_STARTING_WALL_JUMP:
                case SPOSE_SPACE_JUMPING:
                case SPOSE_SCREW_ATTACKING:
                    movementBlock = HIGH_SHORT(ClipdataCheckCurrentAffectingAtPosition(pData->yPosition - (BLOCK_SIZE + HALF_BLOCK_SIZE), pData->xPosition + xOffset));
                    if (!blockPrevent && blockGrabbing && movementBlock != CLIPDATA_MOVEMENT_NON_POWER_GRIP && !blockAbove) {
                        newPose = (gEquipment.suitType == SUIT_SUITLESS) ? SPOSE_GRABBING_A_LEDGE_SUITLESS : SPOSE_HANGING_ON_LEDGE;
                    }
                    break;
            }
        }
    }

    if (pPhysics->touchingSideBlock) {
        pData->xVelocity = 0;
        switch (pData->pose) {
            case SPOSE_RUNNING:
                if (gEquipment.suitType == SUIT_SUITLESS && gSamusDataCopy.timer == 1) {
                    newPose = SPOSE_CROUCHING_TO_CRAWL;
                }
                break;
            case SPOSE_SPINNING:
            case SPOSE_SCREW_ATTACKING:
                pData->walljumpTimer = 8;
                pData->lastWallTouchedMidAir = pData->direction ^ (KEY_RIGHT | KEY_LEFT);
                break;
            case SPOSE_ON_ZIPLINE:
            case SPOSE_SHOOTING_ON_ZIPLINE:
            case SPOSE_TURNING_ON_ZIPLINE:
            case SPOSE_MORPH_BALL_ON_ZIPLINE:
                newPose = SPOSE_MID_AIR_REQUEST;
                break;
        }
    }

    if (pPhysics->standingStatus != STANDING_INVALID) {
        if (newPose == SPOSE_MID_AIR_REQUEST) {
            pData->yPosition++;
        }
        if (newPose != SPOSE_NONE) {
            SamusSetPose(newPose);
        }
    }
}

static void PartnerUpdateHitboxMovingDirection(void) {
    struct SamusData* pData = &gSamusData;
    struct SamusPhysics* pPhysics = &gSamusPhysics;

    if (pData->pose != SPOSE_SCREW_ATTACKING && !pData->speedboostingShinesparking &&
        !(pData->pose == SPOSE_STARTING_SPIN_JUMP && (gEquipment.suitMiscActivation & SMF_SCREW_ATTACK))) {
        SamusUpdateHitboxMovingDirection();
        return;
    }

    pPhysics->touchingSideBlock = FALSE;
    pPhysics->touchingTopBlock = FALSE;
    pPhysics->unk_5A = 0;
    pPhysics->horizontalMovingDirection = HDMOVING_NONE;
    pPhysics->verticalMovingDirection = VDMOVING_NONE;
    if (pData->xPosition > gPreviousXPosition) {
        pPhysics->horizontalMovingDirection = HDMOVING_RIGHT;
    } else if (pData->xPosition < gPreviousXPosition) {
        pPhysics->horizontalMovingDirection = HDMOVING_LEFT;
    }
    if (gUnk_03004FC9 == 0) {
        if (pData->yPosition > gPreviousYPosition) {
            pPhysics->verticalMovingDirection = VDMOVING_DOWN;
        } else if (pData->yPosition < gPreviousYPosition) {
            pPhysics->verticalMovingDirection = VDMOVING_UP;
        }
    }
    pPhysics->standingStatus = sSamusCollisionData[pData->pose][SCDF_STANDING_STATUS];
    pPhysics->blockHitboxLeft = sSamusBlockHitboxData[pPhysics->hitboxType][SAMUS_BLOCK_HITBOX_LEFT];
    pPhysics->blockHitboxRight = sSamusBlockHitboxData[pPhysics->hitboxType][SAMUS_BLOCK_HITBOX_RIGHT];
    pPhysics->blockHitboxTop = sSamusBlockHitboxData[pPhysics->hitboxType][SAMUS_BLOCK_HITBOX_TOP];
    if (pPhysics->standingStatus == STANDING_NOT_IN_CONTROL) {
        pPhysics->verticalMovingDirection = VDMOVING_DOWN;
    }
    PartnerCollisionsReadOnly(pData, pPhysics);
    SamusUpdateDrawDistanceAndStandingStatus(pData, pPhysics);
}

/* Whether the partner's pose is normal controllable play suitable for local simulation. */
static boolu32 SimulatablePose(const struct CoopSamus* p) {
    if (!p->valid || (p->flags & (COOP_SELF_DYING | COOP_SELF_FALLEN))) {
        return FALSE;
    }
    if (p->data.standingStatus > STANDING_MIDAIR) {
        return FALSE;
    }
    switch (p->data.pose) {
        case SPOSE_USING_AN_ELEVATOR:
        case SPOSE_SAVING_LOADING_GAME:
        case SPOSE_DOWNLOADING_MAP_DATA:
        case SPOSE_TURNING_AROUND_TO_DOWNLOAD_MAP_DATA:
        case SPOSE_GRABBED_BY_CHOZO_STATUE:
        case SPOSE_FACING_THE_FOREGROUND:
        case SPOSE_FACING_THE_BACKGROUND_SUITLESS:
        case SPOSE_IN_ESCAPE_SHIP:
        case SPOSE_TURNING_TO_ENTER_ESCAPE_SHIP:
        case SPOSE_DYING:
            return FALSE;
        default:
            return TRUE;
    }
}

/* Poses triggered by external forces (enemies, bombs) that button simulation alone cannot predict. */
static boolu32 ExternalForcePose(u8 pose) {
    switch (pose) {
        case SPOSE_GETTING_HURT:
        case SPOSE_GETTING_KNOCKED_BACK:
        case SPOSE_GETTING_HURT_IN_MORPH_BALL:
        case SPOSE_GETTING_KNOCKED_BACK_IN_MORPH_BALL:
            return TRUE;
        default:
            return FALSE;
    }
}

static void SeedBodyFromPartner(const struct CoopSamus* p, u32 seq, u16 prevButtons) {
    struct CoopSamusSnap* s = &sBody.cur;
    u32 i;

    ZeroWords(s, sizeof(*s));
    CopyHalves(&s->data, &p->data, sizeof(s->data));
    CopyHalves(&s->dataCopy, &p->data, sizeof(s->dataCopy));
    s->weapon = p->weapon;
    CoopCopy32(&s->screwSpeed, &p->screwSpeed, sizeof(s->screwSpeed));
    CoopCopy32(&s->physics, &p->physics, sizeof(s->physics));
    CopyHalves(s->palette, p->palette, sizeof(p->palette));
    s->paletteSize = p->paletteSize;
    s->prevX = p->data.xPosition;
    s->prevY = p->data.yPosition;
    s->preventMovement = p->preventMovement;
    s->prevButtons = prevButtons;
    s->onTop = p->onTop;
    s->frame8 = p->frame8;
    sBody.seq = seq;
    sBody.idleFrames = 0;

    for (i = 0; i < COOP_BODY_RING; i++) {
        sBody.hist[i].valid = 0;
    }
    sBody.hist[seq & (COOP_BODY_RING - 1)].seq = seq;
    sBody.hist[seq & (COOP_BODY_RING - 1)].usedButtons = prevButtons;
    sBody.hist[seq & (COOP_BODY_RING - 1)].valid = 1;
    CoopCopy32(&sBody.hist[seq & (COOP_BODY_RING - 1)].snap, s, sizeof(*s));
}

static void SaveHistEntry(u32 seq, u16 usedButtons) {
    struct CoopBodyHist* h = &sBody.hist[seq & (COOP_BODY_RING - 1)];
    h->seq = seq;
    h->usedButtons = usedButtons;
    h->valid = 1;
    CoopCopy32(&h->snap, &sBody.cur, sizeof(sBody.cur));
}

/* Steps sBody.cur forward from sBody.seq + 1 through targetSeq in one isolated swap block. */
static void RunSteps(const struct CoopSamus* p, const struct CoopPartnerInput* pi, u32 targetSeq) {
    u16 savedBtn, savedChg, savedMainMode;
    u8 savedSubMode, savedDisScroll, savedMono;
    struct CurrentAffectingClip savedClip;
    struct LastElevatorUsed savedElev;
    struct ScreenShake savedShakeX, savedShakeY;
    u32 i, steps, f;

    if (targetSeq <= sBody.seq) {
        return;
    }
    steps = targetSeq - sBody.seq;
    if (steps > COOP_BODY_MAX_STEPS) {
        steps = COOP_BODY_MAX_STEPS;
        targetSeq = sBody.seq + steps;
    }

    /* 1. Save local Samus, equipment, audio, input, and scratch globals (caller holds free-cycles window). */
    SaveSnapFromGame(&sLocalSnap);
    CoopCopy32(&sLocalEquip, &gEquipment, sizeof(gEquipment));
    CoopCopy32(sSavedSoundQueue, gSoundQueue, sizeof(sSavedSoundQueue));
    for (i = 0; i < 9; i++) {
        sSavedTrackHeaders[i] = sMusicTrackDataRom[i].pTrack->pHeader;
        sMusicTrackDataRom[i].pTrack->pHeader = NULL;
    }
    savedBtn = gButtonInput;
    savedChg = gChangedInput;
    savedClip = gCurrentAffectingClipdata;
    savedElev = gLastElevatorUsed;
    savedShakeX = gScreenShakeX;
    savedShakeY = gScreenShakeY;
    savedDisScroll = gDisableScrolling;
    savedMono = gMonochromeBgFading;
    savedSubMode = gSubGameMode1;
    savedMainMode = gMainGameMode;

    /* 2. Load partner body state & synthetic equipment (high energy prevents hazard death). */
    LoadSnapToGame(&sBody.cur);
    ZeroWords(&gEquipment, sizeof(gEquipment));
    gEquipment.maxEnergy = 999;
    gEquipment.currentEnergy = 999;
    gEquipment.maxMissiles = 99;
    gEquipment.currentMissiles = 99;
    gEquipment.maxSuperMissiles = 9;
    gEquipment.currentSuperMissiles = 9;
    gEquipment.maxPowerBombs = 9;
    gEquipment.currentPowerBombs = 9;
    gEquipment.beamBombs = p->beamBombsAct;
    gEquipment.beamBombsActivation = p->beamBombsAct;
    gEquipment.suitMisc = p->suitMiscAct;
    gEquipment.suitMiscActivation = p->suitMiscAct;
    gEquipment.suitType = p->suitType;

    /* 3. Step MZM's own Samus update for each frame up to targetSeq. */
    for (f = sBody.seq + 1; f <= targetSeq; f++) {
        u16 btn = pi->buttons[f & (COOP_INPUT_HIST - 1)] & KEY_MASK;
        gButtonInput = btn;
        gChangedInput = btn & (u16) (~sBody.cur.prevButtons);
        sBody.cur.prevButtons = btn;
        gPreviousXPosition = gSamusData.xPosition;
        gPreviousYPosition = gSamusData.yPosition;
        gFrameCounter8Bit++;

        if (gPreventMovementTimer != 0) {
            gPreventMovementTimer--;
        } else {
            SamusUpdate();
            PartnerUpdateHitboxMovingDirection();
        }
        /* Keep hazard energy full and clear projectile spawn request (shots.c draws shots). */
        gEquipment.currentEnergy = 999;
        gSamusWeaponInfo.newProjectile = 0;

        if (f == targetSeq) {
            u8 dir = (gSamusData.direction & KEY_RIGHT) ? FALSE : TRUE;
            SamusUpdateGraphicsOam(&gSamusData, dir);
            SamusUpdatePalette(&gSamusData);
        }

        SaveSnapFromGame(&sBody.cur);
        sBody.seq = f;
        SaveHistEntry(f, btn);
    }

    /* 4. Restore local Samus, equipment, audio, input, and scratch globals verbatim. */
    LoadSnapToGame(&sLocalSnap);
    CoopCopy32(&gEquipment, &sLocalEquip, sizeof(gEquipment));
    for (i = 0; i < 9; i++) {
        sMusicTrackDataRom[i].pTrack->pHeader = sSavedTrackHeaders[i];
    }
    CoopCopy32(gSoundQueue, sSavedSoundQueue, sizeof(sSavedSoundQueue));
    gButtonInput = savedBtn;
    gChangedInput = savedChg;
    gCurrentAffectingClipdata = savedClip;
    gLastElevatorUsed = savedElev;
    gScreenShakeX = savedShakeX;
    gScreenShakeY = savedShakeY;
    gDisableScrolling = savedDisScroll;
    gMonochromeBgFading = savedMono;
    gSubGameMode1 = savedSubMode;
    gMainGameMode = savedMainMode;
}

void CoopPartnerBodyReset(void) {
    sBody.active = 0;
    sBody.easeX = 0;
    sBody.easeY = 0;
    sBody.idleFrames = 0;
    gCoopLink.partnerInput.bodyActive = 0;
}

void CoopPartnerBodyFrame(void) {
    struct CoopLink* l = &gCoopLink;
    const struct CoopSamus* p = &l->partner;
    struct CoopPartnerInput* pi = &l->partnerInput;
    u32 authSeq, targetSeq, snapSubPx;
    u16 oldX, oldY;
    boolu32 hadVisual = sBody.active;
    boolu32 rewound = FALSE;

    if (pi->mode == COOP_BODY_OFF || gMainGameMode != GM_INGAME || gSubGameMode1 != SUB_GAME_MODE_PLAYING ||
        !SimulatablePose(p) || p->area != gCurrentArea || p->room != gCurrentRoom || pi->authSeq == 0) {
        CoopPartnerBodyReset();
        return;
    }

    EXT16(COOP_EXT_HEADER + COOP_EXT_H_FREE) = 1;
    authSeq = pi->authSeq;
    targetSeq = pi->targetSeq;
    if (targetSeq < authSeq) {
        targetSeq = authSeq;
    }
    if (targetSeq > authSeq + 24) {
        targetSeq = authSeq + 24;
    }
    snapSubPx = (u32) (pi->snapPx ? pi->snapPx : 48) * 4;
    oldX = sBody.cur.data.xPosition;
    oldY = sBody.cur.data.yPosition;

    /* Room changed, first activation, or seq jumped backward/far ahead: seed from presence. */
    if (!sBody.active || sBody.area != p->area || sBody.room != p->room ||
        authSeq < sBody.lastAuthSeq || authSeq > sBody.seq + COOP_BODY_MAX_STEPS) {
        u16 prevBtn = pi->buttons[(authSeq - 1) & (COOP_INPUT_HIST - 1)] & KEY_MASK;
        SeedBodyFromPartner(p, authSeq - 1, prevBtn);
        sBody.active = 1;
        sBody.area = p->area;
        sBody.room = p->room;
        sBody.lastAuthSeq = authSeq;
        sBody.easeX = 0;
        sBody.easeY = 0;
        hadVisual = FALSE;
    } else {
        /* 1. Rollback check (#11): rewind before drift check if any newly confirmed button differed. */
        if (pi->mode == COOP_BODY_ROLLBACK && pi->latestSeq > 0 && sBody.seq >= sBody.lastAuthSeq) {
            u32 from = sBody.seq > (COOP_INPUT_HIST - 2) ? sBody.seq - (COOP_INPUT_HIST - 2) : 1;
            u32 upTo = pi->latestSeq < sBody.seq ? pi->latestSeq : sBody.seq;
            u32 f;
            for (f = from; f <= upTo; f++) {
                u32 slot = f & (COOP_INPUT_HIST - 1);
                if (!(pi->confirmedMask & (1u << slot))) {
                    continue;
                }
                const struct CoopBodyHist* curH = &sBody.hist[f & (COOP_BODY_RING - 1)];
                if (curH->valid && curH->seq == f && curH->usedButtons != (pi->buttons[slot] & KEY_MASK)) {
                    const struct CoopBodyHist* prevH = &sBody.hist[(f - 1) & (COOP_BODY_RING - 1)];
                    if (prevH->valid && prevH->seq == f - 1) {
                        CoopCopy32(&sBody.cur, &prevH->snap, sizeof(sBody.cur));
                        sBody.seq = f - 1;
                        pi->rollbacks++;
                        rewound = TRUE;
                        break;
                    }
                }
            }
        }

        /* 2. Drift / external-force check when a new authoritative presence arrives. */
        if (authSeq != sBody.lastAuthSeq) {
            u32 checkSeq = authSeq - 1;
            const struct CoopBodyHist* h;
            boolu32 needReseed = FALSE;
            sBody.lastAuthSeq = authSeq;

            /* If packets were dropped in LIVE mode, step through checkSeq first using the redundant button tail. */
            if (checkSeq > sBody.seq && checkSeq - sBody.seq <= COOP_BODY_MAX_STEPS) {
                RunSteps(p, pi, checkSeq);
            }
            h = &sBody.hist[checkSeq & (COOP_BODY_RING - 1)];

            if (!h->valid || h->seq != checkSeq) {
                needReseed = TRUE;
            } else if (!rewound || checkSeq <= sBody.seq) {
                s32 dx = (s32) h->snap.data.xPosition - (s32) p->data.xPosition;
                s32 dy = (s32) h->snap.data.yPosition - (s32) p->data.yPosition;
                if (dx < 0) dx = -dx;
                if (dy < 0) dy = -dy;

                if ((u32) dx > snapSubPx || (u32) dy > snapSubPx) {
                    needReseed = TRUE;
                } else if (ExternalForcePose(p->data.pose) && h->snap.data.pose != p->data.pose) {
                    needReseed = TRUE;
                } else if ((p->preventMovement != 0) != (h->snap.preventMovement != 0)) {
                    /* Frozen, or let go, by something the body can't see (an item's banner, #50):
                     * take the partner's timer, or the body runs on with buttons their game ignores. */
                    needReseed = TRUE;
                } else if (p->data.xVelocity == 0 && p->data.yVelocity == 0 &&
                           h->snap.data.xVelocity == 0 && h->snap.data.yVelocity == 0 &&
                           (pi->buttons[authSeq & (COOP_INPUT_HIST - 1)] & KEY_MASK) == 0) {
                    if (++sBody.idleFrames >= 8 && (dx >= COOP_BODY_IDLE_DRIFT || dy >= COOP_BODY_IDLE_DRIFT)) {
                        needReseed = TRUE;
                    }
                } else {
                    sBody.idleFrames = 0;
                }
            }

            if (needReseed) {
                u16 prevBtn = pi->buttons[(authSeq - 1) & (COOP_INPUT_HIST - 1)] & KEY_MASK;
                SeedBodyFromPartner(p, authSeq - 1, prevBtn);
                pi->snaps++;
                rewound = TRUE;
            }
        }
    }

    /* Advance (or re-run after rewind/reseed) to targetSeq. */
    if (targetSeq > sBody.seq) {
        RunSteps(p, pi, targetSeq);
        if (rewound && hadVisual && pi->mode == COOP_BODY_ROLLBACK) {
            s32 dx = (s32) oldX + sBody.easeX - (s32) sBody.cur.data.xPosition;
            s32 dy = (s32) oldY + sBody.easeY - (s32) sBody.cur.data.yPosition;
            if (dx > COOP_BODY_EASE_SNAP || dx < -COOP_BODY_EASE_SNAP ||
                dy > COOP_BODY_EASE_SNAP || dy < -COOP_BODY_EASE_SNAP) {
                sBody.easeX = 0;
                sBody.easeY = 0;
            } else {
                sBody.easeX = (s16) dx;
                sBody.easeY = (s16) dy;
            }
        }
    }

    /* Decay visual ease-out offset smoothly (~62.5% kept per frame). */
    sBody.easeX = (s16) ((sBody.easeX * 5) / 8);
    sBody.easeY = (s16) ((sBody.easeY * 5) / 8);

    {
        s32 drawX = (s32) sBody.cur.data.xPosition + sBody.easeX;
        s32 drawY = (s32) sBody.cur.data.yPosition + sBody.easeY;
        if (drawX < 0) drawX = 0;
        if (drawX > 0xFFFF) drawX = 0xFFFF;
        if (drawY < 0) drawY = 0;
        if (drawY > 0xFFFF) drawY = 0xFFFF;
        pi->bodyX = (u16) drawX;
        pi->bodyY = (u16) drawY;
        pi->bodyPose = sBody.cur.data.pose;
        pi->bodyActive = 1;
    }
    EXT16(COOP_EXT_HEADER + COOP_EXT_H_FREE) = 0;
}

boolu32 CoopPartnerBodyVisual(const struct SamusPhysics** outPh, const u16** outPal,
                              u16* outPalSize, u8* outOnTop, u16* outX, u16* outY) {
    struct CoopPartnerInput* pi = &gCoopLink.partnerInput;
    if (!sBody.active || !pi->bodyActive || sBody.area != gCurrentArea || sBody.room != gCurrentRoom) {
        return FALSE;
    }
    *outPh = &sBody.cur.physics;
    *outPal = sBody.cur.palette;
    *outPalSize = sBody.cur.paletteSize;
    *outOnTop = sBody.cur.onTop;
    *outX = pi->bodyX;
    *outY = pi->bodyY;
    return TRUE;
}
