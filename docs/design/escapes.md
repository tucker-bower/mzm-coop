# Escapes together (M6, D46)

**The rule** (the README's goal): timed escapes run one shared timer, and the escape succeeds only when you both make it out. Zero Mission has two: Zebes's, after Mother Brain (to the gunship), and Chozodia's, after Mecha Ridley (to the escape ship). sotn-coop has no escapes to follow.

## Behaviour

- **One timer.** Both of you see the same time left. A pause gives nobody time: whoever's clock is more than a second behind takes the other's.
- **Out together.** The first to board waits in the ship, doors closed, until the other boards theirs. Then both take off, and the game goes on as alone.
- **Time runs out for one, it runs out for both.** The one waiting in the ship fails too, with the game's own escape-failed ending. A player who was paused fails on coming back.
- **A partner gone** (unheard for 10 s, or never linked): the ship waits for nobody, as alone.

## Design

- **The host** (`web/src/link/escape.ts`) reads its game's escape: time left (`gEscapeTimerDigits`, in hundredths), and bits: running, failed, aboard the gunship (`EVENT_ESCAPED_ZEBES`), aboard the escape ship (`EVENT_ESCAPED_CHOZODIA`). It sends them (`escape`) when they change, and four times a second while either player's escape runs or has failed. The partner's go to its game as `COOP_CMD_ESCAPE`.
- **The module** (`module/escape.c`):
  - **The timer.** While this game's escape runs, a partner's time more than a second lower (latency is less) becomes ours (`escapeSyncs`). A partner's failure sets ours to 0, and the game fails it at its next second.
  - **The ships.** The gunship and the escape ship are wrapped like the bosses' AIs (`CoopBossAI`, now 40 entries). Before each runs, if it's closed with Samus aboard and counting to take off (the gunship's `START_ESCAPING`, the escape ship's `CLOSED`), and the partner is linked, heard and not aboard theirs, the count is held where it starts (`shipWaits`). If the partner's escape fails meanwhile, ours does too: `StartEffectForCutscene(EFFECT_CUTSCENE_ESCAPE_FAILED)`, as the game's escape particle does.
  - **Hidden aboard.** Inside the gunship with its hatch shut (Samus `SAVING_LOADING_GAME`, the ship `START_ESCAPING` to its last escape pose), each game sends `COOP_SELF_ABOARD`, and the partner's game stops drawing her: the two ships close and lift off a little apart, so drawn at her own ship's place she'd show under or over ours (#55). The escape ship's cockpit shows its Samus, so it isn't flagged.
- **The shared world** (D43) would give the partner our "escaped" event as we board, which ends their escape with them still inside. So while the partner's escape runs, the host holds back the two "escaped" events; they go once the partner is out (or not escaping). A partner who joins later still gets them.

## Acceptance criteria

Tested in `harness/tests/escape.ts` with real games. An escape starts as Mother Brain's message starts it: its timer's particle.
- A's escape starts 3 s before B's: within half a second B shows A's time, and only B took the other's. A pauses for 5 s: when A is back, they're within a second.
- A boards the gunship: it waits closed for 5 s while B's escape runs and B hasn't A's "escaped" event; B boards: both leave play for the Tourian escape.
- A waits aboard; B's time runs out: B fails, and A's escape fails too and its game ends.
- A is paused when B's time runs out: back in play, A's fails.
- A waits aboard; the link drops: after the 10 s a partner stays heard, the ship takes off.
- Chozodia's: A boards the escape ship (in its hangar, set open as walking up opens it): it waits closed; B boards: both fly off.
- Alone: the ship waits for nobody.
- Unit tests: the time and bits read for each escape; sent at once on a change, four times a second while either runs, not otherwise; the command's bytes; the world holds back only "escaped", only while the partner's escape runs; the message checked from the wire.

Mutation-checked: the timer's catch-up, failing aboard, both holds, the linked check, the "not aboard" check, the world's hold-back and its condition, the sending rules, and which escape is timed. A survivor: setting our time to 0 on the partner's failure is equivalent in practice to taking their time, which a failed timer has at 0.

## Known gaps

- **Revives during an escape** follow D38: up beside your partner, the timer still running.
- **The escape ship's hangar** has Space Pirates; the test opens the ship directly rather than fight them.
