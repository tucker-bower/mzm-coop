/* The partner's Samus, drawn in this game, and both players' suit colours.
 *
 * The partner's SamusPhysics holds ROM pointers to her graphics and OAM lists for this
 * frame; both games run the same ROM, so they're valid here (D9). Each vblank we copy her
 * graphics and palettes into the extension bank (D49, ext.h) and draw her there, in
 * SamusDraw's order, behind the game's own objects at equal priority. The bank is the
 * emulator's, not the game's: no room's enemies or palettes are ever touched.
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
#include "ext.h"
#include "constants/color_fading.h"
#include "structs/color_effects.h"
#include "data/color_fading_data.h"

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

/* One of Samus's OAM lists, as the bank's objects: her sheet's tiles are the partner's sheet's,
 * her palettes theirs. `lowByteCount`: how the game reads that list's count. */
static void DrawList(const u16* src, s32 x, s32 y, u32 priority, u32 lowByteCount) {
    if (!COOP_ROM_PTR(src)) {
        return;
    }
    CoopExtList(src, x, y, lowByteCount ? COOP_EXT_LIST_LOW_BYTE_COUNT : 0,
                COOP_EXT_LOOK(COOP_EXT_SHEET_ROW(0) * 32, priority, COOP_EXT_SAMUS_PALETTE(0),
                              COOP_EXT_SAMUS_PALETTE(0) + 1));
}

/* Copies graphics meant for `offset` in Samus's sheet to the partner's, in the bank. */
static void CopyToSheet(const void* src, u32 offset, u32 size) {
    if (!COOP_ROM_PTR(src) || offset + size > 0x1000) {
        return;
    }
    CoopExtCopy(src, COOP_EXT_VRAM + COOP_EXT_SHEET_ROW(0) * 0x400 + offset, size);
}

/* Whether this game's mode draws the partner: in play, and through a door's fades (not the
 * tunnel between them: the game draws no sprites then). */
boolu32 CoopDrawingPartner(void) {
    if (gDisableDrawingSamusAndScrolling || gDisableDrawingSprites) {
        return FALSE;
    }
    return gSubGameMode1 == SUB_GAME_MODE_PLAYING || gSubGameMode1 == SUB_GAME_MODE_LOADING_ROOM ||
           gSubGameMode1 == SUB_GAME_MODE_DOOR_TRANSITION;
}

/* Through a door, the game fades its palettes in RAM (ApplySpecialBackgroundFadingColor):
 * the bank's palettes, the partner's, are faded the same way, to the level the game just
 * applied (ColorFadingUpdate: colorArray[fadeTimer - 1], fadeTimer then counted on). Returns
 * whether the partner is drawn. */
boolu32 CoopDoorFade(void) {
    const struct ColorFadingData* d;
    const struct ColorFadingColorInfo* info;
    u32 kind, level, t;

    EXT16(COOP_EXT_HEADER + COOP_EXT_H_FADE) = 0;
    if (!CoopDrawingPartner()) {
        return FALSE;
    }
    if (gColorFading.type >= COLOR_FADING_COUNT) {
        return TRUE;
    }
    d = &sColorFadingData[gColorFading.type];
    if (d->fadeFunction == COLOR_FADING_FUNCTION_EMPTY || !(d->objColorMask & 1)) {
        return TRUE;
    }
    info = &sColorFadingColorInfo[gColorFading.useSecondColorSet ? d->secondColorSet : d->firstColorSet];
    if (d->isWhite) {
        kind = gColorFading.useSecondColorSet ? COOP_EXT_FADE_WHITE_OUT : COOP_EXT_FADE_WHITE;
    } else {
        kind = gColorFading.useSecondColorSet ? COOP_EXT_FADE_OUT : COOP_EXT_FADE_DARK;
    }
    t = gColorFading.fadeTimer;
    if (t == 0) {
        /* Not begun (a fade out: as it was; a fade in: still dark), or a fade in just done. */
        if (kind == COOP_EXT_FADE_DARK && gSubGameMode1 == SUB_GAME_MODE_DOOR_TRANSITION && gColorFading.stage >= 6) {
            return TRUE;
        }
        level = 0;
    } else {
        level = info->colorArray[(t <= info->size ? t : info->size) - 1];
    }
    EXT16(COOP_EXT_HEADER + COOP_EXT_H_FADE) = (level & 0x3F) | (kind << 8);
    return TRUE;
}

