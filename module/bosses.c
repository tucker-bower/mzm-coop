/* Shared bosses (M6): docs/design/shared-bosses.md, D36. One boss, fought together.
 *
 * - One boss. A boss room is shared like any other (enemies.c): the authority's game runs
 *   the fight, and the guest's takes its boss sprites each frame, with the fight's state
 *   outside them (gBossWork, gSubSpriteData1 and 2) and the frame its random numbers come
 *   from, then runs its own frame on top. So the guest's game runs the same fight, step for
 *   step, with its own side effects: the background, palettes, sounds, the death and the
 *   events it sets. The guest's hits go to the authority as any shared sprite's do.
 * - Aggro. The boss goes for one Samus at a time, and every few seconds may switch (the
 *   "Boss aggro" setting). While it goes for the partner, its AI runs with the partner's
 *   Samus in gSamusData, in both games (CoopBossAI). Its hits still land on whoever they
 *   touch, each in their own game.
 * - Health. Bosses' health is the "Enemy health" setting, times the players (the host
 *   works it out). Their AI compares health with the spawn figure from the game's stats
 *   table, so the table is what we scale: each boss function's pointer to it is pointed at
 *   a row of ours (gCoopHpWindows, tools/make_patch.ts), so its phases come at the same
 *   share of its health. Never mid-fight: the rows change only with no boss alive.
 */
#include "module.h"
#include "ext.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "constants/connection.h"
#include "constants/event.h"
#include "constants/game_state.h"
#include "constants/projectile.h"
#include "constants/sprite.h"
#include "constants/samus.h"
#include "structs/connection.h"
#include "structs/game_state.h"
#include "structs/samus.h"
#include "structs/sprite.h"
#include "structs/clipdata.h"
#include "data/sprite_data.h"
#include "data/sprites/kraid.h"
#include "display.h"
#include "event.h"
#include "projectile_util.h"
#include "samus.h"

/* The bosses (and minibosses). Their secondary sprites (parts, projectiles) come with them. */

boolu32 CoopBossId(u32 id) {
    return COOP_ID_IN(gCoopBossBits, id);
}

/* Whether slot n of `all` (one game's sprites) holds a boss or one of its sprites. */
boolu32 CoopBossSlot(const struct SpriteData* all, u32 n) {
    const struct SpriteData* s = &all[n];
    const struct SpriteData* parent;

    if (!(s->status & SPRITE_STATUS_EXISTS)) {
        return FALSE;
    }
    if (!(s->properties & SP_SECONDARY_SPRITE)) {
        return CoopBossId(s->spriteId);
    }
    if (s->primarySpriteRamSlot >= COOP_SPRITES) {
        return FALSE;
    }
    parent = &all[s->primarySpriteRamSlot];
    return (parent->status & SPRITE_STATUS_EXISTS) && !(parent->properties & SP_SECONDARY_SPRITE) &&
           CoopBossId(parent->spriteId);
}

/* Whether a living boss is in the room: entering one brings the partner (D35). */
boolu32 CoopBossHere(void) {
    u32 i;
    for (i = 0; i < COOP_SPRITES; i++) {
        if (CoopBossSlot(gSpriteData, i) && gSpriteData[i].health != 0 && !(gSpriteData[i].properties & SP_DESTROYED)) {
            return TRUE;
        }
    }
    return FALSE;
}

/* Shared sprites placed from gSubSpriteData outside a boss fight (the Imago larvae, the tangle
 * vines, D58): the snapshot carries it for them as for a boss. */
