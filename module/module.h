/* What the module's files share. Not part of the mailbox: the host never sees this. */
#ifndef MODULE_H
#define MODULE_H

#include "coop.h"

/* The game was built by agbcc, which pads every struct to a multiple of 4 bytes; GCC
 * doesn't. A struct of only u8s (struct Door: 9 bytes) is 12 in the game's tables, so we
 * step through such tables by the game's stride. Test `struct sizes` checks each one we
 * use against the game's own object sizes. */
#define COOP_DOOR_STRIDE 12
/* Safe ROM pointer check for wire-supplied OAM/graphics pointers (#23): past GBA header, even-aligned. */
#define COOP_ROM_PTR(p) (((u32)(p)) >= 0x08000200 && ((u32)(p)) < 0x0A000000 && !(((u32)(p)) & 1))
/* Word copy inside the 0-wait-state FAST window (avoids retail ROM memcpy wait states). */
static void CoopCopy32(void* dst, const void* src, u32 bytes) {
    u32* d = (u32*) dst;
    const u32* s = (const u32*) src;
    u32 n = bytes >> 2;
    while (n--) {
        *d++ = *s++;
    }
}

/* The module's own RAM (module.ld): after the mailbox, at the end of EWRAM. */
/* What enemies.c remembers of each sprite slot between frames. */
struct CoopSlot {
    u16 health;   /* as the slot was left, to see what this frame did to it */
    u8 id;        /* the sprite in it then (COOP_SLOT_NONE: nothing shared) */
    u8 flags;     /* COOP_SLOT_* */
    u8 freeze;    /* freezeTimer then */
    u8 hold;      /* frames left to keep our own version, after we hit it */
    u16 heldHealth;
    /* #12: guest enemy extrapolation state (per-slot velocity & ease-out, in COOP_EXT_RAM). */
    u32 snapSeq;
    u16 snapX;
    u16 snapY;
    s16 vx;       /* sub-pixels per frame << 4 */
    s16 vy;
    s16 easeX;
    s16 easeY;
};
#define COOP_SLOT_NONE 0xFF
#define COOP_SLOT_SECONDARY (1 << 0)
#define COOP_SLOT_SCALED (1 << 1) /* enemy health applied (or came from the authority) */
#define COOP_SLOT_DYING (1 << 2)  /* a boss or part dying here on its own (enemies.c DieHere) */
#define COOP_SLOT_AIM_PARTNER (1 << 3) /* the enemy here goes for the partner's Samus (aim.c) */
#define COOP_SLOT_HELD_FREEZE (1 << 4) /* held waiting for the authority to freeze it */
#define COOP_SLOT_LATCHED (1 << 5)     /* a Metroid, as the slot was left: holding on to a Samus (latch.c) */
#define COOP_SLOT_HELD_LATCH (1 << 6)  /* held waiting for the authority's to take hold, or let go */

/* Sprite AIs bosses.c wraps (gCoopAIHooked), and stats-table windows it scales. */
#define COOP_AI_HOOKS 67
#define COOP_SHARED_IDS 97 /* enemies.c's gCoopSharedIds: regular enemies and drops */
/* Shared primary sprites: regular enemies and drops. Not statues, items, stations,
 * elevators, gates, event triggers or scenery. */
