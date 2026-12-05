/* The co-op module: runs inside each game (docs/TECHNICAL_SUMMARY.md).
 *
 * Two hooks, both size-neutral pointer swaps (hooks.c lists them):
 * - CoopFrame runs at the start of every in-game frame, in the main loop. It reports
 *   this player's presence into the mailbox.
 * - CoopVBlank wraps the game's in-game vblank handler. After the game has uploaded
 *   its own sprites, it uploads the partner's graphics and adds the partner's sprites.
 */
#include "coop.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "constants/game_state.h"
#include "constants/samus.h"
#include "structs/game_state.h"
#include "oam.h"
#include "structs/connection.h"
#include "structs/bg_clip.h"
#include "structs/samus.h"
#include "in_game.h"

/* Chain slots in hooks.s, filled by the patcher with what each hook replaced. */
extern void (*const gCoopVBlankOriginal)(void);

#define OFF(m) ((u16) __builtin_offsetof(struct CoopLink, m))
#define SOFF(m) ((u16) __builtin_offsetof(struct CoopSamus, m))

__attribute__((section(".coop_header"), used))
const struct CoopHeader gCoopHeader = {
    .magic = COOP_MAGIC,
    .version = COOP_VERSION,
    .linkSize = sizeof(struct CoopLink),
    .mailbox = COOP_MAILBOX,
    .offSelf = OFF(self),
    .offPartner = OFF(partner),
    .samusSize = sizeof(struct CoopSamus),
    .offValid = SOFF(valid),
    .offArea = SOFF(area),
    .offRoom = SOFF(room),
    .offPalette = SOFF(palette),
    .offData = SOFF(data),
    .offPhysics = SOFF(physics),
    .offOptions = OFF(options),
    .offFrame = OFF(frame),
    .offPartnerOamCount = OFF(partnerOamCount),
    .offDataX = SOFF(data) + __builtin_offsetof(struct SamusData, xPosition),
    .offDataY = SOFF(data) + __builtin_offsetof(struct SamusData, yPosition),
    .offCamX = SOFF(camX),
    .offCamY = SOFF(camY),
};

_Static_assert(sizeof(struct CoopLink) <= 0x600, "the mailbox must leave room for the module's own RAM");

static void CopyHalves(void* dst, const void* src, u32 bytes) {
    u16* d = dst;
    const u16* s = src;
    for (bytes /= 2; bytes != 0; bytes--) {
        *d++ = *s++;
    }
}

static void InitLink(void) {
    struct CoopLink* l = &gCoopLink;
    if (l->magic == COOP_MAGIC && l->version == COOP_VERSION) {
        return;
    }
    /* EWRAM was cleared at boot; a stale or foreign mailbox is reset here. */
    {
        vu32* w = (vu32*) l;
        u32 i;
        for (i = 0; i < sizeof(*l) / 4; i++) {
            w[i] = 0;
        }
    }
    l->magic = COOP_MAGIC;
    l->version = COOP_VERSION;
    l->size = sizeof(*l);
    l->options = COOP_OPT_SHOW_PARTNER;
    l->palBody = 6;
    l->palAlt = 7;
}

/* Main loop, before InGameHandler. */
void CoopFrame(void) {
    struct CoopLink* l = &gCoopLink;
    struct CoopSamus* s = &l->self;
    u16 size;

    InitLink();
    l->frame++;
    s->valid = gSubGameMode1 == SUB_GAME_MODE_PLAYING;
    s->area = gCurrentArea;
    s->room = gCurrentRoom;
    s->onTop = gSamusOnTopOfBackgrounds;
    s->frame = (u16) l->frame;
    s->camX = gBg1XPosition;
    s->camY = gBg1YPosition;
    CopyHalves(&s->data, &gSamusData, sizeof(gSamusData));
    CopyHalves(&s->physics, &gSamusPhysics, sizeof(gSamusPhysics));
    size = gSamusPaletteSize;
    if (size > sizeof(s->palette)) {
        size = sizeof(s->palette);
    }
    s->paletteSize = size;
    CopyHalves(s->palette, gSamusPalette, size);
}

/* Writes one Samus OAM list (count first, then 3 halfwords per entry) into hardware OAM.
 * Returns the next free slot. `lowByteCount` is how the game reads that list's count. */
