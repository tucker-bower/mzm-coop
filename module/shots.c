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

#include "structs/particle.h"
#include "constants/particle.h"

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

extern void (*const gCoopParticleOriginal[])(struct ParticleEffect*);

/* The partner's effects we show: the ones a Samus makes, which the other game doesn't (an
 * enemy's death or freezing it plays itself, as shared enemies die and freeze there too). */
static boolu32 Shown(u32 effect) {
    return (effect >= PE_SHOOTING_BEAM_LEFT && effect <= PE_CHARGED_PISTOL_TRAIL) ||
           (effect >= PE_HITTING_SOMETHING_WITH_NORMAL_BEAM && effect <= PE_HITTING_SOMETHING_WITH_FULL_BEAM) ||
           effect == PE_CHARGING_BEAM;
}

/* Wraps every particle effect's function: it sets the frame ParticleDraw then draws, which a
 * particle doesn't keep. Noted per slot (in the bank's RAM) for our presence. */
void CoopParticle(struct ParticleEffect* p) {
    u32 slot = p - gParticleEffects;

    gCoopParticleOriginal[p->effect](p);
    if (slot < MAX_AMOUNT_OF_PARTICLES) {
        EXT32(COOP_EXT_PARTICLE_FRAMES + slot * 8) = (u32) gCurrentParticleEffectOamFramePointer;
        EXT32(COOP_EXT_PARTICLE_FRAMES + slot * 8 + 4) = p->effect;
    }
}

/* Our effects, for the partner's game: positions in the room (none of ours is fixed to the screen). */
static void WriteParticles(struct CoopSamus* s) {
    const struct ParticleEffect* p;
    struct CoopShot* o;
    u32 i, n = 0, frame;

    for (i = 0; i < MAX_AMOUNT_OF_PARTICLES && n < COOP_PARTICLES; i++) {
        p = &gParticleEffects[i];
        if (!(p->status & PARTICLE_STATUS_EXISTS) || (p->status & (PARTICLE_STATUS_NOT_DRAWN | PARTICLE_STATUS_ABSOLUTE_POSITION)) || !Shown(p->effect)) {
            continue;
        }
        frame = EXT32(COOP_EXT_PARTICLE_FRAMES + i * 8);
        if (EXT32(COOP_EXT_PARTICLE_FRAMES + i * 8 + 4) != p->effect || frame < ROM_START || frame >= ROM_END) {
            continue; /* not run since it was made: no frame yet */
        }
        o = &s->particle[n++];
        o->frame = COOP_SHOT(frame, p->status);
        o->x = p->xPosition;
        o->y = p->yPosition;
    }
    s->particleCount = n;
}

void CoopWriteShots(struct CoopSamus* s) {
    struct ProjectileData* p;
    u32 n = 0;

    for (p = gProjectileData; p < gProjectileData + MAX_AMOUNT_OF_PROJECTILES; p++) {
        if ((p->status & (PROJ_STATUS_EXISTS | PROJ_STATUS_NOT_DRAWN)) != PROJ_STATUS_EXISTS || p->pOam == NULL) {
            continue;
        }
        s->shot[n].frame = COOP_SHOT(p->pOam[p->currentAnimationFrame].pFrame, p->status);
        s->shot[n].x = p->xPosition;
        s->shot[n].y = p->yPosition;
        n++;
    }
    s->shotCount = n;
    WriteParticles(s);
}

/* One shot, as ProjectileDraw does it, as the bank's objects (D49), from the game's own tiles
 * and palettes. */
static void DrawShot(const struct CoopShot* s, u32 bg1Priority) {
    const u16* src = COOP_SHOT_FRAME(s);
    u32 status = COOP_SHOT_STATUS(s);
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
    if (status & PROJ_STATUS_X_FLIP) {
        flags |= COOP_EXT_LIST_XFLIP;
    }
    if (status & PROJ_STATUS_Y_FLIP) {
        flags |= COOP_EXT_LIST_YFLIP;
    }
    CoopExtList(src, x, y, flags, COOP_EXT_LOOK(0, (status & PROJ_STATUS_ABOVE_BG1) ? 0 : bg1Priority + 1, 0, 0));
}

/* One effect, as ParticleDraw does it. */
static void DrawParticle(const struct CoopShot* s, u32 onTop) {
    const u16* src = COOP_SHOT_FRAME(s);
    u32 status = COOP_SHOT_STATUS(s);
    s32 x, y;
    u32 priority = 0;

    if ((u32) src < ROM_START || (u32) src >= ROM_END || ((u32) src & 1)) {
        return;
    }
    x = SUB_PIXEL_TO_PIXEL_(s->x) - SUB_PIXEL_TO_PIXEL(gBg1XPosition);
    y = SUB_PIXEL_TO_PIXEL_(s->y) - SUB_PIXEL_TO_PIXEL(gBg1YPosition);
    if (x < -64 || x > SCREEN_SIZE_X + 64 || y < -64 || y > SCREEN_SIZE_Y + 64) {
        return;
    }
    if (status & PARTICLE_STATUS_LOW_BG_PRIORITY) {
        priority = onTop ? 1 : 2;
    }
    CoopExtList(src, x, y, COOP_EXT_LIST_GAME | ((status & PARTICLE_STATUS_X_FLIP) ? COOP_EXT_LIST_XFLIP : 0),
                COOP_EXT_LOOK(0, priority, 0, 0));
}

void CoopDrawPartnerShots(void) {
    struct CoopLink* l = &gCoopLink;
    const struct CoopSamus* p = &l->partner;
    u32 i, n, effects, first, bg1Priority;

    l->partnerShotOam = 0;
    if (!(l->options & COOP_OPT_SHOW_PARTNER) || !p->valid || p->area != gCurrentArea || p->room != gCurrentRoom) {
        return;
    }
    if (!CoopDrawingPartner()) {
        return;
    }
    n = p->shotCount < COOP_SHOTS ? p->shotCount : COOP_SHOTS;
    effects = p->particleCount < COOP_PARTICLES ? p->particleCount : COOP_PARTICLES;
    bg1Priority = gIoRegistersBackup.BG1CNT & 3;
    if (n == 0 && effects == 0) {
        return;
    }
    first = CoopExtCount();
    if (p->beamLook != CoopBeamLook()) {
        LoadPartnerBeam(p->beamLook);
    }
    for (i = 0; i < n; i++) {
        DrawShot(&p->shot[i], bg1Priority);
    }
    for (i = 0; i < effects; i++) {
        DrawParticle(&p->particle[i], p->onTop);
    }
    CoopExtRemap(0, 0, 0, 0);
    CoopExtFlush();
    l->partnerShotOam = CoopExtCount() - first;
}