boolu32 CoopSubSpritesHere(void) {
    u32 i, id;

    if (gSubGameMode1 != SUB_GAME_MODE_PLAYING) {
        return FALSE;
    }
    for (i = 0; i < COOP_SPRITES; i++) {
        if (!(gSpriteData[i].status & SPRITE_STATUS_EXISTS) || (gSpriteData[i].properties & SP_SECONDARY_SPRITE)) {
            continue;
        }
        id = gSpriteData[i].spriteId;
        if (id == PSPRITE_IMAGO_LARVA_RIGHT || id == PSPRITE_IMAGO_LARVA_LEFT ||
            (id >= PSPRITE_TANGLE_VINE_TALL && id <= PSPRITE_TANGLE_VINE_SHORT) ||
            (id >= PSPRITE_TANGLE_VINE_RED_GARUTA && id <= PSPRITE_TANGLE_VINE_LARVA_LEFT)) {
            return TRUE;
        }
    }
    return FALSE;
}

/* ---- Aggro ---------------------------------------------------------------------------- */

/* The sprite AIs we wrap: the bosses, and the secondary sprites they spawn. The patcher
 * points their entries in the game's AI tables at CoopBossAI, and puts what was there in
 * gCoopAIOriginal (hooks.s), in this order. */
const u16 gCoopAIHooked[COOP_AI_HOOKS] = {
    PSPRITE_KRAID, PSPRITE_RIDLEY, PSPRITE_MOTHER_BRAIN, PSPRITE_MECHA_RIDLEY, PSPRITE_IMAGO,
    PSPRITE_IMAGO_COCOON, PSPRITE_DEOREM_FIRST_LOCATION, PSPRITE_DEOREM_SECOND_LOCATION, PSPRITE_ACID_WORM,
    PSPRITE_ZEBETITE_ONE_AND_THREE, PSPRITE_ZEBETITE_TWO_AND_FOUR,
    PSPRITE_GUNSHIP, PSPRITE_ESCAPE_SHIP, /* not bosses: the escapes' ships wait for both (escape.c) */
#define S(id) ((id) | COOP_AI_SECONDARY)
    S(SSPRITE_KRAID_PART), S(SSPRITE_KRAID_SPIKE), S(SSPRITE_KRAID_NAIL),
    S(SSPRITE_RIDLEY_PART), S(SSPRITE_RIDLEY_TAIL), S(SSPRITE_RIDLEY_FIREBALL), S(SSPRITE_RIDLEY_BIG_FIREBALL),
    S(SSPRITE_MOTHER_BRAIN_PART), S(SSPRITE_MOTHER_BRAIN_BEAM), S(SSPRITE_MOTHER_BRAIN_BLOCK),
    S(SSPRITE_MOTHER_BRAIN_GLASS_BREAKING),
    S(SSPRITE_MECHA_RIDLEY_PART), S(SSPRITE_MECHA_RIDLEY_LASER), S(SSPRITE_MECHA_RIDLEY_MISSILE),
    S(SSPRITE_MECHA_RIDLEY_FIREBALL),
    S(SSPRITE_IMAGO_PART), S(SSPRITE_IMAGO_NEEDLE), S(SSPRITE_IMAGO_DAMAGED_STINGER), S(SSPRITE_IMAGO_EGG),
    S(SSPRITE_IMAGO_COCOON_VINE), S(SSPRITE_IMAGO_COCOON_SPORE), S(SSPRITE_IMAGO_CEILING_VINE),
    S(SSPRITE_DEOREM_EYE), S(SSPRITE_DEOREM_SEGMENT), S(SSPRITE_DEOREM_THORN),
    S(SSPRITE_ACID_WORM_PART), S(SSPRITE_ACID_WORM_SPIT),
    PSPRITE_RUINS_TEST, /* D62: the Ruins Test, fought together */
    S(SSPRITE_RUINS_TEST_SYMBOL), S(SSPRITE_RUINS_TEST_SHOOTABLE_SYMBOL), S(SSPRITE_RUINS_TEST_GHOST),
    S(SSPRITE_RUINS_TEST_GHOST_OUTLINE), S(SSPRITE_RUINS_TEST_LIGHTNING), S(SSPRITE_RUINS_TEST_REFLECTION_COVER),
    S(SSPRITE_RUINS_TEST_SAMUS_REFLECTION_START), S(SSPRITE_RUINS_TEST_SAMUS_REFLECTION_END),
    /* D66: what checks or hands out abilities, and its banner, for the randomizer (rando.c) */
    S(SSPRITE_CHOZO_BALL), S(SSPRITE_CHOZO_STATUE_PART), S(SSPRITE_UNKNOWN_ITEM_CHOZO_STATUE_PART),
    PSPRITE_CHOZO_STATUE_LONG, PSPRITE_CHOZO_STATUE_ICE, PSPRITE_CHOZO_STATUE_WAVE, PSPRITE_CHOZO_STATUE_BOMB,
    PSPRITE_CHOZO_STATUE_SPEEDBOOSTER, PSPRITE_CHOZO_STATUE_HIGH_JUMP, PSPRITE_CHOZO_STATUE_SCREW,
    PSPRITE_CHOZO_STATUE_VARIA, PSPRITE_CHOZO_STATUE_SPACE_JUMP, PSPRITE_CHOZO_STATUE_GRAVITY,
    PSPRITE_CHOZO_STATUE_PLASMA_BEAM, PSPRITE_MORPH_BALL, PSPRITE_CHARGE_BEAM, PSPRITE_POWER_GRIP,
    PSPRITE_MESSAGE_BANNER,
#undef S
};
extern void (*const gCoopAIOriginal[COOP_AI_HOOKS])(void);

