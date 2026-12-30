/* Shared enemies (M4), on the game's side: docs/design/shared-enemies.md.
 *
 * One player's game, the room's authority, runs the enemies. The other, the guest, takes
 * the authority's sprites from the snapshot its host writes, and runs its own frame on
 * top (prediction). Each frame the guest compares the shared slots with how it left them:
 * what its Samus did to them (a hit, a kill, a freeze, a drop taken) goes to the
 * authority as an event, which applies it with the game's own damage code.
 *
 * Regular enemies, item drops, bosses (bosses.c) and their secondary sprites are shared.
 * A player's own sprites (statues, items, stations, elevators...) are never touched.
 */
#include "module.h"
#include "ext.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "constants/game_state.h"
#include "constants/samus.h"
#include "constants/sprite.h"
#include "structs/samus.h"
#include "structs/sprite.h"
#include "structs/room.h"
#include "structs/connection.h"
#include "structs/game_state.h"
#include "projectile_util.h"

#define HOLD_FRAMES 45 /* keep our own version of a slot we hit, until the authority agrees */
/* A sprite's status bits about the Samus and the screen of the game it's in. */
#define OUR_STATUS (SPRITE_STATUS_SAMUS_COLLIDING | SPRITE_STATUS_SAMUS_ON_TOP | SPRITE_STATUS_ONSCREEN)
#define DEATH_FRAMES 45 /* a boss (or a part) dying runs on its own here before we follow again */

/* A guest's boss (or part) dies by the game's own code, here, so this game plays its death
 * and sets its events itself: a kill doesn't reach us as a moment we could replay (the
 * authority applies our hit and runs the death in one frame). For a while after, the slot
 * is ours. */
static void DieHere(struct SpriteData* s, struct CoopSlot* c) {
    if (!(s->properties & SP_DESTROYED) && s->health != 0) {
        ProjectileDealDamage(s, s->health);
    }
    c->hold = DEATH_FRAMES;
    c->flags |= COOP_SLOT_DYING;
}

/* Shared primary sprites: regular enemies and drops, and bosses (module.h's lists). */
#define COOP_ID(id, a) id,
const u8 gCoopSharedIds[COOP_SHARED_IDS] = { COOP_SHARED_LIST(COOP_ID, 0) };
#define COOP_BIT(id, k) ((((id) >> 3) == (k)) ? 1 << ((id) & 7) : 0) |
#define B(k) (COOP_SHARED_LIST(COOP_BIT, k) COOP_BOSS_LIST(COOP_BIT, k) 0)
const u8 gCoopSharedBits[32] = { B(0), B(1), B(2), B(3), B(4), B(5), B(6), B(7), B(8), B(9), B(10), B(11), B(12), B(13), B(14), B(15), B(16), B(17), B(18), B(19), B(20), B(21), B(22), B(23), B(24), B(25), B(26), B(27), B(28), B(29), B(30), B(31) };
#undef B
#define B(k) (COOP_BOSS_LIST(COOP_BIT, k) 0)
const u8 gCoopBossBits[32] = { B(0), B(1), B(2), B(3), B(4), B(5), B(6), B(7), B(8), B(9), B(10), B(11), B(12), B(13), B(14), B(15), B(16), B(17), B(18), B(19), B(20), B(21), B(22), B(23), B(24), B(25), B(26), B(27), B(28), B(29), B(30), B(31) };
#undef B

static boolu32 IsDrop(u32 id) {
    return (id >= PSPRITE_LARGE_ENERGY_DROP && id <= PSPRITE_POWER_BOMB_DROP) || id == PSPRITE_MULTIPLE_LARGE_ENERGY;
}

