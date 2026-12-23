# Zero Mission Co-op

*Two hunters. One planet.*

Play *Metroid: Zero Mission* together, online or on the couch, in your browser. Each of you explores Zebes on your own screen; every upgrade either of you finds powers you both up; and when you share a room, you run, gun and fight bosses side by side.

**Play: [tucker-bower.github.io/mzm-coop](https://tucker-bower.github.io/mzm-coop/).** Nothing to install, no account.

> **Early prototype.** Everything below works in our automated tests, but it hasn't yet been played start to finish by two people. Expect rough edges, and please report what you find in [Issues](https://github.com/tucker-bower/mzm-coop/issues).

## Getting started

1. Open the page in a desktop browser (Chrome, Edge or Firefox).
2. Drop in your *Metroid: Zero Mission* (USA) ROM. It never leaves your computer.
3. Choose how to play:
   - **Host:** send your partner the join link (or the six-letter room code to type under **Join**). The first time, they drop in their own ROM too.
   - **Couch co-op:** two players on one computer: two controllers, a controller and the keyboard, or both on the keyboard.
   - **Solo:** the game on its own, with co-op's saves.

**The ROM:** you need your own copy of *Metroid: Zero Mission* (USA), SHA-1 `5de8536afe1f0078ee6fe1089f890e8c7aa0a6e8`. We don't provide it. A randomized ROM made from it works too, as long as you both use the same file.

## Playing together

- **Shared upgrades.** Suits, beams, missiles, bombs, movement upgrades and tanks: whoever finds one, you both have it. A tank one of you takes is gone for the other. Energy and ammo stay your own.
- **A shared world.** The explored map, opened hatches, broken blocks, beaten bosses and story events are the same in both games.
- **See each other.** In the same room, your partner is a second Samus in their own suit colour, with their shots. Online, they're drawn where they are by now, not where the last word from their game said (*Partner ahead*, under picture options). The finder in the corner points to them when they're out of sight, and they're the blue head on your pause map.
- **The same enemies.** In a shared room you fight the same enemies, and they go for whichever of you is nearer.
- **Bosses together.** Walk into a boss's room and your partner is brought in. Story scenes play for both of you at once.
- **Escapes together.** One timer for both. The ship waits until you're both aboard, and if time runs out for one, it runs out for both.
- **Warp to your partner.** On the map screen, press **L**.
- **Falling.** You get back up beside your partner. In a boss fight you wait at the Game Over screen until they win it, then get up beside them with everything you had. If you both fall, you continue from your last save.
- **Saves.** Saving at a station saves you both, there. Saves are kept in your browser as you play; **Settings → Saves** backs up every world in one file, and restores it here or in another browser. To use one save in another emulator, choose the world in Select World, then **Manage → Export .sav**.

## Randomizer

**Randomizer** on the main menu puts every item somewhere new, made right there from your own ROM. Choose **New random seed**, or **Type a seed** your partner or a race is playing; the seed's name makes the same game in any browser. Abilities move among the abilities' places and tanks among the tanks', always so the game can be finished, and the Chozo statues' hints point to where things are now. Online, a partner on another seed is offered yours when they join. Each seed keeps its own saves. **Spoiler log** downloads where everything is; **Turn off** goes back to the game as it is.

It needs the original Zero Mission (USA) ROM. A statue's ball still looks like the item it used to hold until you take it.

## Settings

**Adventure settings** (chosen by the host) set the rules: what's shared, Difficulty (Easy to Nightmare, or Custom enemy health, damage taken and boss aggro), revives, save refills and friendly fire. Presets: Co-op (the default), Casual, Hunter and Just visiting. Each player picks their own suit colour and picture options.

## Controls

| | Keyboard | Controller |
|---|---|---|
| Move | Arrows | D-pad |
| Jump (A) | X | Bottom face button |
| Shoot (B) | Z | Left or right face button |
| L / R | A / S | Shoulders or triggers |
| Start / Select | Enter / Backspace | Start / Select |
| Co-op menu | Esc or F2 | Home |

Two on one keyboard: player 1 has WASD, F shoot, G jump, Q/E for L/R, 1/2 for Start/Select; player 2 has the arrows, K shoot, L jump, I/O for L/R, Enter/Backspace. Rebind any of these under Your settings, Controls.

## Something went wrong?

Press **F9** while playing (or choose *Send a bug report* in the co-op menu), type what happened, and press Enter. The report goes to us by email, and a copy is saved to your downloads. If it can't be sent, your mail app opens so you can attach it yourself. It holds what we need to see and replay the problem: the version, your settings, a screenshot and the state of each game, and your save. Your ROM is never in it.

## If you can't connect

Play goes directly between your two browsers. Some workplace, school and mobile networks block that: try another network (a phone's hotspot often works) or turn off a VPN.

## Known limitations

- Two players only, and desktop browsers only for now.
- Online, your partner is drawn a little ahead of their last update, from their speed; true rollback is being built.
- Some strict networks (workplaces, some mobile hotspots) can't connect yet.
- Randomizer: abilities and tanks each stay in their own kind of place, and a statue's ball looks like its old item until taken.
- Clearing your browser's site data deletes saves you haven't backed up (Settings → Saves).

What's being worked on: [docs/ROADMAP.md](docs/ROADMAP.md) and the [issues](https://github.com/tucker-bower/mzm-coop/issues).

## About

Built on the [metroidret/mzm](https://github.com/metroidret/mzm) decompilation and [mGBA](https://github.com/mgba-emu/mgba) by endrift; the randomizer's logic is from the [Archipelago Zero Mission world](https://github.com/lilDavid/Archipelago-Metroid-Zero-Mission) by lilDavid and NoiseCrush, and its item places from [MZMR](https://github.com/biosp4rk/mzmr) by biosp4rk (both MIT: [notices](web/src/rando/NOTICE.md)), by the maker of [SOTN Co-op](https://github.com/tucker-bower/sotn-coop). The code is written by AI and designed and playtested by a human. All source is public. Developers: see [DEVELOPER_GUIDE.md](DEVELOPER_GUIDE.md) and [docs/TECHNICAL_SUMMARY.md](docs/TECHNICAL_SUMMARY.md).

*Metroid* and *Metroid: Zero Mission* are trademarks of Nintendo. This project isn't affiliated with Nintendo, and contains no game data. Buy the game.

Licensed under the [AGPL-3.0](LICENSE).
