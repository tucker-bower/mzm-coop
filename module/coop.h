/* The co-op module's mailbox: the only place the game and the host meet (AGENTS.md).
 *
 * The game never touches the network, and the host never writes game state: it writes
 * this struct, and the module changes the game, at a safe point in the frame, with the
 * game's own side effects. The struct stays small and fixed (docs/DECISION_LOG.md D25):
 *   - self and partner: each player's presence, continuous, every frame.
 *   - toGame: commands from the host (grant abilities, add an item, ...).
 *   - toHost: events from the game (an item taken, abilities changed, ...).
 * A new feature adds a command or an event, not fields.
 *
 * The host finds the layout in the module's header at COOP_ROM_BASE, so offsets are
 * written once, here; web/src/link/mailbox.ts reads them from the ROM, and harness test
 * `mailbox layout` checks the two agree.
 */
#ifndef COOP_H
#define COOP_H

#include "types.h"
#include "structs/samus.h"
#include "structs/sprite.h"

#define COOP_MAGIC 0x4F435A4D /* "MZCO" */
#define COOP_VERSION 27
#define COOP_ROM_BASE 0x08C00000
/* The last 3.25 KB of EWRAM: nothing in the game touches it (docs/research.md, "Free
 * space"). The mailbox lives here; module .bss lives in COOP_EXT_RAM (#41). */
#define COOP_MAILBOX 0x0203F300
#define COOP_MAILBOX_MAX 0xD00

/* A suit colour recolours Samus's warm armour colours, and only those (the visor, greys
 * and outlines stay): the gold ramp by the low nibble, the red ramp by the high one.
 * 0 keeps, 1-5 swap the colour channels, 6 is silver. web/src/settings.ts names them. */

/* Shared enemies (docs/design/shared-enemies.md): what this game is to the room it's in. */
enum CoopRole {
    COOP_ROLE_ALONE,     /* no partner here: the game runs its own enemies */
    COOP_ROLE_AUTHORITY, /* the partner is here and sees our enemies */
    COOP_ROLE_GUEST,     /* the partner's enemies: take the snapshot, report our hits */
};

/* Option bits the host sets each frame. */
#define COOP_OPT_SHOW_PARTNER (1 << 0)
#define COOP_OPT_LINKED (1 << 1)       /* a partner heard lately: L on the map goes to them (world.c) */
#define COOP_OPT_SAVE_REFILL (1 << 2)  /* "Saving refills partner", with a partner linked: a station save fills both (save.c) */
#define COOP_OPT_PARTNER_SOUNDS (1 << 3) /* "Partner's sounds": play partner Samus SFX in shared rooms (sounds.c, #22) */
#define COOP_HERE_BOSS (1 << 0)        /* CoopLink.bossHere: a boss fight is on in this room */
#define COOP_HERE_SUB_SPRITES (1 << 1) /* shared sprites here are placed from gSubSpriteData (D58) */
#define COOP_SELF_BOSS (1 << 0)   /* a living boss is in this player's room (bosses.c) */
#define COOP_SELF_DYING (1 << 1)  /* Samus is dying, or dead: from her last hit to the Game Over (revive.c) */
#define COOP_SELF_FALLEN (1 << 2) /* her death has played out, and the host holds it (revive.c) */
#define COOP_SELF_ABOARD (1 << 3) /* inside the gunship, its hatch shut: the game hides her (escape.c, #55) */

/* What the host wants done with a death, at its end (CoopLink.deathHold, revive.c). */
enum CoopDeathHold {
    COOP_DEATH_GAME_OVER, /* the game's own Game Over */
    COOP_DEATH_HOLD,      /* stay down: the partner fights on */
    COOP_DEATH_REVIVE,    /* get up beside the partner */
};