#define COOP_SHARED_LIST(X, a) \
    X(PSPRITE_ZOOMER_YELLOW, a) X(PSPRITE_ZOOMER_RED, a) X(PSPRITE_ZEELA, a) X(PSPRITE_ZEELA_RED, a) \
    X(PSPRITE_RIPPER_BROWN, a) X(PSPRITE_RIPPER_PURPLE, a) X(PSPRITE_ZEB, a) X(PSPRITE_ZEB_BLUE, a) \
    X(PSPRITE_LARGE_ENERGY_DROP, a) X(PSPRITE_SMALL_ENERGY_DROP, a) X(PSPRITE_MISSILE_DROP, a) \
    X(PSPRITE_SUPER_MISSILE_DROP, a) X(PSPRITE_POWER_BOMB_DROP, a) X(PSPRITE_MULTIPLE_LARGE_ENERGY, a) \
    X(PSPRITE_SKREE_GREEN, a) X(PSPRITE_SKREE_BLUE, a) X(PSPRITE_SOVA_PURPLE, a) X(PSPRITE_SOVA_ORANGE, a) \
    X(PSPRITE_MULTIVIOLA, a) X(PSPRITE_GERUTA_RED, a) X(PSPRITE_GERUTA_GREEN, a) X(PSPRITE_SQUEEPT, a) \
    X(PSPRITE_DRAGON, a) X(PSPRITE_REO_GREEN_WINGS, a) X(PSPRITE_REO_PURPLE_WINGS, a) X(PSPRITE_SKULTERA, a) \
    X(PSPRITE_DESSGEEGA, a) X(PSPRITE_DESSGEEGA_AFTER_LONG_BEAM, a) X(PSPRITE_WAVER, a) X(PSPRITE_MELLOW, a) \
    X(PSPRITE_HIVE, a) X(PSPRITE_SPACE_PIRATE, a) X(PSPRITE_SPACE_PIRATE2, a) X(PSPRITE_GAMET_BLUE_SINGLE, a) \
    X(PSPRITE_GAMET_RED_SINGLE, a) X(PSPRITE_ZEBBO_GREEN, a) X(PSPRITE_ZEBBO_YELLOW, a) \
    X(PSPRITE_PARASITE_MULTIPLE, a) X(PSPRITE_PARASITE, a) X(PSPRITE_RINKA_ORANGE, a) X(PSPRITE_RINKA_GREEN, a) \
    X(PSPRITE_POLYP, a) X(PSPRITE_VIOLA_BLUE, a) X(PSPRITE_VIOLA_ORANGE, a) X(PSPRITE_GERON_NORFAIR, a) \
    X(PSPRITE_HOLTZ, a) X(PSPRITE_RIPPERII, a) X(PSPRITE_MELLA, a) X(PSPRITE_ATOMIC, a) X(PSPRITE_SIDEHOPPER, a) \
    X(PSPRITE_GEEGA, a) X(PSPRITE_GEEGA_WHITE, a) X(PSPRITE_MELLOW_SWARM, a) \
    X(PSPRITE_MELLOW_SWARM_HEALTH_BASED, a) X(PSPRITE_GERON_BRINSTAR_ROOM_15, a) \
    X(PSPRITE_GERON_BRINSTAR_ROOM_1C, a) X(PSPRITE_GERON_VARIA1, a) X(PSPRITE_GERON_VARIA2, a) \
    X(PSPRITE_GERON_VARIA3, a) X(PSPRITE_BARISTUTE, a) X(PSPRITE_GAMET_BLUE_LEADER, a) \
    X(PSPRITE_GAMET_BLUE_FOLLOWER, a) X(PSPRITE_GEEGA_LEADER, a) X(PSPRITE_GEEGA_FOLLOWER, a) \
    X(PSPRITE_ZEBBO_GREEN_LEADER, a) X(PSPRITE_ZEBBO_GREEN_FOLLOWER, a) X(PSPRITE_BARISTUTE_KRAID_UPPER, a) \
    X(PSPRITE_BARISTUTE_KRAID_LOWER, a) X(PSPRITE_WORKER_ROBOT, a) \
    /* D57, D58: Tourian's, Chozodia's waiting pirates, the eye doors, the Imago larvae and the tangle
     * vines (harness/tests/more_enemies.ts; the last two move by gSubSpriteData: bosses.c CoopSubSpritesHere) */ \
    X(PSPRITE_METROID, a) X(PSPRITE_FROZEN_METROID, a) X(PSPRITE_SPACE_PIRATE_WAITING1, a) X(PSPRITE_SPACE_PIRATE_WAITING2, a) \
    X(PSPRITE_SPACE_PIRATE_WAITING3, a) X(PSPRITE_IMAGO_LARVA_RIGHT_SIDE, a) X(PSPRITE_GADORA_KRAID, a) \
    X(PSPRITE_GADORA_RIDLEY, a) X(PSPRITE_CANNON, a) X(PSPRITE_CANNON2, a) X(PSPRITE_CANNON3, a) \
    X(PSPRITE_RINKA_MOTHER_BRAIN, a) X(PSPRITE_RINKA_MOTHER_BRAIN2, a) X(PSPRITE_RINKA_MOTHER_BRAIN3, a) \
    X(PSPRITE_RINKA_MOTHER_BRAIN4, a) X(PSPRITE_RINKA_MOTHER_BRAIN5, a) X(PSPRITE_RINKA_MOTHER_BRAIN6, a) \
    X(PSPRITE_IMAGO_LARVA_RIGHT, a) X(PSPRITE_IMAGO_LARVA_LEFT, a) X(PSPRITE_TANGLE_VINE_TALL, a) \
    X(PSPRITE_TANGLE_VINE_MEDIUM, a) X(PSPRITE_TANGLE_VINE_CURVED, a) X(PSPRITE_TANGLE_VINE_SHORT, a) \
    X(PSPRITE_TANGLE_VINE_RED_GARUTA, a) X(PSPRITE_TANGLE_VINE_GERUTA, a) X(PSPRITE_TANGLE_VINE_LARVA_RIGHT, a) \
    X(PSPRITE_TANGLE_VINE_LARVA_LEFT, a) \
    /* D64: the black Space Pirates (Chozodia, after the Ruins Test) */ \
    X(PSPRITE_BLACK_SPACE_PIRATE, a)
