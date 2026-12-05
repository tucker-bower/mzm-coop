# Roadmap

The milestones are in the [README](../README.md#roadmap). This is where each stands.

| # | Milestone | State |
|---|---|---|
| M0 | Core, page and toolchain | **Done.** mGBA in wasm; ROM drop, patch and play in the browser; module runs through two hooks; determinism test |
| M1 | Link and presence | **Done, prototype.** Online (WebRTC + room codes, two browser tabs linked in the smoke test), couch (two games, two devices), solo. The partner's Samus is drawn in your game when you share a room; the finder shows where she is otherwise. Not yet: partner on the map screen |
| M2 | Shared progression | **Mostly done.** Upgrades and tanks are shared as a union that only grows (D26): live, on a late join, on reconnect and on reloading a file, with settings to turn each off. Tested with real pickups: a tank vanishes from the partner's room, the partner really morphs with the Morph Ball. Not yet: the map, bosses and events |
| M3 | Warp, revives, joint saves | — |
| M4 | Shared rooms: same enemies | **Started.** Room authority ([design](design/shared-enemies.md), D29): in one room both fight the same enemies; the guest's real shots hurt and kill them, one drop; whoever came in first runs the room. "Enemy health" works (200% with a partner). You see the partner's shots (D32). Not yet: enemies chasing the nearer Samus |
| M5 | The partner as a real second Samus | — |
| M6 | Bosses, escapes, the story together | **Started.** Bosses share one health pool ([design](design/shared-bosses.md), D33): each game runs its own boss, hits come off both, and a kill in one kills it in the other, which plays its own death. Tested in each boss room that's reachable without story events. Bosses are fought together and story scenes seen together ([design](design/together.md), D35): a boss room or a scene on the way in brings the partner, and scenes end for both at once. Not yet: Ridley, Acid Worm and Deorem tested, enemy health for bosses, shared events, escapes |
| M7 | Release 1.0 | **Started.** The site is live on GitHub Pages and republished on each push (D31); a join link takes your partner straight into your room. Not yet: a full playthrough by two people |

## Known gaps in the prototype

- **Not checked by hand** in a real browser with a person at the keys. Checked headless: menus, settings, solo and the online lobby, by screenshots.
- **The partner isn't drawn in crowded rooms**: 54 of 340 rooms (mostly bosses) leave fewer than two sprite graphics slots free (D23). A fallback is open work.
- **Bosses share health, not moves:** each of you sees your own copy of the boss, attacking you; hits and the kill are shared, and entering its room brings your partner (D35). With two of you they go down about twice as fast, since enemy health doesn't scale them yet.
- **Your partner's shots use your beam's look.** Upgrades are shared, so the beams match unless one of you has switched a beam off, or in the Zero Suit section. Their explosions and the power bomb's blast aren't shown yet.
- **Enemies chase the authority's Samus,** the one who came into the room first.
- **Not yet played by hand** since enemies became shared.
- **No TURN server:** strict networks (some workplaces, some mobile hotspots) won't connect.
- **Couch needs a controller for player 2.** Two players on one keyboard isn't offered.
- **Controls aren't rebindable yet.** The Controls page lists the defaults.
- **The partner isn't drawn during door transitions or on the map.**
- **A shared suit may keep the old colours until the next room**, since the game sets Samus's palette at pickup.
- **Two players only** (D27).
