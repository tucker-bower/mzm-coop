/* The partner's Samus, drawn in this game, and both players' suit colours.
 *
 * The partner's SamusPhysics holds ROM pointers to her graphics and OAM lists for this
 * frame; both games run the same ROM, so they're valid here (D9). Each vblank we copy her
 * graphics into the two sprite slots the host picked for this room (coop.h) and add her
 * OAM after the game's own, in SamusDraw's order.
 */
#include "module.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "constants/game_state.h"
#include "constants/samus.h"
#include "structs/game_state.h"
#include "oam.h"
#include "structs/bg_clip.h"
#include "structs/samus.h"
#include "structs/sprite.h"
#include "constants/sprite.h"

/* One colour in a suit colour (coop.h). Mirrors recolor() in web/src/link/mailbox.ts;
 * harness test `suit colours` checks they agree. */
static u16 Recolor(u16 c, u32 suit) {
    u32 r = c & 31, g = (c >> 5) & 31, b = (c >> 10) & 31;
    u32 how;

    if (suit == 0 || r <= b || r < g) {
        return c; /* not a warm armour colour */
    }
    how = g * 2 > r ? (suit & 0xF) : (suit >> 4);
    switch (how) {
        case 1: return (c & 0x8000) | b | (g << 5) | (r << 10);
        case 2: return (c & 0x8000) | g | (r << 5) | (b << 10);
        case 3: return (c & 0x8000) | r | (b << 5) | (g << 10);
        case 4: return (c & 0x8000) | g | (b << 5) | (r << 10);
        case 5: return (c & 0x8000) | b | (r << 5) | (g << 10);
        case 6:
            r = (r * 2 + g * 5 + b) >> 3;
            return (c & 0x8000) | r | (r << 5) | (((r * 9) >> 3 > 31 ? 31 : (r * 9) >> 3) << 10);
        default: return c;
    }
}

static void CopyRecolored(u16* dst, const u16* src, u32 count, u32 suit) {
    for (; count != 0; count--) {
        *dst++ = Recolor(*src++, suit);
    }
}

/* Where a tile of Samus's sheet (rows 0-3, 32 tiles each) is for the partner, or -1. */
static s32 SheetTile(u32 t, u32 slotA, u32 slotB) {
    u32 row = (t >> 5) & 3;
    u32 slot = row < 2 ? slotA : slotB;
    if (slot >= 8) {
        return -1;
    }
    return COOP_SPRITE_GFX_TILE + slot * 64 + (row & 1) * 32 + (t & 31);
}

/* Writes one Samus OAM list (count first, then 3 halfwords per entry) into hardware OAM.
 * Returns the next free slot. `lowByteCount` is how the game reads that list's count. */
static u32 DrawList(const u16* src, u32 slot, s32 x, s32 y, u32 priority, u32 lowByteCount, u32 palBody, u32 palAlt,
                    u32 slotA, u32 slotB) {
    s32 tile;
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
        tile = SheetTile(a2 & 0x3FF, slotA, slotB);
        if (tile < 0) {
            slot--; /* this part's half has no room here: skip it */
            continue;
        }
        oam = (u16*) OAM_BASE + slot * 4;
        oam[0] = (a0 & 0xFF00) | ((a0 + y) & 0xFF);
        oam[1] = (a1 & 0xFE00) | ((a1 + x) & 0x1FF);
        pal = (a2 >> 12) == 0 ? palBody : palAlt;
        oam[2] = tile | (priority << 10) | (pal << 12);
    }
    return slot;
}

/* Copies graphics meant for `offset` in Samus's sheet to the partner's slots, row by row. */
static void CopyToSheet(const void* src, u32 offset, u32 size, u32 slotA, u32 slotB) {
    const u8* s = src;
    u32 row, within, n, slot;

    if (src == NULL) {
        return;
    }
    while (size != 0 && offset < 0x1000) {
        row = offset >> 10;
        within = offset & 0x3FF;
        n = 0x400 - within;
        if (n > size) {
            n = size;
        }
        slot = row < 2 ? slotA : slotB;
        if (slot < 8) {
            DMA3_COPY_16(s, COOP_SPRITE_GFX_VRAM + slot * 0x800 + (row & 1) * 0x400 + within, n / 2);
        }
        s += n;
        offset += n;
        size -= n;
    }
}

