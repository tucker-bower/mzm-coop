/* The co-op module's mailbox: the only place the game and the host meet (AGENTS.md).
 *
 * The game never touches the network, and the host never touches game state outside
 * this struct. The host finds the layout in the module's header at COOP_ROM_BASE, so
 * offsets are written once, here; web/src/link/mailbox.ts reads them from the ROM, and
 * harness test `mailbox_layout` checks the two agree.
 */
#ifndef COOP_H
#define COOP_H

#include "types.h"
#include "structs/samus.h"

#define COOP_MAGIC 0x4F435A4D /* "MZCO" */
#define COOP_VERSION 1
#define COOP_ROM_BASE 0x08C00000
/* The last 3.25 KB of EWRAM: nothing in the game touches it (docs/research.md, "Free memory"). */
#define COOP_MAILBOX 0x0203F300

/* Partner graphics: OBJ VRAM rows 28-31 (2D mapping), the same shape as Samus's rows 0-3. */
#define COOP_PARTNER_TILE_BASE (28 * 32)
#define COOP_PARTNER_VRAM (0x06010000 + COOP_PARTNER_TILE_BASE * 32)

/* Option bits the host sets each frame (castle rules, by another name: adventure settings). */
#define COOP_OPT_SHOW_PARTNER (1 << 0)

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
    u32 frame;        /* in-game frames the module has seen */
    u16 options;      /* COOP_OPT_*, written by the host */
    u8 palBody;       /* OBJ palettes used for the partner (Samus's 0 and 1) */
    u8 palAlt;
    u16 partnerOamCount; /* OAM entries drawn for the partner last vblank (for tests) */
    u16 pad;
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
};

#define gCoopLink (*(struct CoopLink*) COOP_MAILBOX)

#endif
