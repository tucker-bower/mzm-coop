# harness/tests

Each file exports `tests: Test[]`; `harness/run.ts` runs them (`npm test`, which re-runs only what changed since the last pass; `--all` to force). Most run real games from the player's ROM (in `roms/`, never committed) and skip without it. New tests are mutation-checked: break the code they cover and see them fail.

| File | Tests |
|---|---|
| `pure.ts` | No ROM, no emulator: settings, the protocol's checks, prediction, handshakes (seeds too), save slots, the committed patch's source hash |
| `core.ts` | The emulator: determinism, many games at once, the module staying alive |
| `patch.ts` | The patch and the mailbox's layout |
| `memory.ts` | The mailbox and module RAM stay free in every area |
| `ext.ts` | The extension bank (D49) |
| `presence.ts` | The partner drawn in your game, in place and in colour |
| `partner_body.ts` | The partner as a real second Samus: physics fidelity (run, jump, morph, wall-jump), zero leakage, drift snap recovery, fallback (#10) |
| `rollback.ts` | Partner-body rollback at 100/200/300 ms RTT + 2% loss vs D65 baseline, ease-out smoothness, Rollback netcode toggle (#11) |
| `predict.ts` | The partner drawn where they are by now over a slow link (D65) |
| `netplay.ts` | Simulated bad connections (`lan`, `country`, `playtest`, `wifi`): partner lag, drawn error, shared enemy convergence, hitch rebase (#13) |
| `doors.ts` | The partner through door fades (D52) |
| `shots.ts`, `power_bomb.ts` | The partner's shots, effects and power bombs (D50, D53, D54) |
| `sounds.ts` | Partner's sounds in your room, attenuated by distance, zero echo (#22, D71) |
| `progress.ts` | Shared progression by real pickups (M2, D26) |
| `own_tanks.ts` | Sharing off: each player's own tanks and upgrades (D79) |
| `world.ts`, `blocks.ts` | The shared world and blocks (D43, D45) |
| `map_partner.ts`, `go.ts` | The partner on the map; L to go to them (D40, D44) |
| `save.ts`, `revive.ts` | Joint saves; falling, revives and the Game Over (D38, D39, D63) |
| `enemies.ts`, `more_enemies.ts`, `aim.ts` | Shared enemies, all kinds, going for the nearer Samus (M4, D29, D47, D57, D58, D64) |
| `metroids.ts`, `locked_rooms.ts` | Metroids shared while frozen; rooms that lock until their enemies are dead unlock for both (D80) |
| `metroid_hold.ts`, `on_screen.ts` | A Metroid's hold on either player and its end by their bombs; enemies that wait to be on screen, for either player (D81) |
| `bosses.ts`, `late_bosses.ts`, `bosses_all.ts`, `together.ts`, `ruins_test.ts` | Bosses and scenes together, every boss beaten to completion (D35, D36, D42, D62, D70) |
| `boss_speed.ts` | No lag for the mod's work in the big fights: Ridley, the Acid Worm, both Deorems (#66, D79) |
| `escape.ts` | Escapes together (D46) |
| `zero_suit.ts` | Zero Suit section & Chozodia: shared alarm, revive, pending abilities, Ruins Test cutscenes, cross-suit warp guard, joint save (D69) |
| `softlocks.ts` | Two-player soft-lock audit tests: elevator/tunnel L-warp guards, asymmetric Imago supers, simultaneous saves, dying-during-scene, revive-during-escape (#17) |
| `report.ts` | What F9 saves (D59, D61) |
| `rando.ts` | The randomizer: beatable seeds, the ROM bytes, swaps in the game, shared progression on a seed (D66) |