#define AGGRO_FRAMES 180 /* a re-roll every 3 s (SOTN Co-op D62) */

/* The slot gCurrentSprite was copied from: SpriteUpdate's loop counter isn't ours to read. */
u32 CoopCurrentSlot(void) {
    const struct SpriteData* c = &gCurrentSprite;
    const struct SpriteData* s;
    u32 i;

    for (i = 0; i < COOP_SPRITES; i++) {
        s = &gSpriteData[i];
        if (s->spriteId == c->spriteId && s->xPosition == c->xPosition && s->yPosition == c->yPosition &&
            s->pose == c->pose && s->roomSlot == c->roomSlot && s->primarySpriteRamSlot == c->primarySpriteRamSlot &&
            s->currentAnimationFrame == c->currentAnimationFrame && (s->status & SPRITE_STATUS_EXISTS)) {
            return i;
        }
    }
    return 0;
}

/* Deorem's AI judges its eye's health against a constant, the game's full health
 * (DEOREM_MAX_HEALTH, three missiles), not the stats table we scale: "still at full health"
 * (straight down, the fight's timer held) and its thirds. So while Deorem's or its eye's AI
 * runs, the eye shows it our health in the game's scale; what's left of it, by the same
 * share. Full is full, and anything short of full is short of it. */
#define DEOREM_FULL (MISSILE_DAMAGE * 3)
extern u16 sHpDeoremEye[1];

static struct SpriteData* DeoremEye(u32 key) {
    struct SpriteData* eye;

    if (key == (SSPRITE_DEOREM_EYE | COOP_AI_SECONDARY)) {
        return &gCurrentSprite;
    }
    if (key != PSPRITE_DEOREM_FIRST_LOCATION && key != PSPRITE_DEOREM_SECOND_LOCATION) {
        return 0;
    }
    if (gCurrentSprite.work3 >= COOP_SPRITES) {
        return 0;
    }
    eye = &gSpriteData[gCurrentSprite.work3]; /* Deorem keeps its eye's slot there */
    if (!(eye->status & SPRITE_STATUS_EXISTS) || !(eye->properties & SP_SECONDARY_SPRITE) ||
        eye->spriteId != SSPRITE_DEOREM_EYE) {
        return 0; /* not spawned yet */
    }
    return eye;
}

static u16 DeoremView(u32 health) {
    u32 full = sHpDeoremEye[0], v;

    if (full == 0 || full == DEOREM_FULL || health == 0) {
        return health;
    }
    if (health >= full) {
        return DEOREM_FULL;
    }
    v = (health * DEOREM_FULL + full - 1) / full; /* rounded up: alive stays alive */
    return v >= DEOREM_FULL ? DEOREM_FULL - 1 : v;
}

