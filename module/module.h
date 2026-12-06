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
#define COOP_SLOT_AIM_PARTNER (1 << 3) /* the enemy here goes for the partner's Samus (aim.c) */

/* Sprite AIs bosses.c wraps (gCoopAIHooked), and stats-table windows it scales. */
#define COOP_AI_HOOKS 40
#define COOP_SHARED_IDS 69 /* enemies.c's gCoopSharedIds: regular enemies and drops */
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

/* The pause screen's data as the game lays it out. agbcc aligns every struct to 4 bytes and
 * GCC doesn't, so PAUSE_SCREEN_DATA's fields are elsewhere to us. These are read from the
 * game's own code (MapScreenHandler: the state is stored at +4, changingMinimapStage loaded
 * from +0xB4); harness/tests/go.ts checks them in a real game. */
#define COOP_PAUSE_OFF_STATE 0x4
#define COOP_PAUSE_OFF_CHANGING_MAP 0xB4
#define COOP_PAUSE_RUNNING 2 /* PauseScreenHandler's gSubGameModeStage that runs the screens */
#define COOP_PAUSE_OFF_ON_WORLD_MAP 0x11 /* (PauseScreenProcessOam's offsets, as above) */
#define COOP_PAUSE_OFF_SAMUS_ICON_FRAME (0x3F8 + 9) /* samusIconOam[0].currentAnimationFrame */
/* The partner on the map (map_partner.c): Samus's head, in the last hardware sprite, tinted. */
#define COOP_MAP_ICON_SLOT 127
#define COOP_MAP_ICON_TILE 0x2FA
#define COOP_MAP_ICON_PALETTE 6
#define COOP_MAP_PARTNER_PALETTE 15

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
    u8 restartMusic;    /* once in play, the room's music if it isn't on: a door plays a new area's, our loads don't */
    u8 place;           /* put Samus at placeX, placeY once the room has loaded */
    /* save.c */
    u8 stationSaving;   /* a station's cursor was saving last frame */
    u8 saveRefilled;    /* this station save was filled at its start */
    u16 placeX;
    u16 placeY;
    u16 jointSaves;     /* saves written at the partner's place (tests) */
    /* world.c: the partner's last spot standing on the ground, in their room */
    u16 groundX;
    u16 groundY;
    u8 groundArea;
    u8 groundRoom;
    u8 groundKnown;
    u8 goPending;       /* L on the map: go to the partner once the map has closed */
    u16 goes;           /* times gone to the partner from the map (tests) */
    u16 blocks;         /* blocks set to the room authority's (COOP_CMD_BLOCK, tests) */
    u16 worldWords;     /* the partner's world words applied (COOP_CMD_WORLD, tests) */
    u16 minimapRedraws; /* times the HUD's minimap was redrawn for them (tests) */
    u8 minimapStale;    /* the partner explored this area: redraw the HUD's minimap */
    u8 hatchesStale;    /* the partner opened hatches in this area: open them here */
    u8 hatchesOpened;   /* hatches here opened for the partner (tests) */
    u8 partnerMapArea;  /* the partner's area + 1, on the pause map (0: not yet seen) */
    u8 partnerMapX;     /* their map tile */
    u8 partnerMapY;
    u16 mapIcons;       /* frames the partner's icon was drawn on the map (tests) */
    u16 neverReform;    /* the partner's never-reform blocks put in this game's lists (tests) */
    u16 blocksBrokenHere; /* of those, broken in the room Samus is in (tests) */
    u8 partnerEscape;   /* the partner's COOP_ESCAPE_* bits, as their host last sent (escape.c) */
    u8 escapeFailed;    /* waiting in the ship, the partner's escape failed: so did ours */
    u16 escapeSyncs;    /* times this game's escape timer took the partner's (tests) */
    u16 shipWaits;      /* frames a ship waited for the partner (tests) */
    u16 enemyAims;      /* enemy AI runs that went for the partner (aim.c, tests) */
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
void CoopTrackPartner(void);
boolu32 CoopGoTo(const struct CoopSamus* p);
void CoopMapFrame(void);
boolu32 CoopGoFrame(void);
void CoopSetBlock(const u8* arg);
void CoopWorldBits(const u8* arg);
void CoopWorldFrame(void);
void CoopNeverReform(const u8* arg);

/* partner_marker.c */
#define COOP_MARKER_ABOVE 48 /* pixels from the partner's feet to the marker's middle */
u32 CoopDrawPartnerMarker(u32 slot, s32 x, s32 y, u32 priority);

/* aim.c */
void CoopEnemyAI(void);
/* bosses.c */
u32 CoopCurrentSlot(void); /* gCurrentSprite's slot in gSpriteData */
extern const u8 gCoopSharedIds[COOP_SHARED_IDS];

/* escape.c */
u32 CoopEscapeState(void);
void CoopEscapeCommand(const u8* arg);
void CoopShipAI(u32 primary);
void CoopTrackPartnerMap(void);
void CoopMapPartnerDraw(void);
u32 CoopRoomDoor(u32 area, u32 room);

/* save.c */
void CoopSaveFrame(void);
boolu32 CoopJointSave(const u8* arg);

/* revive.c */
boolu32 CoopReviveFrame(void);
u32 CoopDeathFlags(void);
u32 CoopBossEvents(void);

#endif