/* BG-locked or stationary bosses whose sprites must stay aligned with room backgrounds (#12). */
static boolu32 CanExtrapolate(const struct SpriteData* all, u32 slot) {
    const struct SpriteData* s = &all[slot];
    u32 id = s->spriteId;
    if (s->properties & SP_SECONDARY_SPRITE) {
        if (s->primarySpriteRamSlot >= COOP_SPRITES) {
            return FALSE;
        }
        id = all[s->primarySpriteRamSlot].spriteId;
    }
    if (IsDrop(id)) {
        return FALSE;
    }
    switch (id) {
        case PSPRITE_KRAID:
        case PSPRITE_MOTHER_BRAIN:
        case PSPRITE_MECHA_RIDLEY:
        case PSPRITE_IMAGO_COCOON:
        case PSPRITE_ZEBETITE_ONE_AND_THREE:
        case PSPRITE_ZEBETITE_TWO_AND_FOUR:
        case PSPRITE_RUINS_TEST:
            return FALSE;
        default:
            return TRUE;
    }
}

static boolu32 SharedId(u32 id) {
    return COOP_ID_IN(gCoopSharedBits, id);
}

/* Whether sprite n of `all` (one game's 24 slots) is shared: a listed enemy or drop, or a
 * secondary sprite (a projectile, a part) of one. */
static boolu32 Shared(const struct SpriteData* all, u32 n) {
    const struct SpriteData* s = &all[n];
    const struct SpriteData* parent;

    if (!(s->status & SPRITE_STATUS_EXISTS)) {
        return FALSE;
    }
    if (!(s->properties & SP_SECONDARY_SPRITE)) {
        return SharedId(s->spriteId);
    }
    if (s->primarySpriteRamSlot >= COOP_SPRITES) {
        return FALSE;
    }
    parent = &all[s->primarySpriteRamSlot];
    return (parent->status & SPRITE_STATUS_EXISTS) && !(parent->properties & SP_SECONDARY_SPRITE) &&
           SharedId(parent->spriteId);
}

static u32 Kind(const struct SpriteData* s) {
    return (s->properties & SP_SECONDARY_SPRITE) ? COOP_SLOT_SECONDARY : 0;
}

/* Some enemies change their own id while alive, and go on being the same enemy (#64): a
 * Metroid as it freezes and thaws (metroid.c), a waiting Space Pirate as it joins the hunt
 * (space_pirate.c). Every other id written over a live sprite is a drop's. */
static u32 LivingId(u32 id) {
    switch (id) {
        case PSPRITE_FROZEN_METROID:
            return PSPRITE_METROID;
        case PSPRITE_SPACE_PIRATE_WAITING2:
            return PSPRITE_SPACE_PIRATE;
        default:
            return id;
    }
}

/* Whether a sprite is still the one that had this id and kind. Secondary sprites have ids of
 * their own, which overlap the primary ones. */
static boolu32 SameSprite(const struct SpriteData* s, u32 id, u32 kind) {
    if (Kind(s) != kind) {
        return FALSE;
    }
    return s->spriteId == id || (kind == 0 && LivingId(s->spriteId) == LivingId(id));
}

void CoopEnemiesReset(void) {
    u32 i;
    for (i = 0; i < COOP_SPRITES; i++) {
        gCoopState.slot[i].id = COOP_SLOT_NONE;
        gCoopState.slot[i].flags = 0;
        gCoopState.slot[i].hold = 0;
        gCoopState.slot[i].snapSeq = 0;
        gCoopState.slot[i].vx = 0;
        gCoopState.slot[i].vy = 0;
        gCoopState.slot[i].easeX = 0;
        gCoopState.slot[i].easeY = 0;
    }
    gCoopState.snapshotSeq = 0;
}

/* Guest: whether this slot is an enemy our Samus killed that the authority may still have. */
static boolu32 HoldingKill(const struct CoopSlot* c) {
    return gCoopLink.role == COOP_ROLE_GUEST && c->hold != 0 && c->heldHealth == 0 && c->id != COOP_SLOT_NONE &&
           !IsDrop(c->id) && !(c->flags & (COOP_SLOT_DYING | COOP_SLOT_SECONDARY));
}

