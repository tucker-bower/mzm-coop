# harness

Headless tests in Node, real games at ~40× speed: `npm test` (tiers and flags in AGENTS.md). Game tests need `roms/mzm_us.gba` and are skipped without it.

| File | Holds |
|---|---|
| `run.ts` | The runner: a child process per file, in parallel; skips what passed on this build; `.env/out/history.jsonl` and `--history` |
| `test.ts` | `Test` and `Skip` |
| `lib.ts` | Making games: the co-op ROM, `ready()` (in game, as a checkpoint), `linkedPair()` (two linked hosts), `warp()`, `equip()`, `sprites()`, `brightness()`/`loadBrightness()` (the picture through a room's load), keys |
| `tests/pure.ts` | No ROM, no emulator: settings, protocol, progress union, suit colours, handshake, struct sizes |
| `tests/patch.ts` | The patch carries no game bytes, chains hooks, and its mailbox layout matches the module |
| `tests/core.ts` | The emulator: determinism, many games at once, heap growth |
| `tests/presence.ts` | Seeing the partner: drawing, whole in a room whose enemies fill every slot with the game's own sprites untouched, suit colours, the font |
| `tests/doors.ts` | Through a door together: the partner drawn through your fades, faded exactly as the game fades its sprites (D52) |
| `tests/ext.ts` | The extension bank (D49) through the core: layout, states, tiles and palettes, order, GAME, affine, no line limit, lifetime, commands |
| `tests/aim.ts` | Enemies go for the nearer Samus (D47): in both games, the two-block margin, not a partner down, gone or unlinked |
| `tests/more_enemies.ts` | Each kind shared since D57, in a room it lives in: the authority's in the guest's game, and killed in both |
| `tests/metroids.ts` | A Metroid frozen, thawed and killed by real shots from either player: one health in both games, one death, and both walk out of the locked room (#64, #65) |
| `tests/metroid_hold.ts` | A Metroid wakes for either player alone, holds whoever it touches, and that player's own bombs free them, in both roles (#73, #74) |
| `tests/on_screen.ts` | Enemies that wait to be on screen act for either player alone (#74) |
| `tests/locked_rooms.ts` | All ten rooms that lock until their enemies are dead unlock for a player whose game never ran the death (#65) |
| `tests/ruins_test.ts` | The Ruins Test fought together (D62): the pull, either one starting it, the guest's symbol shots, either one stepping into the reflection, both get the suit |
| `tests/report.ts` | A bug report (F9, D59/D61) from two linked games: places, link state, saves, savestates (one unpacked by tools/open_report.ts and loaded), the log |
| `tests/power_bomb.ts` | The partner's power bomb blast plays in your game in the same room (D54), hits nothing there, and isn't played from another room or late |
| `ext.ts` | Not a test: reading the extension bank |
| `spriteset.ts` | Not a test: which sprite graphics slots a room's spriteset loads (finding crowded rooms) |
| `tests/progress.ts` | Shared progression with real pickups: tanks, upgrades, late join, pause, sharing off; a taken upgrade gone from the partner's room (#49) |
| `tests/shots.ts` | The partner's shots, fired both ways, drawn exactly as their own game draws them; nothing from another room; drawn only; their effects too (D53) |
| `tests/bosses.ts` | One boss (D36): hits from both, at the same moment, a kill by either killing it in both its own way, the guest's fight a frame behind; aggro switching; health and damage taken by Difficulty (D37) |
| `tests/late_bosses.ts` | The bosses behind story events, each set in the file first (D42): Ridley, the Acid Worm and Deorem (both places) fought together as in `bosses.ts`; Deorem's health check with two players; a partner who comes back mid-fight gets the room's blocks |
| `fight.ts` | Not a test: both players into a boss room on the same frame of the fight, and the test every boss gets (`bosses.ts`, `late_bosses.ts`) |
| `tests/world.ts` | The shared world (D43): exploring shows on the other's map and HUD minimap; events, map stations and hatches both ways, not a file's difficulty or Deorem's place; a file loaded later gets it all; a hatch opened in your room opens live |
| `tests/save.ts` | Joint saves (D39): a station save saves both, at the station, each with their own things; a downed partner saves once up; both down, Continue puts both there; "Saving refills partner" on and off (D41) |
| `tests/escape.ts` | Escapes (D46): one timer, the ship waits for the partner, both fail together, a pause, a partner gone, Chozodia's ship, alone |
| `tests/blocks.ts` | Blocks (D45): never-reform blocks into the other's list and room; a shared room's blocks break and reform in both; the module's list insertion |
| `tests/own_tanks.ts` | Share tanks and Share upgrades off (#67): each takes their own by real pickups, in a shared room, arriving, hidden, and with the rule changed mid-game |
| `tests/map_partner.ts` | The partner on the pause map (D44): on their tile as their game has it, where the game puts yours on a shared tile, tinted, while yours blinks off, and blinking on another area's map (#68); not on a map they aren't on, the world map or the status screen |
| `tests/go.ts` | Going to the partner (D40): L on the map, onto their last spot standing, with the new area's music and the HUD intact; refused when they can't be reached; not during the map's fades or on the status screen; Easy Sleep when alone; a warp's and a go's load as dark as a door's (#51) |
| `tests/revive.ts` | Falling (D38): up beside the partner after the death plays; down in Kraid's fight until the partner kills him, who then stays dead; both down; revives off; alone; the revive's load dark (#54) |
| `tests/together.ts` | Bosses and scenes together (D35): a boss room brings the partner while the game waits; Kraid rising plays in both and both get control back together; a busy partner says no |
| `tests/enemies.ts` | Shared enemies in the Skree room: the same enemies, the guest's real shots, kills, who runs the room, enemy health, own sprites untouched |
| `tests/memory.ts` | The free EWRAM stays free in every area (slow, ~35 s) |
