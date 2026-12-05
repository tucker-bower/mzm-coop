/* What the module's files share. Not part of the mailbox: the host never sees this. */
#ifndef MODULE_H
#define MODULE_H

#include "coop.h"

/* The game was built by agbcc, which pads every struct to a multiple of 4 bytes; GCC
 * doesn't. A struct of only u8s (struct Door: 9 bytes) is 12 in the game's tables, so we
 * step through such tables by the game's stride. Test `struct sizes` checks each one we
 * use against the game's own object sizes. */
#define COOP_DOOR_STRIDE 12

/* The module's own RAM (module.ld): after the mailbox, at the end of EWRAM. */
/* What enemies.c remembers of each sprite slot between frames. */
struct CoopSlot {
    u16 health;   /* as the slot was left, to see what this frame did to it */
    u8 id;        /* the sprite in it then (COOP_SLOT_NONE: nothing shared) */
    u8 flags;     /* COOP_SLOT_* */
    u8 freeze;    /* freezeTimer then */
    u8 hold;      /* frames left to keep our own version, after we hit it */
    u16 heldHealth;
};
#define COOP_SLOT_NONE 0xFF
#define COOP_SLOT_SECONDARY (1 << 0)
#define COOP_SLOT_SCALED (1 << 1) /* enemy health applied (or came from the authority) */

/* What bosses.c remembers of each slot holding a boss or a part of one. */
struct CoopBoss {
    u16 health; /* as the frame left it, less what the partner's hits took since */
    u8 id;      /* COOP_SLOT_NONE: no boss here */
    u8 kind;    /* COOP_BOSS_SECONDARY or 0 */
};

struct CoopState {
    u32 magic;
    u8 reported[8];   /* entries of each area's collected list already sent as COOP_EV_ITEM */
    u8 abilities[4];  /* beams, beamsOn, suit, suitOn as last sent */
    u8 abilitiesSent; /* abilities[] holds what was sent */
    u8 lastRole;
    u8 pad[2];
    u32 snapshotSeq;  /* the last snapshot applied */
    struct CoopSlot slot[COOP_SPRITES];
    struct CoopBoss boss[COOP_SPRITES];
};
extern struct CoopState gCoopState;

/* coop.c */
boolu32 CoopEmit(u32 type, u32 a0, u32 a1, u32 a2, u32 a3, u32 a4, u32 a5, u32 a6);

/* partner.c */
void CoopDrawPartner(void);
void CoopRecolorSelf(void);

/* shots.c */
void CoopWriteShots(struct CoopSamus* s);
void CoopDrawPartnerShots(void);

/* progress.c */
void CoopProgressReset(void);
void CoopProgressReport(void);
void CoopGrantAbilities(const u8* arg);
void CoopAddItem(const u8* arg);

/* enemies.c */
void CoopEnemiesReset(void);
void CoopEnemiesFrame(void);
void CoopApplyHit(const u8* arg);

/* bosses.c */
void CoopBossesReset(void);
void CoopBossesFrame(void);
void CoopApplyBossHit(const u8* arg);
boolu32 CoopBossHere(void);

/* world.c */
void CoopWarp(const u8* arg);

#endif