/* Remembers each shared slot as this frame leaves it. */
static void Remember(void) {
    struct CoopSlot* c;
    struct SpriteData* s;
    u32 i, mask = 0;

    for (i = 0; i < COOP_SPRITES; i++) {
        c = &gCoopState.slot[i];
        s = &gSpriteData[i];
        if (!Shared(gSpriteData, i)) {
            if (c->hold != 0 && c->heldHealth == 0) {
                continue; /* keep c->id while holding a kill until the authority catches up */
            }
            c->id = COOP_SLOT_NONE;
            c->flags = 0;
            continue;
        }
        mask |= 1 << i;
        if (IsDrop(s->spriteId) && HoldingKill(c)) {
            /* The drop of our kill: not to be taken until the authority has the kill, and its own
             * drop. Keeping the enemy's id keeps the authority's, still alive, from coming back. */
            s->ignoreSamusCollisionTimer = 2;
            continue;
        }
        if (!SameSprite(s, c->id, c->flags & COOP_SLOT_SECONDARY)) {
            c->flags = Kind(s); /* a new sprite here: not scaled yet */
        }
        c->id = s->spriteId;
        c->health = s->health;
        c->freeze = s->freezeTimer;
        c->flags = CoopLatched(s) ? c->flags | COOP_SLOT_LATCHED : c->flags & ~COOP_SLOT_LATCHED;
    }
    gCoopLink.sharedMask = mask; /* what an authority's host sends */
}

/* A boss's part at 0 because its boss is (the Acid Worm's body takes the worm's health):
 * no hit of ours, and the game runs its death from the boss's. Sending it as a kill would
 * kill it the generic way (ProjectileDealDamage), and the boss's death waits on it. */
static boolu32 FollowsPrimary(const struct SpriteData* s) {
    const struct SpriteData* p;

    if (!(s->properties & SP_SECONDARY_SPRITE) || s->primarySpriteRamSlot >= COOP_SPRITES) {
        return FALSE;
    }
    p = &gSpriteData[s->primarySpriteRamSlot];
    return (p->status & SPRITE_STATUS_EXISTS) && (p->health == 0 || (p->properties & SP_DESTROYED));
}

/* Guest: what our Samus did to the shared sprites last frame. */
static void ReportHits(void) {
    struct CoopSlot* c;
    const struct SpriteData* s;
    u32 i, damage, flags;
    boolu32 same;

    for (i = 0; i < COOP_SPRITES; i++) {
        c = &gCoopState.slot[i];
        if (c->hold != 0) {
            c->hold--;
        }
        if (c->id == COOP_SLOT_NONE) {
            continue;
        }
        s = &gSpriteData[i];
        same = (s->status & SPRITE_STATUS_EXISTS) && SameSprite(s, c->id, c->flags & COOP_SLOT_SECONDARY);
        flags = c->flags & COOP_SLOT_SECONDARY ? COOP_HIT_SECONDARY : 0;
        damage = 0;
        if (same && (s->health < c->health || s->freezeTimer > c->freeze)) {
            /* Mother Brain's primary sprite is always projectile-immune (only her secondary glass
             * and eye take hits) and drops its own HP to 1 on death; never report it as a hit (#15). */
            if (!(s->properties & SP_SECONDARY_SPRITE) && s->spriteId == PSPRITE_MOTHER_BRAIN) {
                continue;
            }
            if (s->health < c->health) {
                damage = c->health - s->health;
                if (s->health == 0 || (s->properties & SP_DESTROYED)) {
                    flags |= COOP_HIT_KILLED;
                }
            }
            if (s->freezeTimer > c->freeze) {
                flags |= COOP_HIT_FROZEN;
            }
        } else if (same && s->health != 0 && CoopLatched(s) != !!(c->flags & COOP_SLOT_LATCHED)) {
            flags |= CoopLatched(s) ? COOP_HIT_LATCH : COOP_HIT_UNLATCH;
        } else if (!same && IsDrop(c->id) && !(c->flags & COOP_SLOT_SECONDARY)) {
            flags |= COOP_HIT_TAKEN;
        } else {
            continue;
        }
        if ((flags & COOP_HIT_KILLED) && FollowsPrimary(s)) {
            DieHere(&gSpriteData[i], c); /* a part dying with its boss, its own way, in both games */
            continue;
        }
        if (!CoopEmit(COOP_EV_HIT, i, c->id, damage & 0xFF, damage >> 8, flags, gCurrentArea, gCurrentRoom)) {
            continue;
        }
        if (!CoopBossSlot(gSpriteData, i)) {
            c->hold = HOLD_FRAMES;
            c->heldHealth = same ? s->health : 0;
            c->flags &= ~(COOP_SLOT_HELD_FREEZE | COOP_SLOT_HELD_LATCH);
            if (flags & COOP_HIT_FROZEN) {
                c->flags |= COOP_SLOT_HELD_FREEZE;
            } else if (flags & (COOP_HIT_LATCH | COOP_HIT_UNLATCH)) {
                c->flags |= COOP_SLOT_HELD_LATCH;
            }
        } else if (flags & COOP_HIT_KILLED) {
            DieHere(&gSpriteData[i], c);
        }
        /* A boss isn't held otherwise: its parts move as one, and the authority's next
         * frame has the hit soon enough. */
    }
}

