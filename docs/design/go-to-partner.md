# Going to your partner from the map (M3, D40)

**The rule** (owner, as sotn-coop's D30 and D45): you can go to your partner from the map at any time. Tucker asked for "a menu entry or whatever is easiest." You land on their last spot standing on the ground.

## Behaviour

- **L on the map takes you to your partner.**
  - The map closes, and your partner's room loads.
  - You're on their last spot standing on the ground in that room. That's usually beside them, and never inside their morph-ball tunnel or in mid-air.
  - The room's music plays, and you play on. There's no cooldown.
- **The first time you open the map** with a partner linked, you're told: "On the map, L takes you to B."
- **A partner who can't be reached:**
  - That means they're loading a room, paused, or down.
  - You hear the menu's refusal sound, the map stays open, and you're told "B can't be reached right now."
- **Alone** (no partner heard for 10 s), L on the map is the game's own Easy Sleep, as before.
- **Bosses.** Going into a partner's boss fight is allowed, as in sotn-coop.

## Your partner on the map (M1, D44)

- **Where.** On the map of the area your partner is in, their tile has Samus's head too, tinted blue (sotn-coop's map cursor: "the player's, tinted blue and half a blink cycle out of phase").
- **When.** It shows while yours turns away and blinks off, so you both show on a shared tile. With another area's map open (Select) and your partner in that area, yours isn't there and the game stops its animation, so theirs blinks by its own count: 30 frames on, 36 off, on first (#68, D80). It isn't on the map of an area they aren't in, the world map or the status screen.
- **Their tile** is worked out as the game works out Samus's own (`MinimapCheckForUnexploredTile`): the room's map position plus a screen per 15 by 10 blocks, counted from 2 blocks in. It's kept while they pause or load.
- **How it's drawn** (`module/map_partner.c`). The map-screen hook runs right after vblank has copied the pause screen's sprites to the hardware, and before the pause screen's frame. So it can't add to the game's list. It writes the icon straight into the last hardware sprite, which the next vblank's copy clears, and puts the icon's colours, with red and blue swapped, in the one sprite palette row the map doesn't use. Its place is the game's own icon's: tile × 8, less the map background's scroll, plus the screens' offset.
- **Tests** (`harness/tests/map_partner.ts`): on a shared tile it's where the game puts yours, only while yours is off, in the swapped colours; elsewhere, its tile is the one the partner's own game has; and it isn't drawn on another area's map, the world map or the status screen, even when those open while yours is blinking off. Mutation-checked: the area, world-map and screen checks, the blink, the tint, the tile's 2-block start and the room's map position, and the screen offsets. A survivor: the check that the pause screen isn't fading (its data is the last screen's then).

## Why L

Every button on the map already does something:
- A or B: the world map;
- R: the status screen;
- Select: another area's map;
- Start: close it;
- L: Easy Sleep.

Easy Sleep turns a GBA's screen off to save its battery. In a browser it does nothing useful, so while a partner is linked, L is ours. sotn-coop's map had a free button, ✕.

## Design

- **The map's hook** (`module/world.c`, `CoopMapFrame`). A fourth frame hook sits on the main loop's map-screen case (`map_frame` in `tools/make_patch.ts`). It runs before the pause screen's frame. It takes L when all of these hold:
  - the host says a partner is linked (`COOP_OPT_LINKED`);
  - the pause screen is running (not fading in or out);
  - it's on the map, not changing areas;
  - A isn't held.

  Then it takes L away from the game.
  - **If the partner can be reached** (in play, not dying, in a room with a door), it closes the map as Start does and marks the go as pending.
  - **If not,** it plays the refusal sound.
  - Either way it reports `COOP_EV_GO` to the host.
- **The pause screen's data, as the game lays it out.**
  - The game's compiler (agbcc) aligns every struct to 4 bytes; GCC doesn't. So `PAUSE_SCREEN_DATA`'s fields sit elsewhere to us.
  - The module reads the state at +4 and the area-change flag at +0xB4, the offsets the game's own `MapScreenHandler` uses (`COOP_PAUSE_OFF_*`, `module/module.h`).
  - The tests pin the state offset: L on the status screen does nothing, and alone L opens Easy Sleep.
- **The new room** (`CoopGoFrame`). On the first in-game frame after the map, while the game would restore the paused room:
  - The module clears the pause flag, so a new room loads instead.
  - It copies back the HUD's sprite graphics, as unpausing does. The pause screen draws over them, and without the copy the energy readout showed the map's "NORFAIR" label.
  - It loads the partner's room through one of its doors (`CoopGoTo`, shared with revives).
  - Once the room is in, while the screen is still dark, Samus is placed as for a revive (`revive.c` `Place`).
- **Where you land.**
  - Each frame, in play and on the map, the module notes the partner's last spot standing on the ground in their room: running, standing, turning, shooting, skidding or landing, on the ground.
  - Its own RAM keeps it (`gCoopState.ground*`), because the mailbox has no room to spare.
  - With no such spot (they haven't stood since coming in), you land where they are.
  - Revives use the same spot.
- **Music.** A door plays a new area's music, but our room loads (going to the partner, revives, and the D35 pull into a boss room) didn't. Once in play, the module now plays the room's track if it isn't the one on. A partner pulled across areas had kept the old area's music.
- **The host** (`web/src/link/go.ts`) does three things:
  - sets `COOP_OPT_LINKED` when a partner has been heard in the last 10 s;
  - gives the first-time hint;
  - turns a refused `COOP_EV_GO` into the note.

## Acceptance criteria

Tested in `harness/tests/go.ts` with real games, with A pressing Start and then L as a player does.

- **Going:**
  - A goes from Brinstar to B in Kraid's area: in play, in B's room, within a block of B.
  - The new area's music plays, A can move, and B is untouched.
  - The HUD's graphics match those from before the pause.
  - The hint was shown.
- **Landing:** B curls into the morph ball and rolls away. A lands where B last stood.
- **Unreachable:** with B paused, A gets the refusal, the map stays open, and closing it leaves A in A's own room.
- **Timing:**
  - L during the map's fade-in does nothing.
  - L during its fade-out leaves A in A's own room.
- **The status screen:** L there isn't ours.
- **Alone:** L opens Easy Sleep.
- **Warps:** a warp to another area brings that area's music.
- **Revives:** after a revive, the music plays, as in the partner's game (`revive.ts`).

Mutation-checked:
- the linked check
- the stage check
- the state offset
- the landing spot
- the HUD copy
- the music, for going, warps and revives
- the reachability check
- the pause flag

## Known gaps

- **No on-screen prompt on the map.** The hint is a note on the page, shown once per session, not text drawn in the game.
- **L is no longer Easy Sleep** while a partner is linked.
- **A partner who never stood since entering their room** (they came in falling, or rolling) has no standing spot, so you land where they are. That can be in mid-air, or in a tunnel.
