/* The partner's shots: their projectiles, drawn in this game.
 *
 * Each frame we publish our projectiles with our presence: where each is, and its OAM
 * frame (a ROM pointer, valid in both games, which run the same ROM: D9). Each vblank we
 * draw the partner's after the partner's Samus, as ProjectileDraw would, in the extension
 * bank (D49), from this game's tiles: missiles and bombs are in the common sprite graphics,
 * and beams load into the same place for everyone (ProjectileLoadGraphics). When the
 * partner's beam isn't ours (a beam switched off, upgrades not shared, the Zero Suit's
 * pistol), the bank gets a copy of our beam tiles and sprite palettes with theirs loaded,
 * as ProjectileLoadGraphics would load it, and their shots are drawn from that (OP_REMAP).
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
#include "constants/samus.h"
#include "structs/samus.h"
#include "data/projectile_data.h"

#define BEAM_LOOK_SUITLESS 0x80
#define BEAM_BITS (BBF_LONG_BEAM | BBF_ICE_BEAM | BBF_WAVE_BEAM | BBF_PLASMA_BEAM)
#define BEAM_VRAM (VRAM_BASE + 0x11000) /* the beams' four rows of OBJ VRAM (2D): tiles 128-255 */
#define BEAM_TILE_LO 128
#define BEAM_TILE_HI 256
#define BEAM_PALETTE 2                 /* the beams' OBJ palette, its first 6 colours */

/* What ProjectileLoadGraphics loads for this game: the pistol, or the beams that show. */
u32 CoopBeamLook(void) {
    if (gEquipment.suitType == SUIT_SUITLESS) {
        return BEAM_LOOK_SUITLESS;
    }
    return gEquipment.beamBombsActivation & BEAM_BITS;
}

/* ProjectileLoadGraphics's choice: four pieces (each the first 16 tiles of a row) and the
 * palette row. */
static const u8* const* BeamGfx(u32 look, u32* row) {
    static const u8* const pistol[4] = { sPistolGfx_Top, sPistolGfx_Bottom, sPistolGfx_Charged_Top, sPistolGfx_Charged_Bottom };
    static const u8* const plasma[4] = { sPlasmaBeamGfx_Top, sPlasmaBeamGfx_Bottom, sPlasmaBeamGfx_Charged_Top, sPlasmaBeamGfx_Charged_Bottom };
    static const u8* const wave[4] = { sWaveBeamGfx_Top, sWaveBeamGfx_Bottom, sWaveBeamGfx_Charged_Top, sWaveBeamGfx_Charged_Bottom };
    static const u8* const ice[4] = { sIceBeamGfx_Top, sIceBeamGfx_Bottom, sIceBeamGfx_Charged_Top, sIceBeamGfx_Charged_Bottom };
    static const u8* const lng[4] = { sLongBeamGfx_Top, sLongBeamGfx_Bottom, sLongBeamGfx_Charged_Top, sLongBeamGfx_Charged_Bottom };
    static const u8* const normal[4] = { sNormalBeamGfx_Top, sNormalBeamGfx_Bottom, sNormalBeamGfx_Charged_Top, sNormalBeamGfx_Charged_Bottom };

    if (look & BEAM_LOOK_SUITLESS) {
        *row = 5;
        return pistol;
    }
    if (look & BBF_PLASMA_BEAM) {
        *row = look & BBF_ICE_BEAM ? 2 : 4;
        return plasma;
    }
    if (look & BBF_WAVE_BEAM) {
        *row = look & BBF_ICE_BEAM ? 2 : 3;
        return wave;
    }
    if (look & BBF_ICE_BEAM) {
        *row = 2;
        return ice;
    }
    *row = look & BBF_LONG_BEAM ? 1 : 0;
    return look & BBF_LONG_BEAM ? lng : normal;
}

/* The partner's beam, loaded into the bank's copy of ours; their shots are drawn from it. */
static void LoadPartnerBeam(u32 look) {
    u32 i, row, base = COOP_EXT_VRAM + COOP_EXT_BEAM_ROW * 32 * 32;
    const u8* const* gfx = BeamGfx(look, &row);

    CoopExtCopy((const void*) BEAM_VRAM, base, 4 * 32 * 32);
    for (i = 0; i < 4; i++) {
        /* The pistol's top is half a piece: the charge gauge's tiles stay (as the game's) */
        CoopExtCopy(gfx[i], base + i * 32 * 32, (look & BEAM_LOOK_SUITLESS) && i == 0 ? 256 : 512);
    }
    CoopExtCopy((const void*) PALRAM_OBJ, COOP_EXT_PALETTE + COOP_EXT_GAME_PALETTES * 32, 16 * 32);
    CoopExtCopy(sBeamPal + row * 16, COOP_EXT_PALETTE + (COOP_EXT_GAME_PALETTES + BEAM_PALETTE) * 32, 6 * 2);
    CoopExtRemap(BEAM_TILE_LO, BEAM_TILE_HI, COOP_EXT_BEAM_ROW * 32, COOP_EXT_GAME_PALETTES);
}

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
    if (n == 0) {
        return;
    }
    first = CoopExtCount();
    if (p->beamLook != CoopBeamLook()) {
        LoadPartnerBeam(p->beamLook);
    }
    for (i = 0; i < n; i++) {
        DrawShot(&p->shot[i], bg1Priority);
    }
    CoopExtRemap(0, 0, 0, 0);
    CoopExtFlush();
    l->partnerShotOam = CoopExtCount() - first;
}
