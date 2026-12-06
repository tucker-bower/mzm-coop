# Roadmap

The milestones are in the [README](../README.md#roadmap). This is where each stands.

| # | Milestone | State |
|---|---|---|
| M0 | Core, page and toolchain | **Done.** mGBA in wasm; ROM drop, patch and play in the browser; module runs through two hooks; determinism test |
| M1 | Link and presence | **Done, prototype.** Online (WebRTC + room codes, two browser tabs linked in the smoke test), couch (two games, two devices), solo. The partner's Samus is drawn in your game when you share a room; the finder shows where she is otherwise. Your partner is on your pause map too (D44, [design](design/go-to-partner.md)) |
| M2 | Shared progression | **Done on vanilla.** Upgrades and tanks are shared as a union that only grows (D26): live, on a late join, on reconnect and on reloading a file, with settings to turn each off. Tested with real pickups: a tank vanishes from the partner's room, the partner really morphs with the Morph Ball. The world is shared too (D43, [design](design/shared-world.md)): the explored map (and the HUD's minimap), map stations, hatches (live in your room), the story's events and scenes seen; boss kills (D38); blocks that never reform, and a shared room's blocks live (D45) |
| M3 | Warp, revives, joint saves | **Done.** Falling revives you beside your partner, except in a boss fight, where you stay down until they win it ([design](design/revive.md), D38). Saving in either game saves both, at the saver's station, and both-down Continue puts you both back there; saves live in the browser ([design](design/joint-saves.md), D39). L on the map takes you to your partner, onto their last spot standing ([design](design/go-to-partner.md), D40). Saving refills you both (a setting, on), and Your saves downloads or loads `.sav` files (D41) |
| M4 | Shared rooms: same enemies | **Started.** Room authority ([design](design/shared-enemies.md), D29): in one room both fight the same enemies; the guest's real shots hurt and kill them, one drop; whoever came in first runs the room. Enemy health comes from the Difficulty (D37). You see the partner's shots (D32). Enemies go for the nearer Samus (D47). |
| M5 | The partner as a real second Samus | — |
| M6 | Bosses, escapes, the story together | **Started.** One boss, fought together ([design](design/shared-bosses.md), D36): the authority's game runs it and the guest's runs the same fight from its state; it goes after one of you at a time (Boss aggro); a kill in one kills it in the other, which plays its own death. Its health and your damage come from the Difficulty (D37). Tested in each boss room that's reachable without story events. Bosses are fought together and story scenes seen together ([design](design/together.md), D35): a boss room or a scene on the way in brings the partner, and scenes end for both at once. Ridley, the Acid Worm and Deorem are tested too, Deorem's health check is scaled, and a partner who arrives mid-fight gets the room's blocks (D42). The world's events are shared (D43). Escapes are together: one timer, and out together, or both fail ([design](design/escapes.md), D46) |
| M7 | Release 1.0 | **Started.** The site is live on GitHub Pages and republished on each push (D31); a join link takes your partner straight into your room. Not yet: a full playthrough by two people |

## Known gaps in the prototype

- **Not checked by hand** in a real browser with a person at the keys. Checked headless: menus, settings, solo and the online lobby, by screenshots.
- **The partner is only a marker in crowded rooms**: 22 of 340 rooms (mostly bosses) leave no sprite graphics slot free (D23). There the partner is a helmet over their head (D48), not their Samus. The 32 rooms with one slot free draw the partner without the arm cannon or screw attack.
- **Bosses:** a partner who arrives mid-fight gets the room's blocks (D42), but not the Acid Worm's acid level or palette changes made before.
- **Revives:** while down you see a blank screen, not the fight.
- **Saves:** kept in the browser; clearing site data loses any you haven't downloaded (Your saves).
- **Your partner's shots use your beam's look.** Upgrades are shared, so the beams match unless one of you has switched a beam off, or in the Zero Suit section. Their explosions and the power bomb's blast aren't shown yet.
- **Not yet played by hand** since enemies became shared.
- **No TURN server:** strict networks (some workplaces, some mobile hotspots) won't connect.
- **Couch needs a controller for player 2.** Two players on one keyboard isn't offered.
- **Controls aren't rebindable yet.** The Controls page lists the defaults.
- **The partner isn't drawn during door transitions.**
- **A shared suit may keep the old colours until the next room**, since the game sets Samus's palette at pickup.
- **Two players only** (D27).