static void RunAI(void (*ai)(void));
static void RunPoseBossAI(void (*ai)(void));
static void ReflectionBefore(void);
static void ReflectionAfter(void);

/* The Ruins Test (D62), fought together. Its poses (sprites_ai/ruins_test.c's own). */
#define RUINS_TEST_POSE_CHECK_SAMUS_NOT_FACING_BACKGROUND 0x4
#define RUINS_TEST_POSE_MOTIONLESS 0x8
#define RUINS_TEST_POSE_DESPAWN 0x69

/* Before its AI: the fight starts when either Samus turns from the statue (the game waits
 * on the one it sees), as the game starts it. */
static void RuinsTestBefore(void) {
    const struct CoopSamus* p = &gCoopLink.partner;

    if (gCurrentSprite.pose == RUINS_TEST_POSE_CHECK_SAMUS_NOT_FACING_BACKGROUND && (gCoopLink.options & COOP_OPT_LINKED) &&
        p->valid && p->area == gCurrentArea && p->room == gCurrentRoom &&
        p->data.pose != SPOSE_FACING_THE_BACKGROUND_SUITLESS) {
        gCurrentSprite.pose = RUINS_TEST_POSE_MOTIONLESS;
        gBossWork.work3 = CONVERT_SECONDS(30.f);
    }
}

/* After it: once it has freed "Samus", ours is free too. It frees the one it sees, once, so
 * a game that saw the partner then (or arrived later, posed by its own copy's start) would
 * keep its Samus facing the statue. */
static void RuinsTestAfter(void) {
    if (gCurrentSprite.pose >= RUINS_TEST_POSE_CHECK_SAMUS_NOT_FACING_BACKGROUND &&
        gCurrentSprite.pose < RUINS_TEST_POSE_DESPAWN && gSamusData.pose == SPOSE_FACING_THE_BACKGROUND_SUITLESS) {
        gSamusData.lastWallTouchedMidAir = FALSE; /* what the game's RuinsTestFreeSamus does */
    }
}

/* In place of a boss sprite's AI. A guest takes its random number from the authority's
 * frame (as SpriteUpdate makes it), so both make the same choices. While the boss goes
 * for the partner, the AI sees the partner's Samus; what it does to "Samus" then (a grab, a
 * drain) is undone afterwards: it's the partner's game that does that, to them. */
void CoopBossAI(void) {
    void (*ai)(void) = 0;
    struct SpriteData* eye;
    u32 i, key = gCurrentSprite.spriteId | ((gCurrentSprite.properties & SP_SECONDARY_SPRITE) ? COOP_AI_SECONDARY : 0);
    u16 real = 0, view = 0;

    CoopFreeBegin(); /* a boss of twenty parts comes through here twenty times a frame (#66) */
    for (i = 0; i < COOP_AI_HOOKS; i++) {
        if (gCoopAIHooked[i] == key) {
            ai = gCoopAIOriginal[i];
            break;
        }
    }
    CoopFreeEnd();
    if (ai == 0) {
        return; /* can't happen: only these entries point here */
    }
    if (CoopRandoAI(key, ai)) {
        return;
    }
    if (gCoopLink.magic != COOP_MAGIC) {
        ai();
        return;
    }
    if (key == PSPRITE_GUNSHIP || key == PSPRITE_ESCAPE_SHIP) {
        CoopShipAI(key);
        ai();
        return;
    }
    /* #8: warping or reviving into Kraid's room (1:30) after he's dead would otherwise
     * respawn Kraid (locking doors) and leave his BG2 body visible. */
    if (key == PSPRITE_KRAID && gCurrentSprite.pose == SPRITE_POSE_UNINITIALIZED &&
        CHECK_EVENT(EVENT_KRAID_KILLED)) {
        gCurrentSprite.status = 0;
        IoUpdateDispcnt(FALSE, DCNT_BG2);
        return;
    }
    CoopFreeBegin();
    eye = DeoremEye(key);
    if (eye != 0) {
        real = eye->health;
        eye->health = view = DeoremView(real);
    }
    CoopFreeEnd();
    if (key == (SSPRITE_RUINS_TEST_SAMUS_REFLECTION_END | COOP_AI_SECONDARY)) {
        ReflectionBefore();
        RunAI(ai);
        ReflectionAfter();
        return;
    }
    if (key == PSPRITE_RUINS_TEST) {
        RuinsTestBefore();
        RunPoseBossAI(ai);
        RuinsTestAfter();
        return;
    }
    if (key == PSPRITE_RIDLEY) {
        RunPoseBossAI(ai);
        return;
    }
    RunAI(ai);
    if (eye != 0 && eye->health == view) {
        eye->health = real; /* the AI left it alone: our health again */
    }
}

