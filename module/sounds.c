/* Partner's sounds (#22, D71, docs/design/partner-sounds.md): hear your partner's Samus
 * sounds (shots by beam, missiles, bombs, jumps, landings, morphs, damage, drop pickups)
 * in your game when you share a room, quieter by distance and never clobbering your own.
 *
 * Frame order in agbmain:
 *   UpdateAudio() -> CoopFrame() -> InGameMainLoop() -> VBlank (CoopVBlank)
 * So inside CoopVBlank, gSoundQueue[2..8] holds only the sounds local play queued this frame:
 *   1. CoopSoundsCapture() scans gSoundQueue[2..8] for whitelisted one-shot Samus SFX and
 *      publishes up to 2 IDs + a sequence number into gCoopLink.self.
 *   2. CoopSoundsPlay() then queues new partner SFX onto idle tracks (zero echo possible,
 *      zero local clobbering) and records the distance-attenuated target volume.
 *   3. Next frame in CoopFrame(), CoopSoundsFrame() applies the distance volume via MZM's
 *      own track volume setter (unk_3058) while that partner sound plays.
 */
#include "module.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "audio_wrappers.h"
#include "constants/audio.h"
#include "constants/game_state.h"
#include "data/audio.h"
#include "structs/audio.h"
#include "structs/connection.h"
#include "structs/game_state.h"
#include "structs/room.h"
#include "structs/samus.h"

#define MAX_AUDIBLE_PX 400
#define NEAR_PX 120
#define MID_PX 240
#define VOL_NEAR 0x2C /* ~69% of MZM's 0x40 full track volume */
#define VOL_MID 0x20  /* 50% */
#define VOL_FAR 0x14  /* ~31% */

/* One-shot Samus, weapon, and drop-pickup SFX only. Excludes music, enemies, footsteps,
 * low-health beeps, and continuous loops (charge loops, missile thrust) that rely on SoundStop. */
static boolu32 IsPartnerSound(u32 id) {
    if (id >= SOUND_SPIN_JUMP && id <= SOUND_HURT) {
        return TRUE;
    }
    if (id >= SOUND_GETTING_SMALL_ENERGY_DROP && id <= SOUND_SHINESPARK_COLLISION) {
        return TRUE;
    }
    if (id >= SOUND_WATER_SPIN_JUMP && id <= SOUND_WATER_MOVEMENT_WALL_JUMP) {
        return TRUE;
    }
    if (id >= SOUND_SUITLESS_SPIN_JUMP && id <= SOUND_CHARGED_PISTOL_SHOT) {
        return TRUE;
    }
    if (id == SOUND_SUITLESS_LANDING_ON_WET_GROUND) {
        return TRUE;
    }
    if (id >= SOUND_BEAM_SHOT && id <= SOUND_BEAM_PLASMA_WAVE_LONG_ICE_SHOT) {
        return TRUE;
    }
    if (id >= SOUND_CHARGED_BEAM_SHOT && id <= SOUND_CHARGED_BEAM_PLASMA_WAVE_LONG_ICE_SHOT) {
        return TRUE;
    }
    if (id == SOUND_MISSILE_SHOT || id == SOUND_MISSILE_EXPLOSION ||
        id == SOUND_SUPER_MISSILE_SHOT || id == SOUND_SUPER_MISSILE_EXPLOSION ||
        id == SOUND_BOMB_SET || id == SOUND_BOMB_EXPLOSION || id == SOUND_POWER_BOMB_SET) {
        return TRUE;
    }
    return FALSE;
}

static u16 MatchHeaderInRange(const u8* hdr, u32 lo, u32 hi) {
    u32 id;
    for (id = lo; id <= hi; id++) {
        if (sSoundDataEntries[id].pHeader == hdr) {
            return (u16) id;
        }
    }
    return 0;
}

/* Maps a queued sound header pointer back to its whitelisted Sound ID (0 if not whitelisted). */
static u16 MatchPartnerHeader(const u8* hdr) {
    u16 id;

    if (hdr == NULL) {
        return 0;
    }
    if ((id = MatchHeaderInRange(hdr, SOUND_BEAM_SHOT, SOUND_BEAM_PLASMA_WAVE_LONG_ICE_SHOT)) != 0) return id;
    if ((id = MatchHeaderInRange(hdr, SOUND_CHARGED_BEAM_SHOT, SOUND_CHARGED_BEAM_PLASMA_WAVE_LONG_ICE_SHOT)) != 0) return id;
    if ((id = MatchHeaderInRange(hdr, SOUND_SPIN_JUMP, SOUND_HURT)) != 0) return id;
    if ((id = MatchHeaderInRange(hdr, SOUND_GETTING_SMALL_ENERGY_DROP, SOUND_SHINESPARK_COLLISION)) != 0) return id;
    if ((id = MatchHeaderInRange(hdr, SOUND_SUITLESS_SPIN_JUMP, SOUND_CHARGED_PISTOL_SHOT)) != 0) return id;
    if ((id = MatchHeaderInRange(hdr, SOUND_WATER_SPIN_JUMP, SOUND_WATER_MOVEMENT_WALL_JUMP)) != 0) return id;
    if ((id = MatchHeaderInRange(hdr, SOUND_MISSILE_SHOT, SOUND_POWER_BOMB_SET)) != 0 && IsPartnerSound(id)) return id;
    if (sSoundDataEntries[SOUND_SUITLESS_LANDING_ON_WET_GROUND].pHeader == hdr) return SOUND_SUITLESS_LANDING_ON_WET_GROUND;
    return 0;
}