/* Bosses (bosses.c), Mother Brain's barriers included. */
#define COOP_BOSS_LIST(X, a) \
    X(PSPRITE_KRAID, a) X(PSPRITE_RIDLEY, a) X(PSPRITE_MOTHER_BRAIN, a) X(PSPRITE_MECHA_RIDLEY, a) \
    X(PSPRITE_IMAGO, a) X(PSPRITE_IMAGO_COCOON, a) X(PSPRITE_DEOREM_FIRST_LOCATION, a) \
    X(PSPRITE_DEOREM_SECOND_LOCATION, a) X(PSPRITE_ACID_WORM, a) X(PSPRITE_ZEBETITE_ONE_AND_THREE, a) \
    X(PSPRITE_ZEBETITE_TWO_AND_FOUR, a) X(PSPRITE_RUINS_TEST, a)
/* Bitmaps of the lists, by sprite id: one ROM read where a list search was (the enemy sync
 * asks for every slot, every frame). */
#define COOP_ID_IN(bits, id) (((bits)[((id) & 0xFF) >> 3] >> ((id) & 7)) & 1)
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
    /* power_bomb.c */
    u8 powerBombs;        /* our blasts started (CoopSamus.powerBombs) */
    u8 ownBlast;          /* ours was playing last frame */
    u8 partnerPowerBombs; /* the partner's count, as last seen */
    u8 mapBlink;          /* map_partner.c: the partner's icon's own blink, on another area's map */
    u16 partnerBlasts;    /* the partner's blasts played here (tests) */
    /* bosses.c */
    u8 kraidRow;          /* Kraid's body palette row as last set here (a guest's: KraidBody) */
    u8 ruinsPlaced;       /* our Samus is set in place for the Ruins Test's suit (bosses.c) */
    u16 kraidBodies;      /* times a guest recoloured Kraid's body for the authority's hits (tests) */
    /* revive.c: down, held, at the Game Over screen (D63) */
    u8 downScreen;        /* our Game Over is a held death's: the partner fights on */
    u8 leaveDownScreen;   /* back to play: the in-game loop starts over next frame */
    u8 reviveAfterLoad;   /* then up beside the partner, once the room has loaded */
    u8 heldFrames;        /* frames fallen and held, before the Game Over screen */
    u16 downScreens;      /* times (tests) */
    /* rando.c: an item the randomizer swapped, whose banner is still to come (D66) */
    u8 bannerFrom;        /* the message the game's banner will have */
    u8 bannerTo;          /* the one it gets */
    u16 bannerTimer;      /* frames left to wait for it */
    u16 randoSwaps;       /* items swapped (tests) */
    /* zero-suit / Chozodia (#16, D69) */
    u8 pendingAbilities[4]; /* abilities held back while SUIT_SUITLESS, applied once suit returns */
    u8 hasPendingAbilities;
    u8 padZero;
    u16 alarmSyncs;         /* times Chozodia's alarm was taken from the partner (tests) */
    /* sounds.c (#22, D71) */
    u8 lastPartnerSfxSeq;
    u8 partnerSfxSynced;
    u16 partnerSoundsPlayed; /* partner SFX played in this game (tests) */
    u8 partnerSfxVol[9];     /* desired distance volume (0x14..0x2C) per track, 0 = local */
    u8 padSfxState[3];
    const u8* partnerSfxHdr[9];
};
extern struct CoopState gCoopState;

/* rando.c (D66): the randomizer's table, in the randomized ROM's free tail, and its items
 * (as MZMR numbers them: tanks 2-5, abilities 6-19). */