/* Commands, host to game. arg[] by command: */
enum CoopCommand {
    COOP_CMD_NONE,
    COOP_CMD_SESSION,   /* a file just started: forget what was reported, report it all again */
    COOP_CMD_ABILITIES, /* beams, beamsOn, suit, suitOn: owned and switched on (OR'd in) */
    COOP_CMD_ITEM,      /* area, room, type, x, y, flags: an item the partner took (COOP_ITEM_*) */
    COOP_CMD_WARP,      /* area, room (0xFF: the door's), door (0xFF: the room's first), cutscene to play on the way (0: none) */
    COOP_CMD_HIT,       /* slot, spriteId, damage lo, damage hi, COOP_HIT_*, area, room: the partner's hit */
    COOP_CMD_SAVE,      /* refill (1: fill energy and ammo first): the partner saved: save this file at their place (the partner slot) (save.c) */
    COOP_CMD_BLOCK,     /* x, y, bg1 lo, hi, clipdata lo, hi, room: a block as the room's authority has it (world.c) */
    COOP_CMD_WORLD,     /* kind (COOP_WORLD_*), word, bits (4, little-endian): the partner's world, OR'd in (shared_world.c) */
    COOP_CMD_BROKEN,    /* area, room, x, y: a block that never reforms, broken in the partner's game (broken_blocks.c) */
    COOP_CMD_ESCAPE,    /* time left (3 bytes, hundredths), the partner's COOP_ESCAPE_* bits (escape.c) */
};
/* An escape, as each host tells the other (COOP_CMD_ESCAPE, CoopEscapeState). */
#define COOP_ESCAPE_RUNNING 0x01          /* the timer is running */
#define COOP_ESCAPE_FAILED 0x02           /* it ran out */
#define COOP_ESCAPE_OUT_OF_ZEBES 0x04     /* aboard the gunship (EVENT_ESCAPED_ZEBES) */
#define COOP_ESCAPE_OUT_OF_CHOZODIA 0x08  /* aboard the escape ship (EVENT_ESCAPED_CHOZODIA) */
#define COOP_ESCAPE_HEARD 0x80            /* (the module's: a partner's bits have come) */

/* The shared world's bit sets (COOP_CMD_WORLD, D43), and their words. */
enum CoopWorldKind {
    COOP_WORLD_EVENTS,       /* gEventsTriggered: 8 */
    COOP_WORLD_SCENES,       /* gInGameCutscenesTriggered: 1 */
    COOP_WORLD_MAP,          /* gVisitedMinimapTiles: 32 an area, 7 areas */
    COOP_WORLD_HATCHES,      /* gHatchesOpened: 8 an area, 7 areas; these bits are hatches opened (cleared in the game's) */
    COOP_WORLD_MAP_STATIONS, /* gEquipment.downloadedMapStatus: 1 */
};
#define COOP_ITEM_REFILL (1 << 0) /* a tank refills what it adds, as it does for its finder */
#define COOP_HIT_KILLED (1 << 0)    /* the sprite died of it */
#define COOP_HIT_FROZEN (1 << 1)    /* the ice beam froze it */
#define COOP_HIT_TAKEN (1 << 2)     /* a drop the partner picked up */
#define COOP_HIT_SECONDARY (1 << 3) /* spriteId is a secondary sprite's */
#define COOP_HIT_LATCH (1 << 4)     /* a Metroid took hold of the partner's Samus (latch.c) */
#define COOP_HIT_UNLATCH (1 << 5)   /* a bomb there made it let go */

/* Events, game to host. */
enum CoopEvent {
    COOP_EV_NONE,
    COOP_EV_ITEM,      /* area, room, type, x, y: in this file's collected list */
    COOP_EV_ABILITIES, /* beams, beamsOn, suit, suitOn: what this player has now */
    COOP_EV_GRANTED,   /* kind (1 item: type; 2 abilities: new beams, new suit): a command changed something */
    COOP_EV_HIT,       /* as COOP_CMD_HIT: a guest's hit on one of the authority's sprites */
    COOP_EV_SAVED,       /* area, room, refilled: this player saved at a station (refilled: and was filled first) */
    COOP_EV_JOINT_SAVED, /* area, room, refilled: this file was saved at the partner's place (COOP_CMD_SAVE) */
    COOP_EV_GO,          /* ok (1: on the way; 0: the partner can't be reached): L on the map (world.c) */
};

struct CoopMsg {
    u8 type;
    u8 arg[7];
};

#define COOP_RING_SIZE 16 /* a power of two: head and tail count up and wrap at 256 */

/* One producer, one consumer. The host only touches a ring between frames. */
struct CoopRing {
    u8 head; /* the producer's next write */
    u8 tail; /* the consumer's next read */
    u16 pad;
    struct CoopMsg msg[COOP_RING_SIZE];
};

/* One player's presence: what the partner's game needs to draw them. */
/* One of the player's projectiles, for the partner to draw (shots.c). */
#define COOP_SHOTS 16 /* MAX_AMOUNT_OF_PROJECTILES */
#define COOP_PARTICLES 8 /* of the game's 16: the player's own effects (shots.c) */
#define COOP_PARTNER_SFX 2 /* whitelisted Samus SFX captured per frame (sounds.c, #22) */
/* A shot or an effect: 8 bytes, as the mailbox is tight. */
struct CoopShot {
    u32 frame; /* its OAM frame now, from ROM_START (24 bits: a part count, then 3 halfwords
                * per part), and its status above (PROJ_STATUS_* or PARTICLE_STATUS_*) */
    u16 x;     /* in the room, in sub-pixels */
    u16 y;
};
#define COOP_SHOT(frame, status) ((((u32) (frame)) & 0xFFFFFF) | ((u32) (status) << 24))
#define COOP_SHOT_FRAME(s) ((const u16*) (ROM_START + ((s)->frame & 0xFFFFFF)))
#define COOP_SHOT_STATUS(s) ((s)->frame >> 24)

