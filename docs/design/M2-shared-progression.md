# M2: Shared Progression

Retrospective milestone doc. **Status:** Done (vanilla and randomizer seeds).

## Goal
Keep upgrades, tanks, world flags, explored map tiles, hatches, and broken blocks synchronized live as a monotonic union—across normal play, late joins, reconnects, save reloads, and built-in randomizer seeds.

## Architecture & References
- **Shared world design:** [`shared-world.md`](shared-world.md) (D43).
- **Key decisions:** D26 (monotonic union of upgrades/tanks), D38 (boss kill flags), D43 (world events, cutscenes, hatches, map stations, explored minimap), D45 (permanent & live room blocks), D66 (in-app randomizer with split pools).

## Acceptance Criteria
- [x] **Upgrades & tanks:** picking up a beam/suit/ability or energy/ammo tank in game A grants it in game B within a few frames and removes the pickup from B's room; disabling individual sharing settings stops that category cleanly (`harness/tests/progress.ts`).
- [x] **World flags, map, and hatches:** events, seen cutscenes, map stations, explored tiles, and opened hatches sync live and on reconnect (`harness/tests/world.ts`).
- [x] **Blocks:** permanent blocks (never-reforming) stay broken across rooms and reloads; same-room blocks break live in both games (`harness/tests/blocks.ts`).
- [x] **Randomizer parity:** on a generated randomizer seed, collecting a randomized pickup grants the seed's placed item (not the vanilla item at that location) to both players (`harness/tests/rando.ts`).
