# Design: Partner as a Real Second Samus (M5, #10)

## Goal

Run the partner's Samus in your game using MZM's own Samus update and collision code (`SamusUpdate`, `SamusUpdateHitboxMovingDirection`, `SamusUpdateGraphicsOam`, `SamusUpdatePalette`), driven by the partner's button stream, with the authoritative presence record (`CoopLink.partner`) as truth and drift fallback.

This replaces the passive puppet drawing in `module/partner.c` during normal same-room play and creates the simulatable entity that rollback (#11) rewinds and re-runs over high-latency connections.

## Options Considered

### Option A (Recommended): Swap-in Samus State in `COOP_EXT_RAM` + Pure Collision Wrapper

- Keep a second copy of Samus's IWRAM state (`struct CoopSamusSnap`, ~668 bytes) in `module/partner_body.c` `.bss` (`COOP_EXT_RAM`, 0 wait states, ~255 KB free after #41).
- Each frame in `CoopFrame()` (when both players are in the same room and in normal controllable play), save local Samus + audio queue/track headers + shared scratch globals, swap the partner's body in, feed their GBA buttons (`gButtonInput` / `gChangedInput`), run MZM's own `SamusUpdate()` + side-effect-free collision step + `SamusUpdateGraphicsOam()` / `SamusUpdatePalette()`, save the partner's body back, and restore local state.
- Attach an 8-frame redundant button history (`u16 buttons[8]`, 16 bytes) to each `Fast.PRES` packet so burst packet loss never drops a jump, morph, or wall-jump edge.
- Keep `CoopLink.partner` untouched as authoritative truth: if the body's position at `authSeq` drifts past a threshold (default 48 px = 192 sub-pixels) or misses an externally-triggered pose (enemy knockback, bomb bounce, grab), reseed the body from `CoopLink.partner`.
- Fall back transparently to drawing from `CoopLink.partner` whenever the body is inactive (door fades, elevators, save/map stations, cutscenes, dying, or `mode == 0`).

### Option B: Re-implement Samus Physics in C or TypeScript

- Re-writing MZM's 8,371-line `samus.c` (slopes, morph bounce, power grip, wall-jump timing, shinespark, liquid physics, animation frames) in parallel code would inevitably diverge on edge cases and duplicate ROM OAM/GFX selection tables. Rejected.

### Option C: Full-Emulator Dual-Instance Rollback

- Running a second full mGBA instance for the partner's game fails because two games receive different link/enemy/RNG timings (D65) and doubles emulator RAM/CPU cost. Rejected.

## State & Side-Effect Isolation

Audit of all 33 globals and 12 external functions referenced in `.env/src/mzm/src/samus.c` and `.env/src/mzm/src/clipdata.c`:

| Category | Symbols | Isolation Strategy |
|---|---|---|
| Partner body state (swapped) | `gSamusData`, `gSamusDataCopy`, `gSamusWeaponInfo`, `gSamusEcho`, `gScrewSpeedAnimation`, `gSamusHazardDamage`, `gSamusEnvironmentalEffects[5]`, `gSamusPhysics`, `gPreviousXPosition`, `gPreviousYPosition`, `gPreventMovementTimer`, `gSamusOnTopOfBackgrounds`, `gUnk_03004FC9`, `gSamusPalette`, `gSamusPaletteSize` | Saved/restored via 0-wait-state `CoopCopy32` in `COOP_EXT_RAM` |
| Equipment | `gEquipment` | Built from partner's `suitType`, `beamBombsActivation`, `suitMiscActivation` with `currentEnergy = 999` (prevents hazard death/dying mode); local `gEquipment` restored immediately |
| Inputs & frame counter | `gButtonInput`, `gChangedInput`, `gFrameCounter8Bit` | Fed from partner's button stream (`changed = buttons & ~prevButtons`) and partner's `frame8`; restored immediately |
| Audio (`SoundPlay/Stop/Fade`) | `gSoundQueue[9]` (72 B), `sMusicTrackDataRom[0..8].pTrack->pHeader` (9 ptrs) | Save `gSoundQueue` and track `pHeader` pointers, temporarily set `pTrack->pHeader = NULL` so `StopOrFadeSound` cannot stop/fade local audio, restore after step. `StopAllMusicAndSounds` only runs in `SPOSE_DYING`, which the body never steps. |
| Room block mutations | `BlockSamusApplyScrewSpeedboosterDamageToEnvironment` | Skipped when screw/speedboost is active by calling the exact same read-only ROM collision helpers (`SamusCheckTopCollision`, `SamusCheckLandingCollision`, `SamusCheckWalkingSidesCollision`, `unk_5AD8`, `SamusCheckStandingOnGroundCollision`) directly; `room_blocks.ts` / `never_reform.ts` remain authoritative for block breaks |
| Scratch / mode globals | `gCurrentAffectingClipdata`, `gLastElevatorUsed`, `gScreenShakeX`, `gScreenShakeY`, `gDisableScrolling`, `gMonochromeBgFading`, `gSubGameMode1`, `gMainGameMode` | Saved before step and restored immediately after |
| Projectiles | `gSamusWeaponInfo.newProjectile` | Cleared after each body step so `ProjectileUpdate` never spawns local projectiles from the partner; `shots.c` continues drawing partner projectiles |

## Frame Alignment

In MZM's main loop (`agbmain.c`), `UpdateInput()` runs before `CoopFrame()`, which runs before `InGameHandler()` (`SamusUpdate`). Therefore, when Player B writes `l->self` during frame `S`:
- `self.data` is Player B's Samus state **entering** frame `S` (the result of frame `S - 1`).
- `self.buttons` is Player B's `gButtonInput` **for** frame `S`.

On Player A:
- Seeding the partner body from `l->partner` (at `authSeq`) initializes the body at frame `authSeq - 1`.
- Stepping frame `authSeq` with `buttons[authSeq & 15]` advances the body to the exact post-frame-`authSeq` state.
- When `authSeq + 1` arrives on the next frame, `l->partner.data` is Player B's post-frame-`authSeq` state, giving an exact 0-frame-skew comparison for drift checking and rollback verification.

## Risks & Mitigations

1. **External velocity/pose changes (enemy hits, bomb bounces, slopes/crumble blocks):**
   - *Mitigation:* Compare body state at `authSeq` against `l->partner.data`; reseed immediately if error exceeds 48 px (192 sub-px), if the partner entered an externally-triggered pose (hurt/knockback/grabbed), or when both are idle and drift exceeds 2 px.
2. **CPU budget in heavy rooms (Kraid boss fight):**
   - *Mitigation:* `partner_body.c` runs inside the 0-wait-state FAST window (D51) with `COOP_EXT_RAM` at 0 wait states. Verified against `bosses: neither game lags in Kraid's fight` (<= 12 lag frames / 600).
3. **Wire / mailbox compatibility:**
   - *Mitigation:* Bump `COOP_VERSION` to 25 and `PROTOCOL` to 13 (as `PRES` appends 16 bytes of redundant button history). `CoopLink` grows by ~88 bytes, well within `COOP_MAILBOX_MAX = 0xD00`.

## Acceptance Criteria

1. **Physics fidelity (`harness/tests/partner_body.ts`):** Over a scripted route including running, jumping, morphing, rolling, unmorphing, landing, and wall-jumping, the partner body's simulated position matches the partner's own game within 4 px (16 sub-pixels) and matches poses/landings without needing drift snaps.
2. **Zero leakage:** Local Samus's position, pose, equipment, energy, sound queue, screen shake, and room blocks are completely unaffected by the partner body running every frame.
3. **Drift recovery:** If the body's position is forcibly offset past 48 px (192 sub-px), it snaps back to the authoritative presence record within 2 frames.
4. **Fallback:** During door transitions, pauses, or when `partnerBody` mode is disabled, `CoopDrawPartner()` falls back cleanly to `CoopLink.partner` with zero visual glitches.
5. **No regressions:** Full `npm test` suite (including Kraid guest lag budget, `doors`, `presence`, `predict`, `netplay`, `memory`) passes 100%.
