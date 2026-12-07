# Design: Partner's Sounds (M7, #22)

Hear your partner's Samus sounds — exact beam shots, charged beams, missiles, bombs, jumps, landings, morphs, ledge grabs, damage, and drop pickups — inside your game when you share a room, attenuated by distance.

## Options Considered
1. **Capture from `partner_body.c` simulation:** Only hears movement sounds (not projectiles, bomb explosions, pickups, or damage), risks double-triggering on rollback rewinds, and goes silent when rollback/partner body is disabled.
2. **Authoritative SFX capture from `gSoundQueue[2..8]` in `CoopVBlank()` (Recommended, D71):**
   - `agbmain` runs `UpdateAudio()` at the top of each frame, then `CoopFrame()` + `InGameMainLoop()`, then VBlank (`CoopVBlank()`).
   - Inside `CoopVBlank()`, `gSoundQueue[2..8]` still holds every local SFX queued during `InGameMainLoop()` before `UpdateAudio()` drains it next frame.
   - `CoopSoundsCapture()` matches queued headers against a strict whitelist of one-shot Samus, weapon, and drop-pickup sound IDs (excluding music, enemy/boss sounds, footsteps, low-health beeps, and continuous loops), writing up to 2 IDs (`sfx[2]`) and bumping `sfxSeq` in `CoopSamus`.
   - `CoopSoundsPlay()` runs immediately *after* `CoopSoundsCapture()` in `CoopVBlank()`, guaranteeing partner sounds are never echoed back to the partner.
   - `CoopSoundsFrame()` runs in `CoopFrame()` and scales active partner SFX track volume via MZM's own `unk_3058()` (`pVariables->unk_5`, where `0x40` = 100%) based on Chebyshev pixel distance (`<= 120 px`: `0x2C`, `<= 240 px`: `0x20`, `<= 400 px`: `0x14`, `> 400 px`: silent).

## Safeguards
- **Same room only:** Never plays when `p->area != gCurrentArea || p->room != gCurrentRoom`; syncs `lastPartnerSfxSeq` silently on room entry so stale sounds never fire on transition.
- **Local priority:** Never queues a partner sound onto a track where `gSoundQueue[track].exists & 3` is already set by local Samus this frame, and never touches music tracks `0..1`.
- **No loops / no spam:** Continuous looping sounds (beam charge loops, missile thrust, liquid/room damage, low-health beep) and footsteps are excluded.
- **User setting:** *Your settings → Sound → Partner's sounds* (`partnerSounds`, default On; automatically suppressed on couch when *Couch sound* is set to *Both* so sounds never double-play).

## Acceptance Criteria (`harness/tests/sounds.ts`)
1. When B fires a beam shot or jumps in the same room near A, A's game queues and plays that exact sound ID with attenuated volume (`< 0x40`) and increments `partnerSoundsPlayed`.
2. When B is in a different room or > 400 px away, A plays nothing (`partnerSoundsPlayed == 0`).
3. A does not echo B's played sound back to B (`B.partnerSoundsPlayed == 0`).
4. Turning *Partner's sounds* off silences partner SFX completely.
5. Local Samus sounds on the same track are never clobbered by a simultaneous partner sound.