#define COOP_RANDO_TABLE 0x087FF000
#define COOP_RANDO_MAGIC0 0x434D5A4D /* "MZMC" */
#define COOP_RANDO_MAGIC1 0x52504F4F /* "OOPR" */
#define COOP_RANDO_VERSION 2
#define COOP_RANDO_MAX 32
struct CoopRandoEntry {
    u8 area;
    u8 room;
    u8 from; /* the item the game has here */
    u8 to;   /* the item it gives instead */
};
struct CoopRandoTable {
    u32 magic[2];
    u16 version;
    u16 count;
    u8 startBeams; /* BBF_* starting abilities (#28) */
    u8 startSuit;  /* SMF_* starting abilities (#28) */
    u16 reserved;
    struct CoopRandoEntry entries[COOP_RANDO_MAX];
};
enum CoopRandoItem {
    RANDO_NONE = 1, RANDO_ENERGY, RANDO_MISSILE, RANDO_SUPER, RANDO_POWER,
    RANDO_LONG, RANDO_CHARGE, RANDO_ICE, RANDO_WAVE, RANDO_PLASMA, RANDO_BOMB,
    RANDO_VARIA, RANDO_GRAVITY, RANDO_MORPH, RANDO_SPEED, RANDO_HI, RANDO_SCREW, RANDO_SPACE, RANDO_GRIP,
    RANDO_ITEMS
};
boolu32 CoopRandoAI(u32 key, void (*ai)(void));
/* item_taken.c (#49): the current ability sprite, owned already, sent to its "taken" pose */
void CoopItemTaken(void);
void CoopRandoFrame(void);

void CoopGameOverFrame(void);
boolu32 CoopLeaveDownScreen(void);

void CoopPowerBombWrite(struct CoopSamus* s);
void CoopPowerBombFrame(void);

/* coop.c */
boolu32 CoopEmit(u32 type, u32 a0, u32 a1, u32 a2, u32 a3, u32 a4, u32 a5, u32 a6);

/* partner.c */
void CoopDrawPartner(void);
boolu32 CoopDoorFade(void);
boolu32 CoopDrawingPartner(void);
void CoopRecolorSelf(void);

/* partner_body.c */
void CoopPartnerBodyReset(void);
void CoopPartnerBodyFrame(void);
boolu32 CoopPartnerBodyVisual(const struct SamusPhysics** outPh, const u16** outPal,
                              u16* outPalSize, u8* outOnTop, u16* outX, u16* outY);

/* shots.c */
void CoopWriteShots(struct CoopSamus* s);
void CoopDrawPartnerShots(void);
u32 CoopBeamLook(void);

/* sounds.c */
void CoopSoundsCapture(void);
void CoopSoundsPlay(void);
void CoopSoundsFrame(void);

/* progress.c */
void CoopProgressReset(void);
void CoopProgressReport(void);
void CoopGrantAbilities(const u8* arg);
void CoopAddItem(const u8* arg);

/* enemies.c */
void CoopEnemiesReset(void);
void CoopEnemiesFrame(void);
boolu32 CoopLatched(const struct SpriteData* s);
boolu32 CoopLatchedOnGuest(const struct SpriteData* a);
boolu32 CoopLatchTouch(struct CoopSlot* c);
void CoopLatchMark(const struct CoopSlot* c);
void CoopLatchPartnerGone(struct CoopSlot* c);
void CoopLatchApply(struct SpriteData* s, struct CoopSlot* c, u32 flags);
void CoopLatchFrame(void);
void CoopOnPartnerScreen(void);
void CoopApplyHit(const u8* arg);

/* bosses.c */
boolu32 CoopBossId(u32 id);
boolu32 CoopBossSlot(const struct SpriteData* all, u32 n);
boolu32 CoopBossHere(void);
boolu32 CoopSubSpritesHere(void);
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
void CoopLockedRoomFrame(void);
void CoopNeverReform(const u8* arg);

/* aim.c */
void CoopEnemyAI(void);
/* bosses.c */
u32 CoopCurrentSlot(void); /* gCurrentSprite's slot in gSpriteData */
extern const u8 gCoopSharedIds[COOP_SHARED_IDS];
extern const u8 gCoopSharedBits[32];
extern const u8 gCoopBossBits[32];

/* escape.c */
void CoopEscapeReset(void);
u32 CoopEscapeState(void);
void CoopEscapeCommand(const u8* arg);
void CoopShipAI(u32 primary);
u32 CoopAboardFlag(void);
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
