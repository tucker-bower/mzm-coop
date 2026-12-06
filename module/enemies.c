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

/* Shared primary sprites: regular enemies and drops (and bosses: bosses.c). Not statues,
 * items, stations, elevators, gates, event triggers or scenery. */
const u8 gCoopSharedIds[COOP_SHARED_IDS] = {
    PSPRITE_ZOOMER_YELLOW, PSPRITE_ZOOMER_RED, PSPRITE_ZEELA, PSPRITE_ZEELA_RED,
    PSPRITE_RIPPER_BROWN, PSPRITE_RIPPER_PURPLE, PSPRITE_ZEB, PSPRITE_ZEB_BLUE,
    PSPRITE_LARGE_ENERGY_DROP, PSPRITE_SMALL_ENERGY_DROP, PSPRITE_MISSILE_DROP,
    PSPRITE_SUPER_MISSILE_DROP, PSPRITE_POWER_BOMB_DROP, PSPRITE_MULTIPLE_LARGE_ENERGY,
    PSPRITE_SKREE_GREEN, PSPRITE_SKREE_BLUE, PSPRITE_SOVA_PURPLE, PSPRITE_SOVA_ORANGE,
    PSPRITE_MULTIVIOLA, PSPRITE_GERUTA_RED, PSPRITE_GERUTA_GREEN, PSPRITE_SQUEEPT,
    PSPRITE_DRAGON, PSPRITE_REO_GREEN_WINGS, PSPRITE_REO_PURPLE_WINGS, PSPRITE_SKULTERA,
    PSPRITE_DESSGEEGA, PSPRITE_DESSGEEGA_AFTER_LONG_BEAM, PSPRITE_WAVER, PSPRITE_MELLOW,
    PSPRITE_HIVE, PSPRITE_SPACE_PIRATE, PSPRITE_SPACE_PIRATE2, PSPRITE_GAMET_BLUE_SINGLE,
    PSPRITE_GAMET_RED_SINGLE, PSPRITE_ZEBBO_GREEN, PSPRITE_ZEBBO_YELLOW, PSPRITE_PARASITE_MULTIPLE,
    PSPRITE_PARASITE, PSPRITE_RINKA_ORANGE, PSPRITE_RINKA_GREEN, PSPRITE_POLYP, PSPRITE_VIOLA_BLUE,
    PSPRITE_VIOLA_ORANGE, PSPRITE_GERON_NORFAIR, PSPRITE_HOLTZ, PSPRITE_RIPPERII, PSPRITE_MELLA,
    PSPRITE_ATOMIC, PSPRITE_SIDEHOPPER, PSPRITE_GEEGA, PSPRITE_GEEGA_WHITE, PSPRITE_MELLOW_SWARM,
    PSPRITE_MELLOW_SWARM_HEALTH_BASED, PSPRITE_GERON_BRINSTAR_ROOM_15, PSPRITE_GERON_BRINSTAR_ROOM_1C,
    PSPRITE_GERON_VARIA1, PSPRITE_GERON_VARIA2, PSPRITE_GERON_VARIA3, PSPRITE_BARISTUTE,
    PSPRITE_GAMET_BLUE_LEADER, PSPRITE_GAMET_BLUE_FOLLOWER, PSPRITE_GEEGA_LEADER, PSPRITE_GEEGA_FOLLOWER,
    PSPRITE_ZEBBO_GREEN_LEADER, PSPRITE_ZEBBO_GREEN_FOLLOWER, PSPRITE_BARISTUTE_KRAID_UPPER,
    PSPRITE_BARISTUTE_KRAID_LOWER, PSPRITE_WORKER_ROBOT,
};

static boolu32 IsDrop(u32 id) {
    return id >= PSPRITE_LARGE_ENERGY_DROP && id <= PSPRITE_POWER_BOMB_DROP;
}

