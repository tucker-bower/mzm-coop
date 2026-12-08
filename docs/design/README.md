# docs/design

One-page designs, each with what it does and how it's tested. Decisions they make are in [../DECISION_LOG.md](../DECISION_LOG.md); where each milestone stands is in [../ROADMAP.md](../ROADMAP.md).

## Milestones

| File | What it covers |
|---|---|
| `M0-core-and-toolchain.md` | Core, page, mGBA WASM, patcher, and determinism (M0) |
| `M1-link-and-presence.md` | Online WebRTC & couch link, partner presence, pause map, finder (M1) |
| `M2-shared-progression.md` | Shared upgrades, tanks, world flags, blocks, and randomizer parity (M2) |
| `M3-warp-revives-saves.md` | L-warp to partner, revives, and joint saves (M3) |
| `M4-shared-enemies.md` | Room authority, shared enemies, nearest-Samus aim, partner weapons (M4) |
| `M5-partner-body-rollback.md` | Real second Samus physics, 32-frame rollback, netplay jitter buffer, guest extrapolation (M5) |
| `M6-story-together.md` | Every boss, Together pulls, escapes, Zero Suit/Chozodia, soft-lock audit (M6) |
| `M7-release.md` | Release 1.0 channels, What's new, F9 relay, partner sounds, UX & playthrough criteria (M7) |

## Features & Foundations

| File | What it covers |
|---|---|
| `extension-bank.md` | Our mGBA's extension bank: tiles, palettes, objects, commands and RAM for the mod (D49) |
| `shared-world.md` | The shared world (M2, D43): events, scenes seen, explored map, hatches, map stations |
| `go-to-partner.md` | Going to your partner from the map, and the partner on the pause map (M3, D40, D44) |
| `joint-saves.md` | Saving in either game saves both (M3, D39) |
| `revive.md` | Falling with a partner (M3, D38; D63 adds the Game Over screen) |
| `shared-enemies.md` | Room authority: one set of enemies in a shared room (M4, D29) |
| `partner-body.md` | Running MZM's own `SamusUpdate()` and graphics for the partner Samus (M5, D68) |
| `rollback.md` | Input streaming, 32-frame partner rollback, and reconciliation online (M5, D68) |
| `shared-bosses.md` | One boss, fought together (M6, D36, D62, D70) |
| `together.md` | Boss rooms and story scenes brought to both (M6, D35) |
| `escapes.md` | Escapes together: one timer, out together (M6, D46) |
| `zero-suit.md` | Zero Suit section and Chozodia stealth, cutscenes, revives and saves (M6, D69) |
| `softlock-audit.md` | Two-player soft-lock audit checklist and mitigations across MZM (M6, #17) |
| `partner-sounds.md` | Hearing your partner's Samus sounds in your room, attenuated by distance (M7, #22, D71) |
| `rando-settings.md` | Randomizer logic options, starting items, and sharing seed settings in HELO (#28, D72) |
| `world-saves-and-menu-ux.md` | World settings per save, Host/Join/Couch flows, auto-skip boot, dynamic button prompts (#42, D73) |
