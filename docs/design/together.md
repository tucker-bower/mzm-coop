# Together: bosses and scenes (D35)

**Problem.** With shared bosses (M6, [design](shared-bosses.md)) two players could still fight a boss apart: one walked in, fought it alone, and the other came late to a boss already worn down. Story scenes played for whoever triggered them. In sotn-coop, bosses are always fought together and scenes always seen together; this brings that here.

## Design (`web/src/link/together.ts`)

All of it is the host's; the module only adds a flag to the presence (`COOP_SELF_BOSS`: a living boss is in the room) and a scene to its warp.

- **A boss room pulls.** On a player's first frame of play in a room with a living boss, if the partner is elsewhere, their host gets a `pull` with the area and the door this player came in by (`gLastDoorUsed`). This player's game is **held** until the partner is in the room.
- **A scene on the way in pulls into the scene.** Kraid rising, Mother Brain's close-up, Ridley in space, Ridley landing, entering Tourian and Mecha Ridley seeing Samus are set during a door or elevator transition (`connection.c`), when `gCurrentArea` and `gLastDoorUsed` are already the destination. When one starts (and the partner isn't in it already), the pull carries the scene, and `COOP_CMD_WARP` plays it on the way: it sets `gCurrentCutscene` and starts the game's own fade into it, so after the scene the game loads the room by the door, as the scene's own transition would. The holder waits until the partner's presence shows the same scene.
- **Scenes in a shared room wait.** A statue opening (a boss killed in both games, at the same time thanks to shared health) and Ridley rising (its AI starts it when your Samus comes near) start in each game by itself. The first to start is held until the other's starts, for up to 5 s.
- **Ends meet.** When a scene both were in ends, the first out is held until the other's ends, so both get control back together (a frame apart on the couch, half a round trip online).
- **Being pulled.** The partner's host warps them once their game is in play (mid-door or paused, it waits), and answers `pulled: ok`. It says no if it's held itself, down (D38), in its own boss room, or in another scene; and no one pulls a partner who is down; the puller then plays on, with a note. A pull a player started too (the same scene) is answered yes without a warp.
- **Never pulled back.** The pulled player comes into the room with the puller there already, or into a scene the puller is in, so neither pulls again.
- **Limits.** Every hold ends after a while: 5 s for an answer, 15 s to arrive once yes, 5 s for an in-room scene, 10 s at a scene's end. A partner who drops ends it at once.
- **The scene on the wire.** Each presence carries its sender's `gCurrentCutscene` (PRES byte 8).

## Acceptance criteria

`harness/tests/together.ts` (real games) and `pure.ts` (the state machine):

- Entering Kraid's room brings the partner into it; the puller's game doesn't run (its frame counter stands still) until they're in, then goes on. One pull, none back.
- Kraid rising plays in both games, and both get control back within a frame, both in Kraid's room.
- A partner in their own boss room says no, stays, and the puller plays on.
- A pull waits for the pulled player's play; a partner who never answers doesn't hold the game for ever; pausing in a boss room isn't coming in again; scenes of one's own are never waited for.

## Known gaps

- **Ridley rising** waits only 5 s for the other game's to start: its AI starts it when that game's Samus comes near, so a partner hanging back sees it later.
- **Skipping** a scene (B, on scenes seen before) is each player's own: the one who skips waits at the end for the other.
- Only Kraid rising is tested with a real game; the elevator scenes need story events the tests can't set up yet, and use the same path.