/* Extrapolates one guest sprite slot forward by `lead` frames (#12, noinline to keep
 * ApplySnapshot's LAN hot loop lean for Kraid's frame budget). */
static boolu32 __attribute__((noinline)) ExtrapolateSlot(struct SpriteData* s, const struct SpriteData* a,
    struct CoopSlot* c, const struct CoopSnapshot* snap, u32 slot, u32 lead,
    boolu32 hadSame, u16 prevDrawnX, u16 prevDrawnY, s32* outBossDx, s32* outBossDy) {
    if (hadSame && c->snapSeq != 0 && snap->seq > c->snapSeq && snap->seq - c->snapSeq <= 8) {
        u32 dt = snap->seq - c->snapSeq;
        s32 dx = (s32) a->xPosition - (s32) c->snapX;
        s32 dy = (s32) a->yPosition - (s32) c->snapY;
        if (dx >= -256 && dx <= 256 && dy >= -256 && dy <= 256) {
            if (dt == 1) {
                c->vx = (s16) (dx << 4);
                c->vy = (s16) (dy << 4);
            } else if (dt == 2) {
                c->vx = (s16) (dx << 3);
                c->vy = (s16) (dy << 3);
            } else if (dt == 4) {
                c->vx = (s16) (dx << 2);
                c->vy = (s16) (dy << 2);
            } else {
                c->vx = (s16) ((dx << 4) / (s32) dt);
                c->vy = (s16) ((dy << 4) / (s32) dt);
            }
        } else {
            c->vx = c->vy = 0;
        }
    } else if (!hadSame) {
        c->vx = c->vy = 0;
    }
    c->snapSeq = snap->seq;
    c->snapX = a->xPosition;
    c->snapY = a->yPosition;

    if (CanExtrapolate(snap->sprite, slot) && s->freezeTimer == 0 &&
        !(s->properties & SP_DESTROYED) && s->health != 0) {
        s32 exX = (s32) a->xPosition + (((s32) c->vx * (s32) lead) >> 4);
        s32 exY = (s32) a->yPosition + (((s32) c->vy * (s32) lead) >> 4);
        if (hadSame) {
            s32 errX = (s32) prevDrawnX - exX;
            s32 errY = (s32) prevDrawnY - exY;
            if (errX >= -256 && errX <= 256 && errY >= -256 && errY <= 256) {
                c->easeX = (s16) ((errX * 5) >> 3);
                c->easeY = (s16) ((errY * 5) >> 3);
            } else {
                c->easeX = c->easeY = 0;
            }
        }
        exX += c->easeX;
        exY += c->easeY;
        if (exX < 0) exX = 0;
        if (exX > 0xFFFF) exX = 0xFFFF;
        if (exY < 0) exY = 0;
        if (exY > 0xFFFF) exY = 0xFFFF;
        s->xPosition = (u16) exX;
        s->yPosition = (u16) exY;
        if (!(s->properties & SP_SECONDARY_SPRITE) && CoopBossId(s->spriteId)) {
            *outBossDx = exX - (s32) a->xPosition;
            *outBossDy = exY - (s32) a->yPosition;
            return TRUE;
        }
    } else {
        c->easeX = c->easeY = 0;
    }
    return FALSE;
}

