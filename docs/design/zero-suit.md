# Design: Zero Suit Section & Chozodia Together (M6, #16)

After Mother Brain's escape, Samus's gunship is shot down and she wakes up in Chozodia in the Zero Suit (`SUIT_SUITLESS`) with only the paralyzer pistol until completing the Ruins Test (Room 42) and receiving the Fully Powered Suit (`SUIT_FULLY_POWERED`), followed by Mecha Ridley and the final Chozodia escape.

## What already works
- **Crashing together (D46, `module/escape.c`):** The first player to board the gunship waits inside until the partner boards too; both launch into `GM_TOURIAN_ESCAPE`, crash into Chozodia, and become `SUIT_SUITLESS` together.
- **Ruins Test together (D62, `module/bosses.c`, `harness/tests/ruins_test.ts`):** Entering brings both into Room 42, either player can trigger the test, guest pistol hits count, and either stepping into the reflection puts both in place to receive the Fully Powered Suit.
- **Mothership arrival & final escape (D35, D46, D64):** `CUTSCENE_MECHA_RIDLEY_SEES_SAMUS` is shared (`ON_THE_WAY`), Space Pirates and Black Space Pirates are in `COOP_SHARED_LIST`, and the escape ship in Room 48 waits for both players before takeoff.

## Gaps to design & close

### 1. Chozodia stealth alarms (`gAlarmTimer`)
When Samus trips a security laser, searchlight, or Space Pirate alert, MZM sets `gAlarmTimer = ALARM_TIMER_ACTIVE_TIMER` (480 frames = 8 s), closing security gates, disabling lasers/save stations/map stations, flashing the room palette, switching music, and alerting pirates.

- **Option A (Recommended, `agent-default` D69): Shared ship-wide alarm in Chozodia.** While both players are in `AREA_CHOZODIA`, either player triggering an alarm raises `gAlarmTimer` in both games.
  - *Pros:* Same-room security gates, lasers, and alerted pirates match between both games; adds genuine co-op stealth tension ("don't trip the laser!").
  - *Cons:* One player tripping a laser in another room also closes gates and temporarily disables save stations for the partner for 8 seconds.
- **Option B: Same-room only alarm sync.** Only sync `gAlarmTimer` when both players are in the same Chozodia room.
  - *Pros:* Less cross-room disruption when split up.
  - *Cons:* Walking through a door into a partner's alerted room still feels inconsistent; ship-wide alarm is canonical in MZM.
- **Option C: Local-only alarms.** Never sync `gAlarmTimer`.
  - *Cons:* Breaks same-room parity (gates closed for one player, open for the other; pirates chasing one while idle for the other).

**Implementation (anti-ping-pong):** Carry `alarmHalf = (gAlarmTimer + 1) >> 1` (0..240, fits in `CoopSamus`'s existing 1-byte padding with zero wire growth). In `CoopFrame` while both players are in `AREA_CHOZODIA`, sync `gAlarmTimer = theirs` only when `(gAlarmTimer == 0 && theirs > 30)` or `(gAlarmTimer != 0 && theirs > gAlarmTimer + 60)`. The 30-frame floor avoids tail re-triggers as the timer hits 0 under up to 500 ms RTT; the 60-frame hysteresis prevents ping-pong loops while still propagating fresh re-triggers.

### 2. Chozodia cutscenes (`web/src/link/together.ts`)
- Add `CUTSCENE_BEFORE_RUINS_TEST` to `ON_THE_WAY` (it is a `CUTSCENE_TYPE_BETWEEN_GAMEPLAY` cutscene triggered by `connection.c` entering Room 42). Both players now watch the Chozo mural scene and enter the Ruins Test together instead of the pulled partner skipping it.
- Add `CUTSCENE_GETTING_FULLY_POWERED` to `IN_ROOM` (it is a `CUTSCENE_TYPE_IN_GAMEPLAY` cutscene triggered after the Ruins Test). Both players exit the Fully Powered Suit cutscene and regain control together.

### 3. Pending abilities across Zero Suit (`module/progress.c`)
`CoopGrantAbilities` returns early while `gEquipment.suitType == SUIT_SUITLESS` so partner gear doesn't leak into the stealth section. Previously those commands were silently dropped.
- **Fix:** Buffer `pendingAbilities[4]` in `gCoopState` (in `COOP_EXT_RAM`) while `SUIT_SUITLESS`, and automatically apply them in `CoopProgressReport` as soon as `gSubGameMode1 == SUB_GAME_MODE_PLAYING && gEquipment.suitType != SUIT_SUITLESS` (right after the Fully Powered Suit screen ends).

### 4. Cross-suit L-warp guard (`module/world.c`)
If one player is `SUIT_SUITLESS` and the other is suited (e.g., after a reconnect or asymmetric state), L-warping across suit states can strand a suitless Samus in Zebes without Morph Ball or missiles.
- **Fix:** Refuse L-warp in `Reachable()` when `(gEquipment.suitType == SUIT_SUITLESS) != (p->suitType == SUIT_SUITLESS)`.

### 5. Zero Suit revive & Chozodia save stations
- `Revive()` keeps `gEquipment.suitType == SUIT_SUITLESS`, sets `SPOSE_STANDING`, refills `currentEnergy = maxEnergy` (matching Chozodia save platforms, since MZM keeps E-Tank capacity while suitless), and gives 120 frames of invincibility beside the partner.
- Chozodia save stations (`PSPRITE_SAVE_PLATFORM_CHOZODIA`) spawn `MESSAGE_SAVE_PROMPT` -> `SSPRITE_SAVE_YES_NO_CURSOR` (pose `0x43`), which `module/save.c` already detects for joint saves.

## Risks
- If one player triggers an alarm repeatedly while the other is trying to save in Chozodia, the save station stays disabled (`gAlarmTimer != 0`) for 8 seconds. Reversible via D69 if playtesters prefer same-room-only alarms.

## Acceptance criteria (tested in `harness/tests/zero_suit.ts`)
1. **Shared Chozodia alarm:** When one player triggers `gAlarmTimer` (e.g., via a security laser or alert) in Chozodia, the partner's `gAlarmTimer` activates, security gates close in both games, and the alarm expires cleanly in both games without ping-ponging back on.
2. **Zero Suit revive:** Dying while `SUIT_SUITLESS` in Chozodia revives beside the partner, keeping `SUIT_SUITLESS`, refilling energy, and granting invincibility.
3. **Pending abilities across Zero Suit:** An ability granted while `SUIT_SUITLESS` is withheld during stealth and automatically granted once `suitType` returns to `SUIT_FULLY_POWERED`.
4. **Ruins Test cutscenes together:** Entering Room 42's door plays `CUTSCENE_BEFORE_RUINS_TEST` for both (`ON_THE_WAY`), and `CUTSCENE_GETTING_FULLY_POWERED` is tracked as a shared `IN_ROOM` cutscene.
5. **Cross-suit L-warp refused & Chozodia joint save:** Pressing L on the map to warp from `SUIT_SUITLESS` to a suited partner is refused; saving at a Chozodia save station (`Room 4`) triggers a joint save in the partner's game.