static boolu32 SharedId(u32 id) {
    u32 i;
    if (CoopBossId(id)) {
        return TRUE;
    }
    for (i = 0; i < COOP_SHARED_IDS; i++) {
        if (gCoopSharedIds[i] == id) {
            return TRUE;
        }
    }
    return FALSE;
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

void CoopEnemiesReset(void) {
    u32 i;
    for (i = 0; i < COOP_SPRITES; i++) {
        gCoopState.slot[i].id = COOP_SLOT_NONE;
        gCoopState.slot[i].flags = 0;
        gCoopState.slot[i].hold = 0;
    }
    gCoopState.snapshotSeq = 0;
}

/* Remembers each shared slot as this frame leaves it. */
static void Remember(void) {
    struct CoopSlot* c;
    const struct SpriteData* s;
    u32 i, mask = 0;

    for (i = 0; i < COOP_SPRITES; i++) {
        c = &gCoopState.slot[i];
        s = &gSpriteData[i];
        if (!Shared(gSpriteData, i)) {
            c->id = COOP_SLOT_NONE;
            c->flags = 0;
            continue;
        }
        mask |= 1 << i;
        if (c->id != s->spriteId || (c->flags & COOP_SLOT_SECONDARY) != Kind(s)) {
            c->flags = Kind(s); /* a new sprite here: not scaled yet */
        }
        c->id = s->spriteId;
        c->health = s->health;
        c->freeze = s->freezeTimer;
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
        same = (s->status & SPRITE_STATUS_EXISTS) && s->spriteId == c->id && Kind(s) == (c->flags & COOP_SLOT_SECONDARY);
        flags = c->flags & COOP_SLOT_SECONDARY ? COOP_HIT_SECONDARY : 0;
        damage = 0;
        if (same && s->health < c->health) {
            damage = c->health - s->health;
            if (s->health == 0 || (s->properties & SP_DESTROYED)) {
                flags |= COOP_HIT_KILLED;
            }
            if (s->freezeTimer > c->freeze) {
                flags |= COOP_HIT_FROZEN;
            }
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
        } else if (flags & COOP_HIT_KILLED) {
            DieHere(&gSpriteData[i], c);
        }
        /* A boss isn't held otherwise: its parts move as one, and the authority's next
         * frame has the hit soon enough. */
    }
}

/* Guest: takes the authority's sprites into the shared slots. */
static void ApplySnapshot(const struct CoopSnapshot* snap) {
    struct SpriteData* s;
    const struct SpriteData* a;
    struct CoopSlot* c;
    u32 i;
    boolu32 theirs, mine, caughtUp;
    u8 standing, ignore;
    u16 samusBits;

    for (i = 0; i < COOP_SPRITES; i++) {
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
        if (theirs && CoopBossSlot(snap->sprite, i) && (a->health == 0 || (a->properties & SP_DESTROYED)) &&
            (s->status & SPRITE_STATUS_EXISTS) && s->spriteId == a->spriteId && Kind(s) == Kind(a) && s->health != 0 &&
            !(s->properties & SP_DESTROYED)) {
            DieHere(s, c); /* it died there: it dies here, its own way */
            continue;
        }
        if (c->hold != 0) {
            /* We hit this one: keep our version until the authority has the hit too. */
            caughtUp = !theirs || a->spriteId != c->id || a->health <= c->heldHealth || (a->properties & SP_DESTROYED);
            if (!caughtUp) {
                continue;
            }
            c->hold = 0;
        }
        if (!theirs) {
            if (s->status & SPRITE_STATUS_EXISTS) {
                if (s->standingOnSprite != SAMUS_STANDING_ON_SPRITE_OFF && gSamusData.standingStatus == STANDING_ENEMY) {
                    gSamusData.standingStatus = STANDING_MIDAIR;
                }
                s->status = 0;
            }
            continue;
        }
        /* Keep what is about our own Samus: standing on it, recently hurt by it. */
        if ((s->status & SPRITE_STATUS_EXISTS) && s->spriteId == a->spriteId) {
            standing = s->standingOnSprite;
            ignore = s->ignoreSamusCollisionTimer;
            samusBits = s->status & (SPRITE_STATUS_SAMUS_COLLIDING | SPRITE_STATUS_SAMUS_ON_TOP);
        } else {
            standing = SAMUS_STANDING_ON_SPRITE_OFF;
            ignore = 0;
            samusBits = 0;
        }
        *s = *a;
        s->standingOnSprite = standing;
        s->ignoreSamusCollisionTimer = ignore;
        s->status = (s->status & ~(SPRITE_STATUS_SAMUS_COLLIDING | SPRITE_STATUS_SAMUS_ON_TOP)) | samusBits;
        c->id = s->spriteId;
        c->flags = Kind(s) | COOP_SLOT_SCALED; /* the authority scaled it */
    }
    for (i = 0; i < COOP_SPRITES; i++) {
        if (gCoopState.slot[i].flags & COOP_SLOT_DYING) {
            return; /* a death running here keeps its own boss state too */
        }
    }
    if (snap->flags & COOP_SNAP_BOSS) {
        CoopApplyBossState(&snap->boss);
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
        ReportHits();
        if (snap->seq != gCoopState.snapshotSeq && snap->area == gCurrentArea && snap->room == gCurrentRoom &&
            snap->spriteset == gSpriteset) {
            gCoopState.snapshotSeq = snap->seq;
            ApplySnapshot(snap);
        }
    }
    Remember();
    if (role != COOP_ROLE_GUEST) {
        ScaleNewEnemies(l->enemyHealth);
    }
}

/* Authority: the partner's hit, if the sprite is still the one they hit. */
void CoopApplyHit(const u8* arg) {
    struct SpriteData* s;
    u32 slot = arg[0], flags = arg[4], damage = arg[2] | (arg[3] << 8);

    if (slot >= COOP_SPRITES || arg[5] != gCurrentArea || arg[6] != gCurrentRoom) {
        return;
    }
    s = &gSpriteData[slot];
    if (!(s->status & SPRITE_STATUS_EXISTS) || s->spriteId != arg[1] ||
        !(s->properties & SP_SECONDARY_SPRITE) != !(flags & COOP_HIT_SECONDARY)) {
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
    if (CoopBossSlot(gSpriteData, slot)) {
        CoopApplyBossHit(s, damage, flags & COOP_HIT_KILLED);
        gCoopState.slot[slot].health = s->health;
        return;
    }
    if (flags & COOP_HIT_KILLED && damage < s->health) {
        damage = s->health;
    }
    if (flags & COOP_HIT_FROZEN && s->health > damage) {
        ProjectileIceBeamDealDamage(s, damage);
        ProjectileFreezeSprite(s, SPRITE_FREEZE_TIMER);
    } else if (damage != 0) {
        ProjectileDealDamage(s, damage);
    }
    gCoopState.slot[slot].health = s->health; /* ours to report from here, if we're ever the guest */
}