/* Guest: takes the authority's sprites into the shared slots, moving them forward by
 * enemyLead frames when online (#12, SOTN Co-op D226 option B) so moving enemies and bosses
 * sit near where they are now and guest shots register where they look. */
static void ApplySnapshot(const struct CoopSnapshot* snap) {
    struct SpriteData* s;
    const struct SpriteData* a;
    struct CoopSlot* c;
    u32 i;
    boolu32 theirs, mine, caughtUp;
    u8 standing, ignore;
    u16 samusBits, theirBits, heldX, heldY;
    boolu32 onUs;
    u32 lead = gCoopLink.enemyLead;
    s32 bossShiftX = 0, bossShiftY = 0;
    boolu32 haveBossShift = FALSE;

    if (lead > 8) {
        lead = 8;
    }
    /* SpriteUpdate runs +1 frame right after CoopFrame, so extrapolate (lead - 1) frames. */
    if (lead > 0) {
        lead--;
    }

    EXT16(COOP_EXT_HEADER + COOP_EXT_H_FREE) = 1;
    for (i = 0; i < COOP_SPRITES; i++) {
        u16 prevDrawnX = 0, prevDrawnY = 0;
        boolu32 hadSame = FALSE;
        s = &gSpriteData[i];
        a = &snap->sprite[i];
        c = &gCoopState.slot[i];
        theirs = (snap->mask >> i) & 1 && Shared(snap->sprite, i);
        mine = (s->status & SPRITE_STATUS_EXISTS) && !Shared(gSpriteData, i);
        if (mine) {
            continue; /* our own sprite: never overwritten (theirs, if any, isn't shown) */
        }
        if (c->flags & COOP_SLOT_DYING) {
            if (c->hold != 0) {
                continue; /* its death is running here */
            }
            c->flags &= ~COOP_SLOT_DYING;
        }
        /* Only trigger DieHere when the authority's sprite actually died (SP_DESTROYED), not
         * when a part starts at 0 HP before waking up (Mother Brain's eye inside her glass, #15). */
        if (theirs && CoopBossSlot(snap->sprite, i) && (a->properties & SP_DESTROYED) &&
            (s->status & SPRITE_STATUS_EXISTS) && s->spriteId == a->spriteId && Kind(s) == Kind(a) && s->health != 0 &&
            !(s->properties & SP_DESTROYED)) {
            DieHere(s, c); /* it died there: it dies here, its own way */
            continue;
        }
        if (c->hold != 0) {
            /* We hit this one: keep our version until the authority has the hit too. */
            caughtUp = !theirs || !SameSprite(a, c->id, c->flags & COOP_SLOT_SECONDARY) || (a->properties & SP_DESTROYED) ||
                       ((c->flags & COOP_SLOT_HELD_FREEZE)  ? a->freezeTimer != 0
                        : (c->flags & COOP_SLOT_HELD_LATCH) ? CoopLatched(a) == CoopLatched(s)
                                                            : a->health <= c->heldHealth);
            if (!caughtUp) {
                continue;
            }
            c->hold = 0;
            c->flags &= ~(COOP_SLOT_HELD_FREEZE | COOP_SLOT_HELD_LATCH);
        }
        if (!theirs) {
            if (s->status & SPRITE_STATUS_EXISTS) {
                if (s->standingOnSprite != SAMUS_STANDING_ON_SPRITE_OFF && gSamusData.standingStatus == STANDING_ENEMY) {
                    gSamusData.standingStatus = STANDING_MIDAIR;
                }
                s->status = 0;
            }
            if (lead > 0) {
                c->snapSeq = 0;
            }
            continue;
        }
        /* Keep what is about our own Samus and screen: standing on it, recently hurt by it, seen
         * (the game touches her only with sprites on screen: ours, not the authority's), and
         * where it is while it holds her. */
        onUs = CoopLatchedOnGuest(a) && CoopLatched(s);
        heldX = s->xPosition;
        heldY = s->yPosition;
        if ((s->status & SPRITE_STATUS_EXISTS) && SameSprite(s, a->spriteId, Kind(a))) {
            standing = s->standingOnSprite;
            ignore = s->ignoreSamusCollisionTimer;
            samusBits = s->status & OUR_STATUS;
            theirBits = 0;
            if (lead > 0) {
                prevDrawnX = s->xPosition;
                prevDrawnY = s->yPosition;
                hadSame = TRUE;
            }
        } else {
            standing = SAMUS_STANDING_ON_SPRITE_OFF;
            ignore = 0;
            samusBits = 0;
            theirBits = SPRITE_STATUS_ONSCREEN; /* new here: theirs until the game checks ours */
        }
        if (a->pOam != 0 && !COOP_ROM_PTR(a->pOam)) {
            continue; /* refuse untrusted non-ROM OAM pointer (#23) */
        }
        CoopCopy32(s, a, sizeof(*s));
        s->standingOnSprite = standing;
        s->ignoreSamusCollisionTimer = ignore;
        s->status = (s->status & (~OUR_STATUS | theirBits)) | samusBits;

        if (onUs) {
            s->xPosition = heldX;
            s->yPosition = heldY;
        } else if (lead > 0) {
            if (ExtrapolateSlot(s, a, c, snap, i, lead, hadSame, prevDrawnX, prevDrawnY, &bossShiftX, &bossShiftY)) {
                haveBossShift = TRUE;
            }
        }

        c->id = s->spriteId;
        c->flags = Kind(s) | COOP_SLOT_SCALED; /* the authority scaled it */
        if (CoopLatched(s) && !CoopLatchedOnGuest(s)) {
            c->flags |= COOP_SLOT_AIM_PARTNER; /* it holds them */
        }
    }
    EXT16(COOP_EXT_HEADER + COOP_EXT_H_FREE) = 0;
    for (i = 0; i < COOP_SPRITES; i++) {
        if (gCoopState.slot[i].flags & COOP_SLOT_DYING) {
            return; /* a death running here keeps its own boss state too */
        }
    }
    if (snap->flags & COOP_SNAP_BOSS) {
        CoopApplyBossState(&snap->boss);
        if (haveBossShift) {
            s32 sx = (s32) gSubSpriteData1.xPosition + bossShiftX;
            s32 sy = (s32) gSubSpriteData1.yPosition + bossShiftY;
            if (sx >= 0 && sx <= 0xFFFF) gSubSpriteData1.xPosition = (u16) sx;
            if (sy >= 0 && sy <= 0xFFFF) gSubSpriteData1.yPosition = (u16) sy;
        }
    }
}

