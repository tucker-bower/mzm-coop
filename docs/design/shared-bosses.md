# Shared bosses (M6)

**Problem.** With shared enemies (M4), each player still fought their own boss. The first answer (D33) shared only its health: two copies of Kraid, each going after its own Samus, one health pool. That doesn't feel like one fight. sotn-coop's model is the goal (owner, D36): **one boss, which you battle together**. It goes after one of you at a time, and its health and your damage come from one Difficulty setting.

## Options

1. **Shared health, two bosses (D33, superseded).** Each game runs its own boss and only hits are exchanged. Each copy chases its own Samus, so the two of you see two different fights.
2. **Copy the whole room from one game.** The guest's game would show what the authority's draws: no background, palette, sound, death or events of its own. Those are a boss's main work (Kraid rising through the floor, Mother Brain's glass, the Zebetites' tiles, each death's events and doors).
3. **One fight, run in both games (chosen).** Room authority as for enemies (D29): the authority's game runs the boss. The guest's game takes the boss's sprites each frame, plus the fight's state outside them, and runs its own frame on top. Its boss then takes the same steps and makes its own side effects, in the guest's game.

## Design

### One boss: room authority, re-simulated

- **Which sprites.** `module/bosses.c` lists the bosses and minibosses: Kraid, Ridley, Mother Brain, Mecha Ridley, Imago, Imago's cocoon, Deorem (both places), Acid Worm, the Zebetites, and the Ruins Test (D62). They're shared slots like any enemy (enemies.c `SharedId`), along with their secondary sprites (parts, spikes, fireballs, eggs, vines…).
- **State outside the sprites.** A boss keeps its fight in `gBossWork`, `gSubSpriteData1` and `gSubSpriteData2` (Kraid's body, Ridley's tail, Mother Brain's eye). While a boss is alive, the authority's snapshot (SNAP) ends with a `CoopBossState` block: that state, which Samus the boss is after, and the authority's frame counters. The guest's module copies it in right after the sprites.
- **The same random numbers.** A sprite's random number comes from the frame counters and its position. On the guest, while its boss AI runs, the counters are the authority's (one frame on from the snapshot's), so the two games roll the same.
- **Hits** go to the authority, as for any shared sprite. Each is applied once, with the game's own damage code, and shows in the guest's game at once. Simultaneous hits count once each.
- **The death.** A kill on either side kills the guest's boss with the game's own `ProjectileDealDamage`. Its AI then plays its own death in its own game and sets its own events. For 45 frames the guest's dying boss isn't overwritten by snapshots (`COOP_SLOT_DYING`), so its death runs to the end.
- **Measured.** The guest's Kraid is within 2 frames of the authority's ≥97% of the time. Lag is a frame on the couch link, plus an occasional extra frame.

### Aggro (SOTN Co-op D62)

- **Who it's after.** The boss goes after one Samus. Every 3 seconds, the authority rolls "Boss aggro" (default 50%) to switch to the other Samus.
- **How it aims.** While the boss is after the partner, its AI runs (`CoopBossAI`, which hooks each boss sprite's AI pointer) with the partner's Samus put in `gSamusData`/`gSamusPhysics`. Your own Samus is put back afterwards. This happens in both games, mirrored: "the partner" is the authority's partner on the authority's side and the guest's own Samus on the guest's side, so both games aim at the same Samus.
- **Hits land on whoever they touch.** Each player is hurt only in their own game.

### Health (SOTN Co-op D25, D213)

- **The amount.** A boss's health is "Enemy health" × the players (`enemyHealth`): with 1, 2, 3 or 4 players, 100%, 200%, 275% or 350% of the per-player figure. With two players on Medium, that's twice the game's own.
- **Players.** Counted as anyone heard in the last 10 s, as in sotn-coop.
- **How it's applied.** Boss AIs compare health with the spawn figure in the game's stats table (Kraid's palette stages, Mecha Ridley's phases), so scaling the sprite alone would bring their phases early. Instead, each boss function's literal pointer to that table is pointed at a row of ours (`gCoopHpWindows`, patched in by `tools/make_patch.ts`, which also checks that no unlisted boss function reads the table). Phases then come at the same share of the health.
- **When it changes.** Never mid-fight: the rows change only when no boss is alive in the room.

- **Deorem** (D42) judges its eye's health against a constant, the game's full health (three missiles), not against the table: "still at full health" (it attacks straight down, and the fight's 30 s don't run), and its thirds. So while Deorem's or its eye's AI runs, `CoopBossAI` shows it the eye's health in the game's scale, by the same share: full is full, anything less is less, and alive stays above 0. Afterwards the real health goes back, unless the AI changed it. No other boss judges health by a constant.

### A boss room's blocks (D42)

A fight changes its room: Ridley's doors and floor, the Acid Worm's pit, Deorem's walls. A partner who comes in after the fight started (going to their partner from the map, D40, or back after stepping out) loads the room as it was.
- **Who asks.** On their first frame in the partner's room as its guest, a player's host asks the room's authority for its blocks (`blocks?`). Since D45 that's every room, and while both are there each room's changes go across live ([shared world](shared-world.md#blocks-d45)).
- **The answer.** The authority's host reads its game's background 1 and clipdata maps and sends them (`blocks`, 2048 cells a message).
- **Only what differs.** The guest's host compares them with its own game's maps, and sends its game each block that differs (`COOP_CMD_BLOCK`). The module sets it with the game's own setters, which redraw it if it's on screen (`module/world.c`).
- **Players who came in together** (D35) have the same room, so nothing differs.
- The host only reads game memory and writes the mailbox (D25).

### Difficulty (SOTN Co-op D193, D213)

One setting on the Challenge page: Easy, Medium (default), Hard, Nightmare, or Custom.

| Level | Enemy health (per player) | Damage taken | Boss aggro |
|---|---|---|---|
| Easy | 50% | 50% | 50% |
| Medium | 100% | 100% | 50% |
| Hard | 150% | 150% | 50% |
| Nightmare | 200% | 200% | 50% |
| Custom | 25-400% | 25-400% | 0-100% |

- **Custom** shows the three sliders.
- **Enemy health** covers regular enemies as well (D29), counted per player the same way.
- **Damage taken** (`module/damage.c`) rescales every drop in Samus's energy, before her own update sees it. So a hit the setting spares doesn't kill her, and a hit it makes deadly kills her the game's own way.

## Acceptance criteria

Tested in `harness/tests/bosses.ts` and `late_bosses.ts`, with real games:

- In the rooms of Kraid, Imago, the cocoon's vine, Mecha Ridley's cover, a Zebetite, Ridley, the Acid Worm and Deorem (both places). The last three wait on story events, which the tests set in the file first. The Acid Worm comes up for a Samus on its zipline, and Deorem for one under its middle. The Ruins Test has its own tests (`ruins_test`, D62): it counts symbols, not health, and waits on Samus facing the statue and stepping into its reflection, which the module extends to either of you.
  - the guest's hits come off the one boss;
  - so do the authority's, and hits in the same frame each count once;
  - a kill by either side kills it in both games, which play their own deaths.
- The guest's game runs the same fight, within 2 frames ≥97% of the time.
- **Aggro:**
  - at 50%, the boss switches about half the time;
  - it spends time on each Samus, and its AI runs aimed at the partner;
  - at 0% it never switches.
- **Health:**
  - alone, a boss has the game's own health;
  - with two players, ×2 on Medium and ×3 on Hard, in both games.
- **Damage taken:**
  - Nightmare's hits take twice the energy and Easy's half;
  - Easy spares a hit that would have killed you on Medium.
- **Deorem** with two players: twice its health, in both games. Untouched, it's still at full health (its timer holds); hit once, the timer runs.
- **Coming back mid-fight:** A fights Ridley while B steps out; B comes back to the room as it loads. Within half a second B's room matches A's, set by B's module. A, there first, never asks. A unit test covers the comparison (a block whose clipdata alone differs is sent; another room's answer isn't) and the message checks.
- Unit tests in `pure.ts` cover the levels, Custom, the per-player curve, and preset codes.
- Each of these was mutation-checked: aim, roll, state copy, rows, scaling, guest kill; Deorem's view and putting its health back; the blocks' setters (each map), who asks, asking again in a new room, and the comparison.

## Known gaps

- **A partner arriving mid-fight** gets the fight's sprites, its state and the room's blocks (D42), and the room's liquid level (the Acid Worm's acid, D55: `gEffectYPositionOffset` rides in the boss block every frame), and Kraid's body colour (D60). No other fight recolours its room. The Acid Worm restores its pit blocks often, so its room is the hardest to catch differing, and the test uses Ridley's.
- **A block mid-break** (one shot away, waiting to reform) comes over as it is, without its timer.
- **Kraid's palette** stage changes a frame late on the guest when the guest's hit causes it.
- **Dying in a boss fight:** you stay down until your partner wins it, then get up beside them ([revive.md](revive.md), D38).
