# Roadmap

The milestones are in the [README](../README.md#roadmap). This is where each stands.

| # | Milestone | State |
|---|---|---|
| M0 | Core, page and toolchain | **Done.** mGBA in wasm; ROM drop, patch and play in the browser; module runs through two hooks; determinism test |
| M1 | Link and presence | **Done, prototype.** Online (WebRTC + room codes, two browser tabs linked in the smoke test), couch (two games, two devices), solo. The partner's Samus is drawn in your game when you share a room; the finder shows where she is otherwise. Not yet: partner on the map screen |
| M2 | Shared progression | **Mostly done.** Upgrades and tanks are shared as a union that only grows (D26): live, on a late join, on reconnect and on reloading a file, with settings to turn each off. Tested with real pickups: a tank vanishes from the partner's room, the partner really morphs with the Morph Ball. Not yet: the map, bosses and events |
| M3 | Warp, revives, joint saves | — |
| M4 | Shared rooms: same enemies | — |
| M5 | The partner as a real second Samus | — |
| M6 | Bosses, escapes, the story together | — |
| M7 | Release 1.0 | — |

## Known gaps in the prototype

- **Not checked by hand** in a real browser with a person at the keys. Checked headless: menus, settings, solo and the online lobby, by screenshots.
- **The partner isn't drawn in crowded rooms**: 54 of 340 rooms (mostly bosses) leave fewer than two sprite graphics slots free (D23). A fallback is open work.
- **Enemies aren't shared yet** (M4): each player fights their own copy of the room.
- **No TURN server:** strict networks (some workplaces, some mobile hotspots) won't connect.
- **Couch needs a controller for player 2.** Two players on one keyboard isn't offered.
- **Controls aren't rebindable yet.** The Controls page lists the defaults.
- **The partner isn't drawn during door transitions or on the map.**
- **A shared suit may keep the old colours until the next room**, since the game sets Samus's palette at pickup.
- **Two players only** (D27).