/* Authority or alone, with a partner linked: new enemies get the "Enemy health" setting. */
static void ScaleNewEnemies(u32 percent) {
    struct SpriteData* s;
    struct CoopSlot* c;
    u32 i, health;

    for (i = 0; i < COOP_SPRITES; i++) {
        s = &gSpriteData[i];
        c = &gCoopState.slot[i];
        if (c->id == COOP_SLOT_NONE || (c->flags & (COOP_SLOT_SCALED | COOP_SLOT_SECONDARY))) {
            continue;
        }
        if (CoopBossSlot(gSpriteData, i)) {
            continue; /* bosses are scaled by the stats table (bosses.c) */
        }
        if (s->pose == SPRITE_POSE_UNINITIALIZED) {
            continue; /* its health is set when it first runs */
        }
        c->flags |= COOP_SLOT_SCALED;
        if (percent == 100 || IsDrop(s->spriteId) || s->health == 0) {
            continue;
        }
        health = s->health * percent / 100;
        if (health > 0xFFFF) {
            health = 0xFFFF;
        }
        if (health == 0) {
            health = 1;
        }
        s->health = health;
        c->health = health;
    }
}

void CoopEnemiesFrame(void) {
    struct CoopLink* l = &gCoopLink;
    const struct CoopSnapshot* snap = &l->snapshot;
    u32 role = l->role;

    if (gSubGameMode1 != SUB_GAME_MODE_PLAYING) {
        return;
    }
    if (role != gCoopState.lastRole) {
        gCoopState.lastRole = role;
        gCoopState.snapshotSeq = snap->seq; /* only snapshots sent from now on */
    }
    if (role == COOP_ROLE_GUEST) {
        CoopFreeBegin();
        ReportHits();
        CoopFreeEnd();
        if (snap->seq != gCoopState.snapshotSeq && snap->area == gCurrentArea && snap->room == gCurrentRoom &&
            snap->spriteset == gSpriteset) {
            gCoopState.snapshotSeq = snap->seq;
            ApplySnapshot(snap);
        }
    }
    CoopFreeBegin();
    Remember();
    if (role != COOP_ROLE_GUEST) {
        ScaleNewEnemies(l->enemyHealth);
    }
    CoopFreeEnd();
    CoopLatchFrame();
}