/* In CoopVBlank (before CoopSoundsPlay): captures local Samus SFX queued during InGameMainLoop. */
void CoopSoundsCapture(void) {
    struct CoopSamus* s = &gCoopLink.self;
    u32 t, n = 0;
    u16 out[COOP_PARTNER_SFX];

    if (gMainGameMode != GM_INGAME || gSubGameMode1 != SUB_GAME_MODE_PLAYING) {
        return;
    }
    out[0] = 0;
    out[1] = 0;
    for (t = 2; t < 9 && n < COOP_PARTNER_SFX; t++) {
        u16 id;
        if (gSoundQueue[t].exists != 1) {
            continue;
        }
        id = MatchPartnerHeader(gSoundQueue[t].pHeader);
        if (id != 0) {
            out[n++] = id;
        }
    }
    if (n != 0) {
        s->sfx[0] = out[0];
        s->sfx[1] = out[1];
        s->sfxSeq++;
    }
}

/* In CoopVBlank (after CoopSoundsCapture): queues new partner SFX in our room, attenuated by distance. */
void CoopSoundsPlay(void) {
    const struct CoopLink* l = &gCoopLink;
    const struct CoopSamus* p = &l->partner;
    struct CoopState* st = &gCoopState;
    boolu32 sameRoom;
    s32 dx, dy;
    u32 dist, k;
    u8 vol;

    if (gMainGameMode != GM_INGAME || gSubGameMode1 != SUB_GAME_MODE_PLAYING) {
        st->partnerSfxSynced = 0;
        return;
    }
    sameRoom = p->valid && p->area == gCurrentArea && p->room == gCurrentRoom;
    if (!sameRoom) {
        st->partnerSfxSynced = 0;
        return;
    }
    if (!st->partnerSfxSynced) {
        st->partnerSfxSynced = 1;
        st->lastPartnerSfxSeq = p->sfxSeq; /* don't replay stale sounds from before we met */
        return;
    }
    if (p->sfxSeq == st->lastPartnerSfxSeq) {
        return;
    }
    st->lastPartnerSfxSeq = p->sfxSeq;
    if (!(l->options & COOP_OPT_PARTNER_SOUNDS)) {
        return;
    }
    dx = (s32) gSamusData.xPosition - (s32) p->data.xPosition;
    dy = (s32) gSamusData.yPosition - (s32) p->data.yPosition;
    if (dx < 0) dx = -dx;
    if (dy < 0) dy = -dy;
    dist = (u32) ((dx > dy ? dx : dy) >> 2); /* sub-pixels -> pixels */
    if (dist > MAX_AUDIBLE_PX) {
        return;
    }
    vol = dist <= NEAR_PX ? VOL_NEAR : (dist <= MID_PX ? VOL_MID : VOL_FAR);

    for (k = 0; k < COOP_PARTNER_SFX; k++) {
        u16 id = p->sfx[k];
        u32 track;
        if (id == 0 || id >= SOUND_COUNT || !IsPartnerSound(id)) {
            continue;
        }
        track = sSoundDataEntries[id].trackGroundNumber;
        if (track < 2 || track >= 9) {
            continue;
        }
        if (gSoundQueue[track].exists & 3) {
            continue; /* local Samus queued a sound on this track this frame: never clobber it */
        }
        SoundPlay(id);
        st->partnerSfxVol[track] = vol;
        st->partnerSfxHdr[track] = sSoundDataEntries[id].pHeader;
        st->partnerSoundsPlayed++;
    }
}

/* In CoopFrame: keeps active partner SFX tracks attenuated to their distance volume. */
void CoopSoundsFrame(void) {
    struct CoopState* st = &gCoopState;
    u32 t;

    for (t = 2; t < 9; t++) {
        struct TrackData* tr;
        if (st->partnerSfxVol[t] == 0) {
            continue;
        }
        tr = sMusicTrackDataRom[t].pTrack;
        if ((tr->flags & 2) && tr->pHeader == st->partnerSfxHdr[t]) {
            unk_3058(tr, 0xFFFF, (u16) st->partnerSfxVol[t] << 2);
        } else if (!(gSoundQueue[t].exists & 3)) {
            st->partnerSfxVol[t] = 0;
            st->partnerSfxHdr[t] = NULL;
        }
    }
}
