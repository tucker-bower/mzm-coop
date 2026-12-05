# Shared bosses (M6)

**Problem.** With shared enemies (M4), each player still fought their own boss: in Kraid's room you each emptied your own Kraid, and your partner's missiles did nothing to yours.

## Options

1. **Room authority, as for enemies.** One game runs the boss and the other copies its sprites. Ruled out for bosses: a boss is more than its sprites. Kraid rises through the background, Mother Brain's glass and Zebetites change the room's tiles, Ridley and Imago have cutscenes, palettes and music, and each death sets events, unlocks doors and spawns items in the game that ran it. Copying sprites alone would leave the guest's room, events and doors wrong.
2. **Shared health (chosen).** Both games run their own boss: AI, background, cutscenes, death and events. Only its health is shared. A hit in either game comes off the boss in both, so you fight one health pool together and it dies in both. This is what the prior art (the BizHawk co-op script) does for Fusion's bosses.

## Design

- **Which sprites.** A list of bosses and minibosses in `module/bosses.c`: Kraid, Ridley, Mother Brain, Mecha Ridley, Imago, Imago's cocoon, Deorem (both places), Acid Worm, and the Zebetites. Their secondary sprites (Mother Brain's eye, the cocoon's vines, Mecha Ridley's cover) come with them. None of these are in the shared-enemy list, so room authority never touches them.
- **Reporting.** Each frame, while the partner is in the room, a drop in a boss sprite's health that the partner's hit didn't cause is ours. It goes out as `COOP_EV_BOSS_HIT`: the slot, the sprite, the damage, the health it left, and whether it killed it.
- **Applying.** The partner's module takes the damage off the same slot, if it holds the same sprite, down to the lower of its own health less the damage and the sender's health. The second part catches up a boss that one player came to late: they fought it alone first, so the newcomer's is fresh. A kill kills it with the game's own `ProjectileDealDamage`, so the boss's AI plays its own death and sets its own event. Applied damage is taken off what the module remembers, so it is never reported back.
- **Hits at the same moment** count once each: each is damage taken off the other's copy, not a health to copy.
- **A boss still in its intro** (Imago before it comes down) keeps the lower health while it ignores shots, and its AI acts on it when its fight starts.

## Acceptance criteria

Tested in `harness/tests/bosses.ts`, in each boss's room with both players present:

- A hit in either game comes off the other's boss exactly once, including hits in the same frame.
- A kill in one game kills it in the other, by the other's own AI: Kraid sets `EVENT_KRAID_KILLED`, the first Zebetite sets its destroyed event, Imago starts its dying flight, the cocoon's vine is removed, and breaking Mecha Ridley's cover exposes its core.
- A boss one player fought alone catches the newcomer's up on the next hit.
- Apart, nothing is sent.

## Known gaps

- **Enemy health doesn't scale bosses.** Their AI compares health with fixed amounts (Kraid's palette stages, Deorem's "still at full health"), so scaling it changes how they fight. With two of you hitting one pool, bosses go down about twice as fast. To tune after playtesting: scale the damage each hit does instead.
- **Ridley, Acid Worm and Deorem aren't tested**: they only appear after story events, which the tests can't set up yet. They use the same path.
- **Each game's boss acts on its own Samus.** Kraid's claws fly at you in your game and at your partner in theirs. The bosses only share health.
- **Events stay each player's own.** If only one of you fights Kraid, the other's world still has him (sharing events is M2's remaining work). Imago's event waits, in each game, for that game's Samus to go where its Super Missile tank fell and for more Super Missiles than at the start; shared tanks should give the second to both, but that isn't tested yet.