/* The end of the Ruins Test: its reflection of Samus waits for "Samus" to step into it, then
 * sets her in place, facing the statue, for the suit. Either of you stepping in ends it, and
 * each game sets its own Samus in place, so both of you get the suit together. */
#define REFLECTION_END_POSE_SUITLESS 0x8
#define REFLECTION_STANDING_Y (BLOCK_SIZE * 4 + THREE_QUARTER_BLOCK_SIZE - ONE_SUB_PIXEL) /* below the test's y */

static boolu32 InReflection(const struct SamusData* d) {
    return gCurrentSprite.xPosition - (QUARTER_BLOCK_SIZE - PIXEL_SIZE) < d->xPosition &&
           gCurrentSprite.xPosition + (QUARTER_BLOCK_SIZE - PIXEL_SIZE) > d->xPosition &&
           d->yPosition == gBossWork.work1 + REFLECTION_STANDING_Y;
}

static void PlaceSamus(void) {
    gSamusData.xPosition = gCurrentSprite.xPosition;
    gSamusData.yPosition = gBossWork.work1 + REFLECTION_STANDING_Y;
    SamusSetPose(SPOSE_TURNING_FROM_FACING_THE_BACKGROUND_SUITLESS);
    gSamusData.lastWallTouchedMidAir = TRUE;
    gDisablePause = TRUE;
    gCoopState.ruinsPlaced = TRUE;
}

static void ReflectionBefore(void) {
    const struct CoopSamus* p = &gCoopLink.partner;

    if (gCurrentSprite.pose != REFLECTION_END_POSE_SUITLESS || gCurrentSprite.work3 != 0) {
        return;
    }
    gCoopState.ruinsPlaced = FALSE;
    if ((gCoopLink.options & COOP_OPT_LINKED) && p->valid && p->area == gCurrentArea && p->room == gCurrentRoom &&
        InReflection(&p->data) && !InReflection(&gSamusData)) {
        gCurrentSprite.work3++; /* the partner stepped in: as the game does for its Samus (ours is placed after) */
    }
}

static void ReflectionAfter(void) {
    if (gCurrentSprite.pose == REFLECTION_END_POSE_SUITLESS && gCurrentSprite.work3 != 0 && !gCoopState.ruinsPlaced) {
        PlaceSamus(); /* the game placed the one it saw, or the other game ended it: ours too */
    }
}

