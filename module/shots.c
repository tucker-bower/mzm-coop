/* The partner's shots: their projectiles, drawn in this game.
 *
 * Each frame we publish our projectiles with our presence: where each is, and its OAM
 * frame (a ROM pointer, valid in both games, which run the same ROM: D9). Each vblank we
 * draw the partner's after the partner's Samus, as ProjectileDraw would. The tiles are
 * already here: beams load into the same place for everyone (ProjectileLoadGraphics) and
 * upgrades are shared, and missiles and bombs are in the common sprite graphics.
 *
 * Only the picture: what the shots do to enemies comes from the partner's own game (a
 * shared enemy's damage arrives as COOP_CMD_HIT, enemies.c), so they never hit twice.
 */
#include "module.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "oam.h"
#include "constants/game_state.h"
#include "constants/projectile.h"
#include "structs/bg_clip.h"
#include "structs/connection.h"
#include "structs/display.h"
#include "structs/game_state.h"
#include "structs/projectile.h"
#include "data/sprite_data.h"

#define ROM_START 0x08000000
#define ROM_END 0x0A000000

void CoopWriteShots(struct CoopSamus* s) {
    struct ProjectileData* p;
    u32 n = 0;

    for (p = gProjectileData; p < gProjectileData + MAX_AMOUNT_OF_PROJECTILES; p++) {
        if ((p->status & (PROJ_STATUS_EXISTS | PROJ_STATUS_NOT_DRAWN)) != PROJ_STATUS_EXISTS || p->pOam == NULL) {
            continue;
        }
        s->shot[n].frame = p->pOam[p->currentAnimationFrame].pFrame;
        s->shot[n].x = p->xPosition;
        s->shot[n].y = p->yPosition;
        s->shot[n].status = p->status;
        n++;
    }
    s->shotCount = n;
}

/* One shot, as ProjectileDraw does it, into hardware OAM from `slot`. Returns the next. */
static u32 DrawShot(const struct CoopShot* s, u32 slot, u32 bg1Priority) {
    const u16* src = s->frame;
    s32 x, y;
    u32 count, priority, shape, size;
    u16 part1, part2, a1;
    u16* oam;

    if ((u32) src < ROM_START || (u32) src >= ROM_END || ((u32) src & 1)) {
        return slot; /* not a frame in the ROM: never read from the partner's word alone */
    }
    x = SUB_PIXEL_TO_PIXEL_(s->x) - SUB_PIXEL_TO_PIXEL(gBg1XPosition);
    y = SUB_PIXEL_TO_PIXEL_(s->y) - SUB_PIXEL_TO_PIXEL(gBg1YPosition);
    if (x < -64 || x > SCREEN_SIZE_X + 64 || y < -64 || y > SCREEN_SIZE_Y + 64) {
        return slot; /* off our screen: drawing it would wrap round to the other side */
    }
    priority = (s->status & PROJ_STATUS_ABOVE_BG1) ? 0 : bg1Priority + 1;
    for (count = *src++; count != 0 && slot < OAM_BUFFER_DATA_SIZE; count--, slot++) {
        part1 = *src++;
        part2 = *src++;
        oam = (u16*) OAM_BASE + slot * 4;
        shape = part1 >> 14;
        size = part2 >> 14;
        a1 = part2;
        oam[0] = (part1 & 0xFF00) | ((part1 + y) & 0xFF);
        if (s->status & PROJ_STATUS_X_FLIP) {
            a1 ^= 0x1000;
            a1 = (a1 & 0xFE00) | ((x - (part2 + sOamXFlipOffsets[shape][size] * 8)) & 0x1FF);
        } else {
            a1 = (a1 & 0xFE00) | ((part2 + x) & 0x1FF);
        }
        if (s->status & PROJ_STATUS_Y_FLIP) {
            a1 ^= 0x2000;
            oam[0] = (part1 & 0xFF00) | ((y - (part1 + sOamYFlipOffsets[shape][size] * 8)) & 0xFF);
        }
        oam[1] = a1;
        oam[2] = (*src++ & ~(3 << 10)) | (priority << 10);
    }
    return slot;
}

void CoopDrawPartnerShots(void) {
    struct CoopLink* l = &gCoopLink;
    const struct CoopSamus* p = &l->partner;
    u32 i, n, slot, bg1Priority;

    l->partnerShotOam = 0;
    if (!(l->options & COOP_OPT_SHOW_PARTNER) || !p->valid || p->area != gCurrentArea || p->room != gCurrentRoom) {
        return;
    }
    if (gSubGameMode1 != SUB_GAME_MODE_PLAYING) {
        return;
    }
    n = p->shotCount < COOP_SHOTS ? p->shotCount : COOP_SHOTS;
    bg1Priority = gIoRegistersBackup.BG1CNT & 3;
    slot = gNextOamSlot + l->partnerOamCount;
    for (i = 0; i < n; i++) {
        slot = DrawShot(&p->shot[i], slot, bg1Priority);
    }
    l->partnerShotOam = slot - gNextOamSlot - l->partnerOamCount;
}
