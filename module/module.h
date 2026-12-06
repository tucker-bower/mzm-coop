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
#define COOP_SLOT_DYING (1 << 2)  /* a boss or part dying here on its own (enemies.c DieHere) */

/* Sprite AIs bosses.c wraps (gCoopAIHooked), and stats-table windows it scales. */
#define COOP_AI_HOOKS 38
#define COOP_AI_SECONDARY 0x100
#define COOP_HP_WINDOWS 13
struct CoopHpWindow {
    u8 secondary; /* in sSecondarySpriteStats, not sPrimarySpriteStats */
    u8 first;     /* the ids it covers */
    u8 last;
    u8 pad;
    u32 literal;  /* what the boss functions' pointer to the table becomes: rows, less first's offset */
    u16* rows;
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
    /* bosses.c */
    u32 seed;
    u16 bossPercent;    /* the health our stats rows hold now (0: not set yet) */
    u16 rngFrame16;     /* a guest's: the authority's frame counters for this frame */
    u8 rngFrame8;
    u8 rngFrom;         /* use them */
    u8 aimAtPartner;    /* this frame, bosses go for the partner's Samus */
    u8 target;          /* an authority's choice (as CoopBossState.target), or the snapshot's */
    u16 aggroTimer;
    u16 switches;       /* times the authority's boss switched target (tests) */
    u32 aimed;          /* boss AI runs that saw the partner's Samus (tests) */
    /* damage.c */
    u16 lastEnergy;
    u8 energyKnown;
    u8 damageRest;      /* hundredths of a point of damage carried over */
    /* revive.c */
    u8 revives;         /* times revived (tests) */
    u8 reviveMusic;     /* start the room's music once in play */
    u8 place;           /* put Samus at placeX, placeY once the room has loaded */
    /* save.c */
    u8 stationSaving;   /* a station's cursor was saving last frame */
    u16 placeX;
    u16 placeY;
    u16 jointSaves;     /* saves written at the partner's place (tests) */
    u16 pad5;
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
boolu32 CoopBossId(u32 id);
boolu32 CoopBossSlot(const struct SpriteData* all, u32 n);
boolu32 CoopBossHere(void);
void CoopBossesReset(void);
void CoopBossesFrame(void);
void CoopBossHealth(u32 percent);
void CoopApplyBossState(const struct CoopBossState* b);
void CoopApplyBossHit(struct SpriteData* s, u32 damage, boolu32 killed);

/* damage.c */
void CoopDamageFrame(void);

/* world.c */
void CoopWarp(const u8* arg);
u32 CoopRoomDoor(u32 area, u32 room);

/* save.c */
void CoopSaveFrame(void);
boolu32 CoopJointSave(void);

/* revive.c */
boolu32 CoopReviveFrame(void);
u32 CoopDeathFlags(void);
u32 CoopBossEvents(void);

#endif
