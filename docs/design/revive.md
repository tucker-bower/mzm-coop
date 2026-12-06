# Falling with a partner (M3, D38)

**The rule** (owner, as sotn-coop's D24): dying revives you beside your partner, **except in a boss fight**. There you stay dead until your partner clutches it.

## Behaviour

| When you fall… | What happens |
|---|---|
| …and your partner stands, with no boss fight on | Your death plays out, then you get up beside your partner, on their last spot standing on the ground in their room, with full energy and 2 s of invincibility. |
| …while your partner fights a boss | You stay down, at the game's Game Over screen (D63), which takes no choice, and they fight on alone. When the boss dies (or the fight is otherwise over), you get up beside them, with everything you had. Your partner is told "A is down: it's up to you!" |
| …and your partner falls too | It's over: the game's own Game Over in both games. Continue puts you both back at your last joint save ([joint-saves.md](joint-saves.md)). |
| …with "Revive at partner" off | You stay down, at the Game Over screen, until your partner falls too. Then it's the game's own Game Over. |
| …alone (no partner heard for 10 s) | The game's own Game Over. |

A boss your partner killed while you were down stays dead in your game. Boss kills are shared: each presence carries the bosses its file has killed, and a partner's kill is set in yours. That covers Kraid, Ridley, Mother Brain, Mecha Ridley, Imago, its cocoon, Deorem, the Acid Worm and the Zebetites.

## Design

- **Who decides.** The host decides each frame, in `web/src/link/revive.ts`, and writes `CoopLink.deathHold`:
  - Game Over;
  - hold;
  - revive.
- **The module carries it out** (`module/revive.c`).
  - **The death.** It runs the game's own way: the hit, the animation, the fade. At its end, `SamusDying` would start the Game Over when its timer reaches 120. While the host says hold, the module keeps the timer just short of that, so a quick revive comes straight from the death. Held for a second (a boss fight, or revives off), the game goes on to its Game Over screen (D63, `CoopGameOverFrame`, the `gameover_frame` hook on agbmain's GM_GAMEOVER case). There the module masks the input (Continue would load the last save) and keeps writing presence: dying and fallen, not valid. When the host says revive, the module sets the game back to its in-game loop's start with `gIsLoadingFile` set, as a load from a save does, but with nothing loaded: Samus keeps her equipment and place, the room she fell in loads, and then she goes to the partner as any revive does. If the partner falls too, the screen is the game's own again.
  - **Revive.** The module loads the partner's room through one of its doors, as a warp does, with the death's fade cancelled. As soon as the room is in, while the screen is still dark, it puts Samus on the partner's last spot standing there (else at their position, D40) and sets the camera and the backgrounds as `RoomLoad` would. Then it gives her full energy and plays the room's music, which the death had stopped. Loading as a save file does (`gIsLoadingFile`, which keeps Samus and the camera) hung the game, because the other background layers were still at the old room's positions (D39), so the module doesn't.
- **What the host sees.** Presence flags: `COOP_SELF_DYING` (from the fatal hit until the Game Over) and `COOP_SELF_FALLEN` (the death has played out). The partner's `COOP_SELF_BOSS` says whether they're in a boss fight.
- **Shared fights while you're down.** A dying game's presence isn't valid. So its partner's game stops taking snapshots from it and runs the room's enemies, the boss included, as its own (room authority, D29). The fight goes on in the partner's game.
- **Together (D35).** A player who is down refuses pulls. Nobody pulls a partner who is down into a boss room.

## Acceptance criteria

Tested in `harness/tests/revive.ts` with real games. A Skree's dive or Kraid's attack does the killing.

- **Outside a boss fight:**
  - the death plays out (over 100 frames) and never reaches the Game Over;
  - you get up in your partner's room, within a block of where they stand (away from the door you came in by), with full energy and invincibility;
  - the room's music plays, and you can move.
- **In Kraid's fight:**
  - you stay down for 15 s while your partner's Kraid fights on;
  - each player gets their note;
  - after your partner kills Kraid, you get up in his room, `EVENT_KRAID_KILLED` is set in your file, and he isn't there.
- **Both down:** the Game Over in both games.
- **Revive off:** you stay down.
- **Alone:** the Game Over.
- **Unit test** (`pure.ts`): the decision table, including a partner who has gone quiet for a second or for ten.

Each part was mutation-checked:
- the hold
- the placement
- the event sharing
- the music
- the energy
- the boss check, the both-down check, and the setting

## Known gaps

- **Where you land.** On your partner's last spot standing in their room (D40). One who hasn't stood since coming in has none, and you get up where they are, which can be mid-air or in a tunnel.
- **While you're down** you see the end of your death (a blank screen), not your partner's fight. A spectator view is future work.