/* A boss's AI, aimed at whichever Samus it goes for. */
static void RunAI(void (*ai)(void)) {
    struct CoopState* st = &gCoopState;
    const struct CoopSamus* p = &gCoopLink.partner;
    struct SamusData samus;
    struct SamusPhysics physics;
    u16 energy;

    CoopFreeBegin();
    if (st->rngFrom) {
        gSpriteRng = ARRAY_ACCESS(sSpriteRandomNumberTable, st->rngFrame8 + CoopCurrentSlot() + st->rngFrame16 / 16 +
                                                               gCurrentSprite.xPosition + gCurrentSprite.yPosition);
    }
    if (!st->aimAtPartner || !p->valid || p->area != gCurrentArea || p->room != gCurrentRoom) {
        CoopFreeEnd();
        ai();
        return;
    }
    samus = gSamusData;
    physics = gSamusPhysics;
    energy = gEquipment.currentEnergy;
    gSamusData = p->data;
    gSamusPhysics = p->physics;
    CoopFreeEnd();
    ai();
    CoopFreeBegin();
    gSamusData = samus;
    gSamusPhysics = physics;
    gEquipment.currentEnergy = energy;
    st->aimed++;
    CoopFreeEnd();
}

static void __attribute__((noinline)) RunPoseBossAI(void (*ai)(void)) {
    struct CoopState* st = &gCoopState;
    const struct CoopSamus* p = &gCoopLink.partner;
    struct SamusData samusCopy;
    struct WeaponInfo weapon;
    boolu32 swap = st->aimAtPartner && p->valid && p->area == gCurrentArea && p->room == gCurrentRoom;

    if (swap) {
        CoopFreeBegin();
        samusCopy = gSamusDataCopy;
        weapon = gSamusWeaponInfo;
        CoopFreeEnd();
    }
    RunAI(ai);
    if (swap) {
        CoopFreeBegin();
        gSamusDataCopy = samusCopy;
        gSamusWeaponInfo = weapon;
        CoopFreeEnd();
    }
}

static u32 Random(void) {
    gCoopState.seed = gCoopState.seed * 1103515245 + 12345 + gCoopLink.frame;
    return (gCoopState.seed >> 16) & 0x7FFF;
}

/* ---- Health --------------------------------------------------------------------------- */

/* Our rows of the stats table, one per boss sprite the boss functions look up. Only the
 * health column is ours: those functions read no other. A window spans the ids that one
 * function looks up (Deorem's two places, the Zebetites' two sprites). */
#define ROW SPRITE_STATS_COUNT /* u16s in a stats table row */
u16 sHpDeoremEye[1]; /* read by DeoremView */
static u16 sHpKraid[1], sHpDeorem[(PSPRITE_DEOREM_SECOND_LOCATION - PSPRITE_DEOREM_FIRST_LOCATION) * ROW + 1],
    sHpCocoon[1], sHpRidley[1], sHpMotherBrain[1], sHpAcidWorm[1],
    sHpZebetite[(PSPRITE_ZEBETITE_TWO_AND_FOUR - PSPRITE_ZEBETITE_ONE_AND_THREE) * ROW + 1], sHpImago[1],
    sHpMechaRidley[1], sHpMotherBrainPart[1], sHpMechaRidleyPart[1], sHpCocoonVine[1];

#define WINDOW(sec, first, last, rows) {sec, first, last, 0, (u32) (rows) - (first) * ROW * 2, rows}
const struct CoopHpWindow gCoopHpWindows[COOP_HP_WINDOWS] = {
    WINDOW(0, PSPRITE_KRAID, PSPRITE_KRAID, sHpKraid),
    WINDOW(0, PSPRITE_DEOREM_FIRST_LOCATION, PSPRITE_DEOREM_SECOND_LOCATION, sHpDeorem),
    WINDOW(0, PSPRITE_IMAGO_COCOON, PSPRITE_IMAGO_COCOON, sHpCocoon),
    WINDOW(0, PSPRITE_RIDLEY, PSPRITE_RIDLEY, sHpRidley),
    WINDOW(0, PSPRITE_MOTHER_BRAIN, PSPRITE_MOTHER_BRAIN, sHpMotherBrain),
    WINDOW(0, PSPRITE_ACID_WORM, PSPRITE_ACID_WORM, sHpAcidWorm),
    WINDOW(0, PSPRITE_ZEBETITE_ONE_AND_THREE, PSPRITE_ZEBETITE_TWO_AND_FOUR, sHpZebetite),
    WINDOW(0, PSPRITE_IMAGO, PSPRITE_IMAGO, sHpImago),
    WINDOW(0, PSPRITE_MECHA_RIDLEY, PSPRITE_MECHA_RIDLEY, sHpMechaRidley),
    WINDOW(1, SSPRITE_DEOREM_EYE, SSPRITE_DEOREM_EYE, sHpDeoremEye),
    WINDOW(1, SSPRITE_MOTHER_BRAIN_PART, SSPRITE_MOTHER_BRAIN_PART, sHpMotherBrainPart),
    WINDOW(1, SSPRITE_MECHA_RIDLEY_PART, SSPRITE_MECHA_RIDLEY_PART, sHpMechaRidleyPart),
    WINDOW(1, SSPRITE_IMAGO_COCOON_VINE, SSPRITE_IMAGO_COCOON_VINE, sHpCocoonVine),
};

