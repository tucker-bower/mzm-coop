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

#define COOP_MAGIC 0x4F435A4D /* "MZCO" */
#define COOP_VERSION 3
#define COOP_ROM_BASE 0x08C00000
/* The last 3.25 KB of EWRAM: nothing in the game touches it (docs/research.md, "Free memory"). */
#define COOP_MAILBOX 0x0203F300

/* Partner graphics go in two of the eight sprite graphics slots (2 KB, two rows of 32 tiles
 * each, at 0x06014000), whichever this room's enemies leave free: the host picks them per
 * room (web/src/link/partner_gfx.ts) and writes slotA (Samus's rows 0-1) and slotB (rows
 * 2-3). A slot of COOP_NO_SLOT means none: that half of the partner isn't drawn. */
#define COOP_SPRITE_GFX_VRAM 0x06014000
#define COOP_SPRITE_GFX_TILE 512
#define COOP_NO_SLOT 0xFF

/* A suit colour recolours Samus's warm armour colours, and only those (the visor, greys
 * and outlines stay): the gold ramp by the low nibble, the red ramp by the high one.
 * 0 keeps, 1-5 swap the colour channels, 6 is silver. web/src/settings.ts names them. */

/* Option bits the host sets each frame. */
#define COOP_OPT_SHOW_PARTNER (1 << 0)

/* Commands, host to game. arg[] by command: */
enum CoopCommand {
    COOP_CMD_NONE,
    COOP_CMD_SESSION,   /* a file just started: forget what was reported, report it all again */
    COOP_CMD_ABILITIES, /* beams, beamsOn, suit, suitOn: owned and switched on (OR'd in) */
    COOP_CMD_ITEM,      /* area, room, type, x, y, flags: an item the partner took (COOP_ITEM_*) */
    COOP_CMD_WARP,      /* area, room, door (0xFF: the room's first door within the area) */
};
#define COOP_ITEM_REFILL (1 << 0) /* a tank refills what it adds, as it does for its finder */

/* Events, game to host. */
enum CoopEvent {
    COOP_EV_NONE,
    COOP_EV_ITEM,      /* area, room, type, x, y: in this file's collected list */
    COOP_EV_ABILITIES, /* beams, beamsOn, suit, suitOn: what this player has now */
    COOP_EV_GRANTED,   /* kind (1 item: type; 2 abilities: new beams, new suit): a command changed something */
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
};

struct CoopLink {
    u32 magic;
    u16 version;
    u16 size;
    u32 frame;           /* in-game frames the module has seen */
    u16 options;         /* COOP_OPT_*, by the host */
    u16 partnerOamCount; /* OAM entries drawn for the partner last vblank (for tests) */
    u8 slotA;            /* sprite graphics slots for the partner's rows 0-1 and 2-3, by the host */
    u8 slotB;
    u8 palBody;          /* OBJ palettes for the partner (Samus's 0 and 1), by the host */
    u8 palAlt;
    u8 suitSelf;         /* suit colours (see above), by the host */
    u8 suitPartner;
    u16 pad;
    struct CoopRing toGame;
    struct CoopRing toHost;
    struct CoopSamus self;    /* written by the module, read by the host */
    struct CoopSamus partner; /* written by the host, read by the module */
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
    u16 offSlotA;
    u16 offPalBody;
    u16 offSuitSelf;
    u16 offToGame;
    u16 offToHost;
    u16 ringSize;
};

#define gCoopLink (*(struct CoopLink*) COOP_MAILBOX)

#endif