struct CoopSamus {
    u8 valid;        /* 1 while the player is in a room and playing */
    u8 area;
    u8 room;
    u8 onTop;        /* gSamusOnTopOfBackgrounds */
    u16 paletteSize; /* bytes */
    u16 frame;       /* the module's frame counter when this was written */
    u16 camX;        /* gBg1XPosition and gBg1YPosition: the player's camera, in sub-pixels */
    u16 camY;
    struct SamusData data;
    struct SamusPhysics physics; /* ROM pointers: valid in both games, which run the same ROM */
    u16 palette[32];
    u8 shotCount;     /* shot[0..shotCount) are this player's projectiles */
    u8 flags;         /* COOP_SELF_* */
    u16 bossEvents;   /* the bosses this file has killed (revive.c sBossEvents, bit n) */
    u8 beamLook;      /* the beam graphics this game has loaded (shots.c CoopBeamLook) */
    u8 particleCount; /* particle[0..particleCount): this player's effects (shots.c) */
    u8 powerBombs;    /* power bomb blasts started, counting (power_bomb.c) */
    u8 alarmHalf;     /* Chozodia gAlarmTimer / 2, rounded up (0: off, 240: 8 s; D69) */
    u16 powerBombX;   /* the last one's centre, in the room (sub-pixels) */
    u16 powerBombY;
    /* Partner body simulation state (#10/#11, partner_body.c). */
    u16 buttons;         /* gButtonInput on this frame */
    u16 preventMovement; /* gPreventMovementTimer */
    u8 frame8;           /* gFrameCounter8Bit */
    u8 suitType;         /* gEquipment.suitType */
    u8 beamBombsAct;     /* gEquipment.beamBombsActivation */
    u8 suitMiscAct;      /* gEquipment.suitMiscActivation */
    struct WeaponInfo weapon;
    struct ScrewSpeedAnimation screwSpeed;
    struct CoopShot shot[COOP_SHOTS];
    struct CoopShot particle[COOP_PARTICLES]; /* frame, position (room, sub-pixels), PARTICLE_STATUS_* */
    /* Partner's sounds (#22, sounds.c). */
    u16 sfx[COOP_PARTNER_SFX];
    u8 sfxSeq;
    u8 padSfx;
};

/* Partner button stream & body simulation control/outputs (partner_body.c, #10/#11). */
#define COOP_INPUT_HIST 32 /* power of two: ring of partner GBA buttons indexed by (seq & 31) */
#define COOP_BODY_OFF 0
#define COOP_BODY_LIVE 1     /* #10: simulate up to latest confirmed seq */
#define COOP_BODY_ROLLBACK 2 /* #11: predict ahead to targetSeq and rewind on misprediction */

struct CoopPartnerInput {
    u32 authSeq;       /* seq of the presence record currently in l->partner */
    u32 latestSeq;     /* newest confirmed partner button seq */
    u32 targetSeq;     /* target seq to simulate partner body through */
    u32 confirmedMask; /* bit (seq & 31): 1 = confirmed from wire, 0 = predicted */
    u16 buttons[COOP_INPUT_HIST]; /* GBA keypad mask at seq (seq & 31) */
    u8 mode;           /* COOP_BODY_* */
    u8 snapPx;         /* drift snap threshold in pixels (0 -> default 48 px) */
    u16 bodyX;         /* output: partner body drawn xPosition (sub-pixels) */
    u16 bodyY;         /* output: partner body drawn yPosition (sub-pixels) */
    u8 bodyPose;       /* output: partner body pose */
    u8 bodyActive;     /* output: 1 if partner body drove CoopDrawPartner this frame */
    u16 rollbacks;     /* output: rollback rewind count (#11) */
    u16 snaps;         /* output: drift/external-pose reseed count (#10/#11) */
};

/* A boss fight's state outside its sprites (bosses.c): the authority's, sent with its
 * sprites, so the guest's game runs the same fight (docs/design/shared-bosses.md). Its host
 * makes it after the frame: present and target from the mailbox, the rest from the game. */
