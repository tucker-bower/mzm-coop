/* The partner's shots: their projectiles, drawn in this game.
 *
 * Each frame we publish our projectiles with our presence: where each is, and its OAM
 * frame (a ROM pointer, valid in both games, which run the same ROM: D9). Each vblank we
 * draw the partner's after the partner's Samus, as ProjectileDraw would, in the extension bank (D49). The tiles are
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
#include "ext.h"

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

/* One shot, as ProjectileDraw does it, as the bank's objects (D49), from the game's own tiles
 * and palettes. */
static void DrawShot(const struct CoopShot* s, u32 bg1Priority) {
    const u16* src = s->frame;
    s32 x, y;
    u32 flags = COOP_EXT_LIST_GAME;

    if ((u32) src < ROM_START || (u32) src >= ROM_END || ((u32) src & 1)) {
        return; /* not a frame in the ROM: never read from the partner's word alone */
    }
    x = SUB_PIXEL_TO_PIXEL_(s->x) - SUB_PIXEL_TO_PIXEL(gBg1XPosition);
    y = SUB_PIXEL_TO_PIXEL_(s->y) - SUB_PIXEL_TO_PIXEL(gBg1YPosition);
    if (x < -64 || x > SCREEN_SIZE_X + 64 || y < -64 || y > SCREEN_SIZE_Y + 64) {
        return; /* off our screen: drawing it would wrap round to the other side */
    }
    if (s->status & PROJ_STATUS_X_FLIP) {
        flags |= COOP_EXT_LIST_XFLIP;
    }
    if (s->status & PROJ_STATUS_Y_FLIP) {
        flags |= COOP_EXT_LIST_YFLIP;
    }
    CoopExtList(src, x, y, flags, COOP_EXT_LOOK(0, (s->status & PROJ_STATUS_ABOVE_BG1) ? 0 : bg1Priority + 1, 0, 0));
}

void CoopDrawPartnerShots(void) {
    struct CoopLink* l = &gCoopLink;
    const struct CoopSamus* p = &l->partner;
    u32 i, n, first, bg1Priority;

    l->partnerShotOam = 0;
    if (!(l->options & COOP_OPT_SHOW_PARTNER) || !p->valid || p->area != gCurrentArea || p->room != gCurrentRoom) {
        return;
    }
    if (gSubGameMode1 != SUB_GAME_MODE_PLAYING) {
        return;
    }
    n = p->shotCount < COOP_SHOTS ? p->shotCount : COOP_SHOTS;
    bg1Priority = gIoRegistersBackup.BG1CNT & 3;
    first = CoopExtCount();
    for (i = 0; i < n; i++) {
        DrawShot(&p->shot[i], bg1Priority);
    }
    CoopExtFlush();
    l->partnerShotOam = CoopExtCount() - first;
}
