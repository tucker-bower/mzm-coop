# Roadmap

The milestones are in the [README](../README.md#roadmap). This is where each stands.

| # | Milestone | State |
|---|---|---|
| M0 | Core, page and toolchain | **Done.** mGBA in wasm; ROM drop, patch and play in the browser; module runs through two hooks; determinism test |
| M1 | Link and presence | **Done, prototype.** Online (WebRTC + room codes, two browser tabs linked in the smoke test), couch (two games, two devices), solo. The partner's Samus is drawn in your game when you share a room; the finder shows where she is otherwise. Not yet: partner on the map screen |
| M2 | Shared progression | Not started. Settings for it exist, marked SOON |
| M3 | Warp, revives, joint saves | — |
| M4 | Shared rooms: same enemies | — |
| M5 | The partner as a real second Samus | — |
| M6 | Bosses, escapes, the story together | — |
| M7 | Release 1.0 | — |

## Known gaps in the prototype

- **Not checked by hand** in a real browser with a person at the keys. Checked headless: menus, settings, solo and the online lobby, by screenshots.
- **Free RAM and VRAM checked only near the start** (research.md). The partner may glitch in boss rooms or other areas.
- **No TURN server:** strict networks (some workplaces, some mobile hotspots) won't connect.
- **Couch needs a controller for player 2.** Two players on one keyboard isn't offered.
- **Controls aren't rebindable yet.** The Controls page lists the defaults.
- **The partner isn't drawn during door transitions or on the map.**