/* Authority: the partner's hit, if the sprite is still the one they hit. */
void CoopApplyHit(const u8* arg) {
    struct SpriteData* s;
    u32 slot = arg[0], flags = arg[4], damage = arg[2] | (arg[3] << 8);

    if (slot >= COOP_SPRITES || arg[5] != gCurrentArea || arg[6] != gCurrentRoom) {
        return;
    }
    s = &gSpriteData[slot];
    if (!(s->status & SPRITE_STATUS_EXISTS) ||
        !SameSprite(s, arg[1], flags & COOP_HIT_SECONDARY ? COOP_SLOT_SECONDARY : 0)) {
        return;
    }
    if (flags & COOP_HIT_TAKEN) {
        if (IsDrop(s->spriteId)) {
            s->status = 0;
        }
        return;
    }
    if ((s->properties & SP_DESTROYED) || s->pose == SPRITE_POSE_DESTROYED || s->health == 0) {
        return; /* already dying here */
    }
    if (flags & (COOP_HIT_LATCH | COOP_HIT_UNLATCH)) {
        CoopLatchApply(s, &gCoopState.slot[slot], flags);
        return;
    }
    if (CoopLatched(s)) {
        return; /* it ignores shots while it holds someone */
    }
    if (CoopBossSlot(gSpriteData, slot)) {
        CoopApplyBossHit(s, damage, flags & COOP_HIT_KILLED);
        gCoopState.slot[slot].health = s->health;
        return;
    }
    if (flags & COOP_HIT_KILLED && damage < s->health) {
        damage = s->health;
    }
    if (flags & COOP_HIT_FROZEN) {
        if (damage != 0 && s->health > damage) {
            ProjectileIceBeamDealDamage(s, damage);
        } else if (damage != 0) {
            ProjectileDealDamage(s, damage);
        }
        if (s->health != 0 && !(s->properties & SP_DESTROYED)) {
            ProjectileFreezeSprite(s, SPRITE_FREEZE_TIMER);
        }
    } else if (damage != 0) {
        ProjectileDealDamage(s, damage);
    }
    gCoopState.slot[slot].health = s->health; /* ours to report from here, if we're ever the guest */
}
