# The shared world (M2, D43)

**The rule** (owner, as sotn-coop's D21 and D22): the world is shared, live. In sotn-coop that's the castle's flags (walls, doors, switches, bosses, scenes, pickups) and the explored map. Tucker asked for the shared map and events next.

## Behaviour

- **The map.** What either of you explores is on both your maps: the pause screen's, and the HUD's minimap when you're in that area. A map station's download is both of yours too.
- **Hatches.** A hatch either of you opens (missile, super missile, power bomb) is open for both. In the room you're in, it turns into a plain hatch at once, as the game does with opened hatches when it loads a room. Elsewhere, it's open when you get there.
- **The story.** Events are one set: bosses beaten, statues opened, the ziplines switched on, plants burnt, Metroid rooms cleared, and so on. They take effect as the game's own do, the next time a room that checks one loads. In-game scenes already seen are one set too.
- **Each file's own:**
  - its difficulty (the Easy and Hard events);
  - where Deorem is (two events set and cleared as it moves).

  Both players are at its fights (D35), so both games move it the same way.
- **Always on**, as in sotn-coop (its D190): two games that disagree about the world can't be played together.
- **Catching up.** A partner who links late, or a file loaded later, gets the lot.

## Design

- **What's shared.** Each of these is a bit set in the game's memory that only ever fills up: a union, as progress is (D26).

  | Kind (`COOP_WORLD_*`) | The game's | Words |
  |---|---|---|
  | `EVENTS` | `gEventsTriggered` | 8 |
  | `SCENES` | `gInGameCutscenesTriggered` | 1 |
  | `MAP` | `gVisitedMinimapTiles`, per area | 32 × 7 |
  | `HATCHES` | `gHatchesOpened`, per area (a cleared bit is an opened hatch: we send them set) | 8 × 7 |
  | `MAP_STATIONS` | `gEquipment.downloadedMapStatus` | 1 |

- **The host** (`web/src/link/world.ts`) reads its game's words twice a second, in play. It sends the partner the bits it hasn't told them yet, or heard from them (`world`, a list of `[kind, word, bits]`).
- **On the other side,** the partner's host sends its game the bits that are new to it, a word at a time (`COOP_CMD_WORLD`). It keeps them, and gives them all again whenever a file starts. A new link sends everything again. A word applied twice changes nothing.
- **The module** (`module/shared_world.c`) ORs each word in (for hatches, clears the "closed" bits).
  - **The HUD's minimap.** When the partner explored tiles in the current area, or that area's map was downloaded, it rebuilds the minimap once the commands are done, as a door into the area would (`PauseScreenGetMinimapData`, `MinimapSetDownloadedTiles`, `MinimapDraw`).
  - **Hatches in this room.** When the current area's hatches changed, any closed colour hatch in the room whose door is now opened becomes plain (`ConnectionOverrideOpenedHatch`, the game's own).
  - **The private events.** The module masks them off, as does the host.
- **Boss kills** were already shared through presence (D38); that stays. Deorem's position pair is now out of that list too.
- **Test set-up.** A boss test now sets its story events in both files (`harness/fight.ts`), as the world would. With Ridley's event shared, the partner pulled into his room sees his scene, as a player would.

## Acceptance criteria

Tested in `harness/tests/world.ts` with real games:

- **Exploring:**
  - A runs through Kraid's area while B is in Brinstar. B's map of Kraid's area then has exactly A's tiles.
  - Then B explores Brinstar while A is there. A's map gains B's tiles, and A's HUD minimap is redrawn with each of B's new tiles drawn explored.
- **Events, map stations and hatches:**
  - An event from each side reaches the other within a second.
  - A's map station download reaches B.
  - A hatch A opens in Ridley's area is opened in B's file, and only that one.
  - A's Hard event and Deorem's position event don't reach B.
  - Nothing goes back and forth once settled.
- **A file loaded later:** B goes back to an older state of the file, which hasn't got A's event. It's given again when the file starts.
- **A hatch in your room:** with both of you in Kraid's area's first room, A opens one of its two missile hatches. In B's game it turns into a plain hatch without a reload, and the other stays shut.
- **Unit tests** (`pure.ts`):
  - a `world` message names only real words, with u32 bits;
  - everything at once fits one message;
  - the private events are the ones listed;
  - the hatch table's size is the game's.

Mutation-checked:
- the minimap redraw and its trigger
- the private mask
- the hatch bits' sense
- re-giving at a file start
- the "already told" filter
- the hatch override, its trigger, and its check of the opened bit

## Known gaps

- **Not live in the room for events.** A switch your partner flips (the ziplines) takes effect when a room that checks it loads, not in the room you're both in. sotn-coop mirrors the room's tiles live (its D63); here a late arrival in a boss room gets its blocks (D42), and hatches open live.
- **Blocks that never reform** (shot and bombed for good) aren't shared yet. The game keeps them in a per-area list with room markers that it compacts at area changes, not a bit set.
- **The partner on the pause map** isn't drawn yet (M1).
- **Escapes** aren't shared yet (M6).