void CoopDrawPartner(void) {
    struct CoopLink* l = &gCoopLink;
    const struct CoopSamus* p = &l->partner;
    const struct SamusPhysics* ph = &p->physics;
    s32 x, y;
    u32 slot, priority, palBody, palAlt, slotA, slotB;

    l->partnerOamCount = 0;
    if (l->magic != COOP_MAGIC || !(l->options & COOP_OPT_SHOW_PARTNER)) {
        return;
    }
    if (!p->valid || p->area != gCurrentArea || p->room != gCurrentRoom) {
        return;
    }
    slotA = l->slotA;
    slotB = l->slotB;
    /* A slot an enemy uses now (a boss loading more, an item banner) is never drawn over. */
    {
        u32 i, busy = 0;
        for (i = 0; i < MAX_AMOUNT_OF_SPRITES; i++) {
            if ((gSpriteData[i].status & SPRITE_STATUS_EXISTS) && gSpriteData[i].spritesetGfxSlot < 8) {
                busy |= 1 << gSpriteData[i].spritesetGfxSlot;
            }
        }
        if (slotA < 8 && (busy & (1 << slotA))) {
            slotA = COOP_NO_SLOT;
        }
        if (slotB < 8 && (busy & (1 << slotB))) {
            slotB = COOP_NO_SLOT;
        }
    }
    if (gSubGameMode1 != SUB_GAME_MODE_PLAYING || gDisableDrawingSamusAndScrolling) {
        return;
    }

    x = (s16) (SUB_PIXEL_TO_PIXEL(p->data.xPosition) - SUB_PIXEL_TO_PIXEL(gBg1XPosition));
    y = (s16) (SUB_PIXEL_TO_PIXEL(p->data.yPosition) - SUB_PIXEL_TO_PIXEL(gBg1YPosition) + SUB_PIXEL_TO_PIXEL(EIGHTH_BLOCK_SIZE));
    if (x < -64 || x > SCREEN_SIZE_X + 64 || y < -64 || y > SCREEN_SIZE_Y + 64) {
        return;
    }
    priority = p->onTop ? 1 : 2;
    if (slotA >= 8) {
        /* This room's enemies use every slot: a marker over their head instead. */
        l->partnerOamCount = CoopDrawPartnerMarker(gNextOamSlot, x, y - COOP_MARKER_ABOVE, priority) - gNextOamSlot;
        return;
    }

    /* Graphics: the same offsets TransferSamusGraphics uses, moved to the partner's rows. */
    CopyToSheet(ph->pShouldersGfx, 0x000, ph->shoulderGfxSize, slotA, slotB);
    CopyToSheet(ph->pTorsoGfx, 0x400, ph->torsoGfxSize, slotA, slotB);
    CopyToSheet(ph->pLegsGfx, 0x280, ph->legsGfxSize, slotA, slotB);
    CopyToSheet(ph->pBodyLowerHalfGfx, 0x680, ph->bodyLowerHalfGfxSize, slotA, slotB);
    CopyToSheet(ph->pArmCannonGfxUpper, 0x800, ph->armCannonGfxUpperSize, slotA, slotB);
    CopyToSheet(ph->pArmCannonGfxLower, 0xC00, ph->armCannonGfxLowerSize, slotA, slotB);
    CopyToSheet(ph->pScrewSpeedGfx, 0x840, ph->screwSpeedGfxSize, slotA, slotB);
    CopyToSheet(ph->pScrewShinesparkGfx, 0xC40, ph->screwShinesparkGfxSize, slotA, slotB);

    palBody = l->palBody & 0xF;
    palAlt = l->palAlt & 0xF;
    CopyRecolored((u16*) PALRAM_OBJ + palBody * 16, p->palette, 16, l->suitPartner);
    if (p->paletteSize > 32 && palAlt != palBody) {
        CopyRecolored((u16*) PALRAM_OBJ + palAlt * 16, p->palette + 16, 16, l->suitPartner);
    }

    /* The same order as SamusDraw, behind everything the game drew this frame. */
    slot = gNextOamSlot;
    if (ph->unk_36 & 0x20) {
        slot = DrawList(ph->pScrewSpeedOam, slot, x, y, priority, FALSE, palBody, palAlt, slotA, slotB);
    }
    if (ph->unk_22 & ARM_CANNON_OAM_ORDER_IN_FRONT) {
        slot = DrawList(ph->pArmCannonOam, slot, x, y, priority, TRUE, palBody, palAlt, slotA, slotB);
    }
    slot = DrawList(ph->pBodyOam, slot, x, y, priority, FALSE, palBody, palAlt, slotA, slotB);
    if (ph->unk_22 & ARM_CANNON_OAM_ORDER_BEHIND) {
        slot = DrawList(ph->pArmCannonOam, slot, x, y, priority, TRUE, palBody, palAlt, slotA, slotB);
    }
    if (ph->unk_36 & 0x10) {
        slot = DrawList(ph->pScrewSpeedOam, slot, x, y, priority, TRUE, palBody, palAlt, slotA, slotB);
    }
    l->partnerOamCount = slot - gNextOamSlot;
}

/* After the game has copied Samus's palette in: show her in her player's colour. */
void CoopRecolorSelf(void) {
    struct CoopLink* l = &gCoopLink;
    u32 n;

    if (l->suitSelf == 0 || gDisableDrawingSamusAndScrolling) {
        return;
    }
    n = gSamusPaletteSize / 2;
    if (n > 32) {
        n = 32;
    }
    CopyRecolored((u16*) PALRAM_OBJ, gSamusPalette, n, l->suitSelf);
}