/* Sets our rows to the game's health times `percent`, unless a boss is alive here. */
void CoopBossHealth(u32 percent) {
    const struct CoopHpWindow* w;
    u32 i, id, health;

    if (percent < 10) {
        percent = 100;
    }
    if (percent == gCoopState.bossPercent || CoopBossHere()) {
        return;
    }
    gCoopState.bossPercent = percent;
    for (i = 0; i < COOP_HP_WINDOWS; i++) {
        w = &gCoopHpWindows[i];
        for (id = w->first; id <= w->last; id++) {
            health = (w->secondary ? sSecondarySpriteStats[id] : sPrimarySpriteStats[id])[SPRITE_STATS_HEALTH];
            health = health * percent / 100;
            w->rows[(id - w->first) * ROW] = health > 0xFFFF ? 0xFFFF : health;
        }
    }
}

/* ---- Each frame ----------------------------------------------------------------------- */

void CoopBossesReset(void) {
    gCoopState.target = 0;
    gCoopState.aggroTimer = 0;
    gCoopState.bossPercent = 0;
}

/* Kraid's body is background, and the game darkens it as his health drops, where a hit is
 * taken (KraidCheckProjectilesCollision). The partner's hits are taken in their game, so a
 * guest follows his sprite's palette row from the snapshot instead (issue #6). */
static void KraidBody(void) {
    u32 i, row = 0;

    for (i = 0; i < COOP_SPRITES; i++) {
        if ((gSpriteData[i].status & SPRITE_STATUS_EXISTS) && gSpriteData[i].spriteId == PSPRITE_KRAID &&
            !(gSpriteData[i].properties & SP_SECONDARY_SPRITE)) {
            row = gSpriteData[i].absolutePaletteRow;
            break;
        }
    }
    if (row == gCoopState.kraidRow) {
        return;
    }
    gCoopState.kraidRow = row; /* 0: as the room loads it, so nothing to do */
    if (row >= 1 && row <= 3) {
        DMA3_COPY_16(&sKraidPal[PAL_ROW * 4 + PAL_ROW * row], PALRAM_BASE + PAL_ROW_SIZE * 10, PAL_ROW);
        gCoopState.kraidBodies++;
    }
}

/* The guest: the authority's fight, taken in with its sprites (enemies.c ApplySnapshot). */
void CoopApplyBossState(const struct CoopBossState* b) {
    u8 imagoSupers = gSubSpriteData1.work4;

    gBossWork = b->work;
    if (b->sub1.pMultiOam == 0 || COOP_ROM_PTR(b->sub1.pMultiOam)) {
        gSubSpriteData1 = b->sub1;
        /* Imago unlocks doors when gEquipment.maxSuperMissiles > gSubSpriteData1.work4.
         * Keep our own starting Super Missile count so asymmetric tanks never lock doors (#17). */
        if (gCurrentArea == AREA_RIDLEY && gCurrentRoom == 19) {
            gSubSpriteData1.work4 = imagoSupers;
        }
    }
    if (b->sub2.pMultiOam == 0 || COOP_ROM_PTR(b->sub2.pMultiOam)) {
        gSubSpriteData2 = b->sub2;
    }
    gCoopState.target = b->target;
    gCoopState.rngFrame8 = b->frame8;
    gCoopState.rngFrame16 = b->frame16;
    gEffectYPositionOffset = b->effectYOffset;
    KraidBody();
}

