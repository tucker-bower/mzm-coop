# Joint saves (M3, D39)

**The rule** (owner, as sotn-coop's D31): saving in either game saves both. Tucker's note: the saves live in the browser, "so the player never has to think about it."

## Behaviour

- **One save for both.** When either of you saves at a save station, your partner's game saves too, wherever they are. Their file is saved as if they stood beside you, in your save room. Everything else in it is their own: energy, missiles, items, map, timer.
  - **Next time:** load your file as usual and you're both back in that save room, side by side.
  - **When the partner is down or mid-door:** their save waits until they're back in play.
  - **The partner's note:** "A saved: so did you, there with them."
- **Both down:** the Game Over's Continue loads that joint save in each game, so you're both back in the save room. This is sotn-coop's both-dead reload, through the game's own menu.
- **Nothing to manage.** The page keeps each game's cartridge save in this browser's IndexedDB, where the ROM is kept too (D7).
  - It writes a save at once after a station save (your own or your partner's), when the tab is hidden or closed, and every ten seconds if anything changed.
  - **Online:** you have one save whether you host or join, so your adventure is yours whoever hosts. Old saves (`sram:host`, `sram:guest`) are picked up the first time.
  - **Couch:** each player keeps their own save. Solo has its own too.

- **"Saving refills partner"** (on by default, D41). With a partner linked, a station save fills both of you: energy, missiles, super missiles, power bombs. That happens in play and in both files. The game's own stations fill nobody (only Chozodia's do), so with it off, a save is the game's own.
- **Your saves** (D41; since replaced by Select World's Manage, D73, and Settings -> Saves, D75). Each save this browser keeps can be downloaded as a `.sav` file or replaced from one:
  - online;
  - solo;
  - couch player 1 and player 2.

  A `.sav` is the cartridge's save memory as it is, the format other emulators use.
  - A file is checked before it replaces a save. It must hold 32 KB with a Zero Mission save file in it. A bigger file from another emulator is cut to its first 32 KB.
  - Replacing a save asks first.

## Design

- **Seeing a save** (`module/save.c`). At a station, the game saves through its yes/no cursor sprite, which sits in a saving pose while `SramSaveFile` works. When that pose ends, the module reports `COOP_EV_SAVED` (area, room).
- **Telling the partner.** The saver's host sends `{t: "saved", a: [area, room], bg}`, where `bg` holds its game's eight background-layer positions at that moment.
- **The partner's save** (`web/src/link/joint_save.ts`, `COOP_CMD_SAVE`).
  - The partner's host keeps the saver's presence from while they're still in the save room.
  - Once its own game is in play, it writes that presence into the partner slot, and `bg` into `CoopLink.saveBg`, then sends the command.
  - The module swaps in the saver's place (room, door, Samus's data in the saving pose, camera, background layers, the room's music). It runs the game's own `SramSaveFile` to the end in one frame, then swaps its own state back.
  - The game writes a save in 512-byte chunks, one per frame at a station, but needs nothing between them. Writing it all at once means no room load can come in the middle.
- **The background layers matter.** A file's load draws each layer where the file says, so the save must hold the saver's positions. With the partner's own positions, from another room, `RoomSetInitialTilemap` gets a size below zero and never returns. That was also why loading as a save file hung the first revive attempt (D38).
- **The refill** (`save.c`). The host sets `COOP_OPT_SAVE_REFILL` while the setting is on and a partner is linked.
  - On the first frame a station's cursor is saving, before the game's first `SramSaveFile` call copies the equipment, the module fills Samus.
  - `COOP_EV_SAVED` says it did. The `saved` message carries `r: 1`, and the partner's `COOP_CMD_SAVE` fills that game before it writes its file.
- **Save files** (`web/src/play/saves.ts`, `ui/screens/saves.ts`): the slots, the check, the download and the file picker. The lobby takes its save keys from the same list.
- **Our code walks the eight layer positions as one block.** Naming them one by one put a copy of the game's literal pool in our patch, which the no-retail-bytes check (D7) refused.

## Acceptance criteria

Tested in `harness/tests/save.ts` with real games. Each player presses Yes at the Brinstar save station the way a player does.

- **A save from another area:**
  - A saves at the station while B is in Norfair. B's game saves too, B plays on where B was, and both hosts write to the browser.
  - Fresh games load each file: both are in the save room, at the station, side by side, each with their own missiles.
  - The partner's loaded screen matches the saver's (checked by screenshot).
- **A save while B is down:** B saves once they're up.
- **Both down after a joint save:** Continue puts both back in the save room.
- **Saving refills partner:**
  - on: both players are filled, in play and in both files, B elsewhere;
  - off: nobody is.
- **Save files:**
  - unit tests (`pure.ts`): a save passes the check, a bigger file is cut, and a short file, one without a save, or one with the mark only past 32 KB is refused;
  - the browser smoke test (`tools/browser_smoke.ts`): on the page, a file that isn't a save is refused; a real `.sav` loads into Solo and downloads back byte for byte.
- **Unit tests** (`pure.ts`): the `saved` message is checked, and the background positions are one block.

Mutation-checked:
- the station event
- the area swap (B in another area)
- the background positions
- restoring the partner's state
- the saver's Samus data
- writing to the browser at once
- the refill: the saver's, its timing (before the save's copy), the partner's, the setting, the host's option and the message flag
- the save-file check: its size, its mark, and where the mark is

## Known gaps

- **Your own Game Over Continue,** with your partner still standing, also loads the joint save. But with a partner standing, revives (D38) mean you rarely see it.
- **The browser is the only automatic copy.** Clearing site data loses the saves, unless you've backed them up (Settings -> Saves, D75).
- **No warp to the partner from the map yet** (the rest of M3).