static u32 DrawList(const u16* src, u32 slot, s32 x, s32 y, u32 priority, u32 lowByteCount, u32 palBody, u32 palAlt) {
    u16* oam;
    u32 count;
    u16 a0, a1, a2;
    u32 pal;

    if (src == NULL) {
        return slot;
    }
    count = *src++;
    if (lowByteCount) {
        count = LOW_BYTE(count);
    }
    for (; count != 0 && slot < OAM_BUFFER_DATA_SIZE; count--, slot++) {
        a0 = *src++;
        a1 = *src++;
        a2 = *src++;
        oam = (u16*) OAM_BASE + slot * 4;
        oam[0] = (a0 & 0xFF00) | ((a0 + y) & 0xFF);
        oam[1] = (a1 & 0xFE00) | ((a1 + x) & 0x1FF);
        pal = (a2 >> 12) == 0 ? palBody : palAlt;
        oam[2] = ((a2 & 0x3FF) + COOP_PARTNER_TILE_BASE) | (priority << 10) | (pal << 12);
    }
    return slot;
}

static void DmaToVram(const void* src, u32 offset, u32 size) {
    if (size != 0 && src != NULL) {
        DMA3_COPY_16(src, COOP_PARTNER_VRAM + offset, size / 2);
    }
}

static void DrawPartner(void) {
    struct CoopLink* l = &gCoopLink;
    const struct CoopSamus* p = &l->partner;
    const struct SamusPhysics* ph = &p->physics;
    s32 x, y;
    u32 slot, priority, palBody, palAlt;

    l->partnerOamCount = 0;
    if (l->magic != COOP_MAGIC || !(l->options & COOP_OPT_SHOW_PARTNER)) {
        return;
    }
    if (!p->valid || p->area != gCurrentArea || p->room != gCurrentRoom) {
        return;
    }
    if (gSubGameMode1 != SUB_GAME_MODE_PLAYING || gDisableDrawingSamusAndScrolling) {
        return;
    }

    x = (s16) (SUB_PIXEL_TO_PIXEL(p->data.xPosition) - SUB_PIXEL_TO_PIXEL(gBg1XPosition));
    y = (s16) (SUB_PIXEL_TO_PIXEL(p->data.yPosition) - SUB_PIXEL_TO_PIXEL(gBg1YPosition) + SUB_PIXEL_TO_PIXEL(EIGHTH_BLOCK_SIZE));
    if (x < -64 || x > SCREEN_SIZE_X + 64 || y < -64 || y > SCREEN_SIZE_Y + 64) {
        return;
    }

    /* Graphics: the same offsets TransferSamusGraphics uses, moved to the partner's rows. */
    DmaToVram(ph->pShouldersGfx, 0x000, ph->shoulderGfxSize);
    DmaToVram(ph->pTorsoGfx, 0x400, ph->torsoGfxSize);
    DmaToVram(ph->pLegsGfx, 0x280, ph->legsGfxSize);
    DmaToVram(ph->pBodyLowerHalfGfx, 0x680, ph->bodyLowerHalfGfxSize);
    DmaToVram(ph->pArmCannonGfxUpper, 0x800, ph->armCannonGfxUpperSize);
    DmaToVram(ph->pArmCannonGfxLower, 0xC00, ph->armCannonGfxLowerSize);
    DmaToVram(ph->pScrewSpeedGfx, 0x840, ph->screwSpeedGfxSize);
    DmaToVram(ph->pScrewShinesparkGfx, 0xC40, ph->screwShinesparkGfxSize);

    palBody = l->palBody & 0xF;
    palAlt = l->palAlt & 0xF;
    CopyHalves((u16*) PALRAM_OBJ + palBody * 16, p->palette, 32);
    if (p->paletteSize > 32) {
        CopyHalves((u16*) PALRAM_OBJ + palAlt * 16, p->palette + 16, 32);
    }

    /* The same order as SamusDraw, behind everything the game drew this frame. */
    priority = p->onTop ? 1 : 2;
    slot = gNextOamSlot;
    if (ph->unk_36 & 0x20) {
        slot = DrawList(ph->pScrewSpeedOam, slot, x, y, priority, FALSE, palBody, palAlt);
    }
    if (ph->unk_22 & ARM_CANNON_OAM_ORDER_IN_FRONT) {
        slot = DrawList(ph->pArmCannonOam, slot, x, y, priority, TRUE, palBody, palAlt);
    }
    slot = DrawList(ph->pBodyOam, slot, x, y, priority, FALSE, palBody, palAlt);
    if (ph->unk_22 & ARM_CANNON_OAM_ORDER_BEHIND) {
        slot = DrawList(ph->pArmCannonOam, slot, x, y, priority, TRUE, palBody, palAlt);
    }
    if (ph->unk_36 & 0x10) {
        slot = DrawList(ph->pScrewSpeedOam, slot, x, y, priority, TRUE, palBody, palAlt);
    }
    l->partnerOamCount = slot - gNextOamSlot;
}

/* Replaces VBlankCodeInGame as the in-game vblank callback. */
void CoopVBlank(void) {
    gCoopVBlankOriginal();
    DrawPartner();
}