static boolu32 KraidSpritePresent(void) {
    u32 i;
    for (i = 0; i < COOP_SPRITES; i++) {
        if ((gSpriteData[i].status & SPRITE_STATUS_EXISTS) && !(gSpriteData[i].properties & SP_SECONDARY_SPRITE) &&
            gSpriteData[i].spriteId == PSPRITE_KRAID) {
            return TRUE;
        }
    }
    return FALSE;
}

/* Each frame, after the snapshot: who the boss goes for, and the frame its numbers use. */
void CoopBossesFrame(void) {
    struct CoopLink* l = &gCoopLink;
    struct CoopState* st = &gCoopState;
    boolu32 here;

    CoopBossHealth(l->enemyHealth);
    if (gCurrentArea == AREA_KRAID && gCurrentRoom == 30 && gSubGameMode1 == SUB_GAME_MODE_PLAYING &&
        CHECK_EVENT(EVENT_KRAID_KILLED) && !KraidSpritePresent()) {
        IoUpdateDispcnt(FALSE, DCNT_BG2);
    }
    here = gSubGameMode1 == SUB_GAME_MODE_PLAYING && CoopBossHere();
    l->bossHere = (here ? COOP_HERE_BOSS : 0) | (CoopSubSpritesHere() ? COOP_HERE_SUB_SPRITES : 0);
    st->rngFrom = FALSE;
    st->aimAtPartner = FALSE;
    if (!here || l->role == COOP_ROLE_ALONE) {
        st->aggroTimer = 0;
        return;
    }
    if (l->role == COOP_ROLE_AUTHORITY) {
        /* Every few seconds, a chance to turn on the other Samus. */
        if (++st->aggroTimer >= AGGRO_FRAMES) {
            st->aggroTimer = 0;
            if (Random() % 100 < l->aggro) {
                st->target ^= 1;
                st->switches++;
            }
        }
        l->bossTarget = st->target;
        st->aimAtPartner = st->target == 1;
        return;
    }
    /* The guest: the authority's frame counters, one frame on from the last snapshot's. */
    st->rngFrame8++;
    st->rngFrame16++;
    st->rngFrom = TRUE;
    st->aimAtPartner = st->target == 0;
}

/* The authority: the guest's hit on the boss. Its own hits went through the boss's own
 * code in the guest's game; here we take the damage off. A kill goes through the game's
 * ProjectileDealDamage, so the boss plays its own death. */
void CoopApplyBossHit(struct SpriteData* s, u32 damage, boolu32 killed) {
    if (s->health == 0 || (s->properties & SP_DESTROYED) ||
        (!(s->properties & SP_SECONDARY_SPRITE) && s->spriteId == PSPRITE_MOTHER_BRAIN)) {
        return; /* already dying here, or Mother Brain's projectile-immune primary body (#15) */
    }
    if (killed || damage >= s->health) {
        ProjectileDealDamage(s, s->health);
    } else if (damage != 0) {
        s->health -= damage;
        s->properties |= SP_DAMAGED;
        if (SPRITE_GET_ISFT(*s) < 2) {
            SPRITE_CLEAR_AND_SET_ISFT(*s, 2); /* a flash, without making it invincible to our own shots */
        }
    }
    if (!(s->properties & SP_SECONDARY_SPRITE) && s->spriteId == PSPRITE_KRAID) {
        gSubSpriteData1.health = s->health; /* Kraid keeps a copy, set only in its own hit code */
    }
}
