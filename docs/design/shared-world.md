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

- **Blocks** (D45):
  - A block that never reforms (shot, bombed or missiled away for good), broken by either of you, is broken in both games: gone when you get to its room, or at once if you're in it.
  - In a room you're both in, what either of you breaks, the other sees break, frame by frame, and blocks that reform come back in both. Arriving in your partner's room, you get it as it is, blocks broken and not yet reformed included.
  - Hatches stay each game's own as they open and close around each Samus (opened ones are shared, above), except in a boss room, whose locked doors are the fight's.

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
- **Escapes** (D46): while the partner's escape runs, the two "escaped" events are held back, so boarding your ship doesn't end their escape with them inside ([escapes](escapes.md)).
- **Boss kills** were already shared through presence (D38); that stays. Deorem's position pair is now out of that list too.
- **Test set-up.** A boss test now sets its story events in both files (`harness/fight.ts`), as the world would. With Ridley's event shared, the partner pulled into his room sees his scene, as a player would.

### Blocks (D45)

- **Never-reform blocks.** The game keeps them per area (512 bytes, from `gNeverReformBlocks`) as `(x, y)` pairs grouped under a `(0, room)` marker; `gNumberOfNeverReformBlocks` counts the groups' pairs. Blocks broken in the current room wait after the groups, and a door merges them into the room's group as its fade starts (`BlockShiftNeverReformBlocks`). Room loads take each listed block out of the room.
  - **The host** (`web/src/link/never_reform.ts`) reads its game's lists twice a second, in play, and sends the partner the blocks they lack (`broken`). The partner's host sends each new one to its game (`COOP_CMD_BROKEN`), and again whenever a file starts.
  - **The module** (`module/broken_blocks.c`) puts each in as the game would: into its room's group, or a new group for a room with none, or, for the room Samus is in, after the groups, as the game stores one, and takes it out of the room now (the whole 2 × 2 for a square's corner). Repeats change nothing; a full list takes no more.
  - **Our warps merge too.** Revives, pulls and going to your partner load a room without a door's fade, so the blocks broken before one were filed under the next room. `CoopWarp` now merges first, as the fade does.
- **Live cells** (`web/src/link/room_blocks.ts`). While both players are in one room and in play, each host compares its room's background 1 and clipdata maps with the last frame's and sends the cells that changed (`cells`). The partner's host sends its game the ones that differ (`COOP_CMD_BLOCK`), and takes them as its own game's, so they aren't sent back, also while they wait to go in. A crumbling or reforming block's frames go across as they happen. Outside boss rooms, hatch cells are left out on both sides.
- **Arriving.** A room's guest now asks for its blocks in every room, not only boss rooms (D42), and gets the room as its authority has it.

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

Blocks, in `harness/tests/blocks.ts`:
- A breaks a never-reform block in a room B isn't in. B's list for that room is A's within a second, and the block is gone when B comes in. After A leaves and comes back, the two lists are the same, nothing twice.
- In a shared room, B's block breaks within 3 frames of A's (not at the next list read), the rooms are the same after, and it's in B's list.
- In a shared room, a reforming block A shoots breaks in B's, and reforms in both.
- The module's list: a block into its room's group (not the last group), a new group, repeats ignored, the room Samus is in (gone at once, a 2 × 2 by its corner, merged once as she leaves), and all of them gone on coming in.
- Unit tests: cells go once, not while not in play or alone, nothing from while the partner was away, the partner's not sent back on the way in or once in, hatch cells out but in boss rooms, the guest asks once; lists read with the waiting ones in the current area only; sent once, not what the partner told us, given again at a file start; both messages checked from the wire and fit one message.

Mutation-checked (blocks): each of those, and the warp's merge.

Mutation-checked:
- the minimap redraw and its trigger
- the private mask
- the hatch bits' sense
- re-giving at a file start
- the "already told" filter
- the hatch override, its trigger, and its check of the opened bit

## Known gaps

- **Not live in the room for events.** A switch your partner flips (the ziplines) takes effect when a room that checks it loads, not in the room you're both in. The room's blocks are live (D45).
- **Breaking is shown, not played:** a block your partner breaks in your room changes tile by tile as theirs does, but your game plays no sound or particles for it.
- **Escapes** aren't shared yet (M6).
