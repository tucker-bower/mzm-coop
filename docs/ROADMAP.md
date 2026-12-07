# Roadmap

The goal: *Metroid: Zero Mission* played together in the browser, feeling as if the game were made for two (SOTN Co-op's design, moved to the GBA). Each milestone gets a one-page design with testable acceptance criteria before the code.

| # | Milestone | Done when |
|---|---|---|
| M0 | Core, page and toolchain | The game plays in a browser; the module runs in it; a determinism test passes |
| M1 | Link and presence: couch and online, the partner on screen and on the map | Two games show each other in the same room, online and couch |
| M2 | Shared progression, live | "A finds it, and B has it within N frames" for each kind, on vanilla and a randomizer seed |
| M3 | Warp, revives, joint saves | Warp to the partner; die and get up beside them; save, reload, swap who hosts |
| M4 | Shared rooms: the same enemies | One enemy, killed once, gone in both games |
| M5 | The partner as a real second Samus, with rollback online | The partner's missile kills the enemy in both games |
| M6 | Bosses, escapes and the story together, the Zero Suit section included | Every boss beatable together; both escape together; no soft locks |
| M7 | Release 1.0 | A full playthrough by two people, online |
| Later | Phones, more than two players, PvP, then *Metroid Fusion* | — |

## Principles

1. **Jump in fast:** from "I have the ROM" to playing with a friend in under a minute.
2. **Each player runs their own game, kept in sync.** The engine stays one Samus, one camera; the work is in the syncing.
3. **Made for two:** the partner on screen, shared enemies, bosses together, revives; not just shared inventory.
4. **Independent, but never far apart:** go your own way; the warp brings you back.
5. **Vanilla by default, every change a setting.**
6. **No game data, ever:** a patch of our own code, applied in the browser to the player's ROM.
7. **No servers of ours:** a static site; codes meet on a public relay; play is direct.
8. **Randomizer first:** co-op features hold on randomized seeds too.

## Where each stands

| # | Milestone | State |
|---|---|---|
| M0 | Core, page and toolchain | **Done.** mGBA in wasm; ROM drop, patch and play in the browser; module runs through two hooks; determinism test |
| M1 | Link and presence | **Done, prototype.** Online (WebRTC + room codes, two browser tabs linked in the smoke test), couch (two games, two devices), solo. The partner's Samus is drawn in your game when you share a room; the finder shows where she is otherwise. Your partner is on your pause map too (D44, [design](design/go-to-partner.md)) |
| M2 | Shared progression | **Done, on vanilla and randomizer seeds.** Upgrades and tanks are shared as a union that only grows (D26): live, on a late join, on reconnect and on reloading a file, with settings to turn each off. Tested with real pickups: a tank vanishes from the partner's room, the partner really morphs with the Morph Ball. The world is shared too (D43, [design](design/shared-world.md)): the explored map (and the HUD's minimap), map stations, hatches (live in your room), the story's events and scenes seen; boss kills (D38); blocks that never reform, and a shared room's blocks live (D45). On a randomizer seed (D66, made in the app), the partner gets what was found where: the seed's item, not the place's original (test) |
| M3 | Warp, revives, joint saves | **Done.** Falling revives you beside your partner, except in a boss fight, where you stay down until they win it ([design](design/revive.md), D38). Saving in either game saves both, at the saver's station, and both-down Continue puts you both back there; saves live in the browser ([design](design/joint-saves.md), D39). L on the map takes you to your partner, onto their last spot standing ([design](design/go-to-partner.md), D40). Saving refills you both (a setting, on), and Your saves downloads or loads `.sav` files (D41) |
| M4 | Shared rooms: same enemies | **Done, prototype.** Room authority ([design](design/shared-enemies.md), D29): in one room both fight the same enemies; the guest's real shots hurt and kill them, one drop; whoever came in first runs the room. Enemy health comes from the Difficulty (D37). You see the partner's shots, their effects and their power bomb blasts (D32, D50, D53, D54). Enemies go for the nearer Samus (D47). Every regular enemy is shared, Tourian's, Chozodia's (its black pirates too) and the Imago area's included (D57, D58, D64) |
| M5 | The partner as a real second Samus | **Partly there.** The partner's missile kills the enemy in both games (through shared enemies, M4), and they're drawn whole, with their own beams, through door fades (D49-D53). Online, the partner is drawn where they are by now, run ahead by the game's own movement (D65). **Not yet:** the partner as a real body running Samus's code in your game (#10), and rollback of that body as SOTN Co-op does it (#11); Tucker: smooth, responsive netplay is integral to the product. With them: guests' enemies moved on to now (#12), a netplay test suite (#13), a relay for strict networks (#14) |
| M6 | Bosses, escapes, the story together | **Mostly there; left: every boss from a real save (#15), the Zero Suit section and Chozodia (#16), a soft-lock audit (#17), Kraid's body after death (#8).** One boss, fought together ([design](design/shared-bosses.md), D36): the authority's game runs it and the guest's runs the same fight from its state; it goes after one of you at a time (Boss aggro); a kill in one kills it in the other, which plays its own death. Its health and your damage come from the Difficulty (D37). Tested in each boss room that's reachable without story events. Bosses are fought together and story scenes seen together ([design](design/together.md), D35): a boss room or a scene on the way in brings the partner, and scenes end for both at once. Ridley, the Acid Worm and Deorem are tested too, Deorem's health check is scaled, and a partner who arrives mid-fight gets the room's blocks (D42). The world's events are shared (D43). Escapes are together: one timer, and out together, or both fail ([design](design/escapes.md), D46). The Ruins Test is fought together too, and both get the Fully Powered Suit (D62) |
| M7 | Release 1.0 | **Started; left: a full two-person playthrough online (#18), versions and release notes (#19), the report relay deployed (#21).** The site is live on GitHub Pages and republished on each push (D31); a join link takes your partner straight into your room. Not yet: a full playthrough by two people |

## Known gaps in the prototype

- **Not checked by hand** in a real browser with a person at the keys. Checked headless: menus, settings, solo and the online lobby, by screenshots.
- **Revives:** while down in a boss fight you're at the Game Over screen (D63); spectating the fight is not built.
- **Saves:** kept in the browser; clearing site data loses any you haven't downloaded (Your saves).
- **Not yet played by hand** since enemies became shared.
- **No TURN server:** strict networks (some workplaces, some mobile hotspots) won't connect (#14).
- **Two players only** (D27; #26).
- **Randomizer:** split pools only, items look like their original until taken (#9); fixed logic options (#28).

## Plan from here (as of 2026-12-06)

Open work is in [GitHub issues](https://github.com/tucker-bower/mzm-coop/issues), each labelled by milestone (`M5`, `M6`, `M7`) and area (`netplay`, `sotn-parity`, `later`, `tucker` = needs Tucker). In order:

1. **Netplay first (Tucker's priority):** the netplay test suite (#13), so changes are measured; then the partner body (#10) and its rollback (#11); then guests' enemies moved on to now (#12) and a relay for strict networks (#14).
2. **M6, the story together:** every boss from a real save (#15), the Zero Suit section and Chozodia (#16), a soft-lock audit (#17), Kraid's body (#8).
3. **SOTN Co-op's standard:** milestone design docs (#24), a security audit of what the partner sends (#23), the partner's sounds (#22), a licences folder (#30), the module build's stale objects (#29).
4. **M7, 1.0:** the relay deployed (#21, Tucker), a full playthrough online (#18, Tucker), versions and release notes (#19), then a nightly agent for MZM reports (#20).
5. **After 1.0:** randomizer mixed pools and settings (#9, #28), phones (#25), 3-4 players (#26), PvP and a boss rush (#27), then *Metroid Fusion*.