void CoopDrawPartner(void) {
    struct CoopLink* l = &gCoopLink;
    const struct CoopSamus* p = &l->partner;
    const struct SamusPhysics* ph;
    const u16* srcPal;
    u16 palSize, px, py;
    u8 onTop;
    s32 x, y;
    u32 priority, first;
    u16* pal;

    l->partnerOamCount = 0;
    if (l->magic != COOP_MAGIC || !(l->options & COOP_OPT_SHOW_PARTNER)) {
        return;
    }
    if (!p->valid || p->area != gCurrentArea || p->room != gCurrentRoom || (p->flags & COOP_SELF_ABOARD)) {
        return;
    }
    if (!CoopDrawingPartner()) {
        return;
    }

    if (!CoopPartnerBodyVisual(&ph, &srcPal, &palSize, &onTop, &px, &py)) {
        ph = &p->physics;
        srcPal = p->palette;
        palSize = p->paletteSize;
        onTop = p->onTop;
        px = l->partnerDrawValid ? l->partnerDrawX : p->data.xPosition;
        py = l->partnerDrawValid ? l->partnerDrawY : p->data.yPosition;
    }
    x = (s16) (SUB_PIXEL_TO_PIXEL(px) - SUB_PIXEL_TO_PIXEL(gBg1XPosition));
    y = (s16) (SUB_PIXEL_TO_PIXEL(py) - SUB_PIXEL_TO_PIXEL(gBg1YPosition) + SUB_PIXEL_TO_PIXEL(EIGHTH_BLOCK_SIZE));
    if (x < -64 || x > SCREEN_SIZE_X + 64 || y < -64 || y > SCREEN_SIZE_Y + 64) {
        return;
    }

    /* Graphics: the same offsets TransferSamusGraphics uses, in the partner's own sheet. */
    CopyToSheet(ph->pShouldersGfx, 0x000, ph->shoulderGfxSize);
    CopyToSheet(ph->pTorsoGfx, 0x400, ph->torsoGfxSize);
    CopyToSheet(ph->pLegsGfx, 0x280, ph->legsGfxSize);
    CopyToSheet(ph->pBodyLowerHalfGfx, 0x680, ph->bodyLowerHalfGfxSize);
    CopyToSheet(ph->pArmCannonGfxUpper, 0x800, ph->armCannonGfxUpperSize);
    CopyToSheet(ph->pArmCannonGfxLower, 0xC00, ph->armCannonGfxLowerSize);
    CopyToSheet(ph->pScrewSpeedGfx, 0x840, ph->screwSpeedGfxSize);
    CopyToSheet(ph->pScrewShinesparkGfx, 0xC40, ph->screwShinesparkGfxSize);

    pal = (u16*) EXT_ADDR(COOP_EXT_PALETTE + COOP_EXT_SAMUS_PALETTE(0) * 32);
    CopyRecolored(pal, srcPal, 16, l->suitPartner);
    CopyRecolored(pal + 16, palSize > 32 ? srcPal + 16 : srcPal, 16, l->suitPartner);

    /* The same order as SamusDraw, behind everything the game drew this frame. */
    priority = onTop ? 1 : 2;
    first = CoopExtCount();
    if (ph->unk_36 & 0x20) {
        DrawList(ph->pScrewSpeedOam, x, y, priority, FALSE);
    }
    if (ph->unk_22 & ARM_CANNON_OAM_ORDER_IN_FRONT) {
        DrawList(ph->pArmCannonOam, x, y, priority, TRUE);
    }
    DrawList(ph->pBodyOam, x, y, priority, FALSE);
    if (ph->unk_22 & ARM_CANNON_OAM_ORDER_BEHIND) {
        DrawList(ph->pArmCannonOam, x, y, priority, TRUE);
    }
    if (ph->unk_36 & 0x10) {
        DrawList(ph->pScrewSpeedOam, x, y, priority, TRUE);
    }
    CoopExtFlush();
    l->partnerOamCount = CoopExtCount() - first;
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