struct CoopBossState {
    u8 present;      /* 1: a boss fight is on, and the rest is valid */
    u8 target;       /* whose Samus the boss goes for: 0 the authority's, 1 the guest's */
    u8 frame8;       /* the authority's gFrameCounter8Bit and 16Bit after its frame: the */
    u8 pad;          /* sprites' random numbers come from them */
    u16 frame16;
    s16 effectYOffset; /* gEffectYPositionOffset: the room's liquid, as the fight has moved it (the Acid Worm's acid) */
    struct BossWork work;
    struct SubSpriteData sub1;
    struct SubSpriteData sub2;
};

/* The authority's sprites, as its host last sent them (written by the host, read by the
 * module). A new seq is applied once, at the start of the next frame. */
#define COOP_SPRITES 24
struct CoopSnapshot {
    u32 seq;
    u8 area;
    u8 room;
    u8 spriteset;
    u8 flags; /* COOP_SNAP_BOSS: boss is the authority's */
    u32 mask; /* bit n: sprite[n] holds the authority's slot n */
    struct SpriteData sprite[COOP_SPRITES];
    struct CoopBossState boss;
};
#define COOP_SNAP_BOSS (1 << 0)

struct CoopLink {
    u32 magic;
    u16 version;
    u16 size;
    u32 frame;           /* in-game frames the module has seen */
    u16 options;         /* COOP_OPT_*, by the host */
    u16 partnerOamCount; /* extension bank objects drawn for the partner last vblank (for tests) */
    u8 suitSelf;         /* suit colours (see above), by the host */
    u8 suitPartner;
    u8 role;             /* COOP_ROLE_*, by the host */
    u8 partnerShotOam;   /* extension bank objects drawn for the partner's shots last vblank (for tests) */
    u16 enemyHealth;     /* percent: enemies' and bosses' health, for everyone playing (D36), by the host */
    u16 damageTaken;     /* percent: what hits take off Samus's energy (D36), by the host */
    u32 sharedMask;      /* bit n: sprite slot n holds a shared enemy, by the module each frame */
    u8 aggro;            /* percent: a boss's chance to switch target every few seconds (D36), by the host */
    u8 bossHere;         /* COOP_HERE_*: a boss fight, or shared sprites placed from gSubSpriteData, by the module each frame */
    u8 bossTarget;       /* an authority's: whose Samus its boss goes for (as CoopBossState), by the module */
    u8 deathHold;        /* COOP_DEATH_*, by the host each frame */
    u16 saveBg[8];       /* the saver's gBg0-3 X and Y, by the host with COOP_CMD_SAVE (save.c) */
    u16 partnerDrawX;    /* predicted/smoothed draw coords (partnerDrawValid != 0); leaves partner.data authoritative (#41) */
    u16 partnerDrawY;
    u8 partnerDrawValid;
    u8 enemyLead;        /* #12: guest enemy extrapolation lead in frames (0 on LAN or predict off) */
    u8 padDraw[2];
    struct CoopPartnerInput partnerInput;
    struct CoopRing toGame;
    struct CoopRing toHost;
    struct CoopSamus self;    /* written by the module, read by the host */
    struct CoopSamus partner; /* written by the host, read by the module */
    struct CoopSnapshot snapshot;
};

/* At COOP_ROM_BASE: how the host finds everything. */
struct CoopHeader {
    u32 magic;
    u16 version;
    u16 linkSize;
    u32 mailbox;
    u16 offSelf;
    u16 offPartner;
    u16 samusSize;
    u16 offValid;
    u16 offArea;
    u16 offRoom;
    u16 offPalette;
    u16 offData;
    u16 offPhysics;
    u16 offOptions;
    u16 offFrame;
    u16 offPartnerOamCount;
    u16 offDataX;
    u16 offDataY;
    u16 offCamX;
    u16 offCamY;
    u16 offSuitSelf;
    u16 offToGame;
    u16 offToHost;
    u16 ringSize;
    u16 offRole;
    u16 offEnemyHealth;
    u16 offSnapshot;
    u16 spriteSize;
    u16 offSharedMask;
    u16 offPartnerShotOam;
    u16 offShotCount;
    u16 offSelfFlags;
    u16 offDamageTaken;
    u16 offAggro;
    u16 offBossHere;
    u16 offSnapBoss;
    u16 bossSize;
    u16 offDeathHold;
    u16 offBossEvents;
    u16 offSaveBg;
    u16 offPartnerDraw;
    u16 offButtons;
    u16 offPartnerInput;
};

#define gCoopLink (*(struct CoopLink*) COOP_MAILBOX)

#endif
