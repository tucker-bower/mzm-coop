# Randomizer Settings (#28)

One-page design for configurable randomizer logic options, starting items, and sharing seed settings in `HELO`. Extends the in-app randomizer (D66).

## Goal
Let players tailor a randomizer seed's difficulty and pacing—logic tier, Infinite Bomb Jump (IBJ), wall jumps, hazard runs, and starting items—while guaranteeing both partners generate the exact same randomized ROM from the host's `HELO`.

## Options Considered

### Logic Export Strategy
1. **Multiple exported JSON files (one per combination):** 3 × 3 × 2 × 2 = 36 combinations; bloats the bundle and complicates maintenance.
2. **Runtime option predicates in `logic.json` (Recommended):** keep `tools/rando/export_logic.py` AST-only and emit `{ "t": "opt", "name": "logic"|"ibj"|"walljumps"|"hazards", "min": n }` nodes wherever AP's rules depend on those four options. `sweep()` evaluates them in O(1) against the active `Settings`. One compact `logic.json` covers every combination.

### Starting Items Representation
1. **Host injects starting items over the mailbox at game start:** breaks solo/offline determinism and requires special-casing reloads and Zero Suit.
2. **Write `startBeams` / `startSuit` into `CoopRandoTable` in the randomized ROM (Recommended):** `randomizeRom()` encodes the starting-item bitmasks into `CoopRandoTable` (version 2); `CoopRandoFrame()` grants and activates any unowned starting bits on the first frame of `GM_INGAME` (before room 0 sprites spawn, and skipped while `SUIT_SUITLESS`). Because `beamBombs`/`suitMisc` are monotonic in MZM, manually toggling an item off in the Status Screen is preserved.
   - In split pools, the 14 ability locations still hold a bijection of all 14 abilities: non-starting abilities are placed first by assumed fill (with starting items pre-seeded in `held`/`assumed`), and the starting items fill the remaining ability slot(s). In-game, `module/rando.c` sees the starting ability is already owned, so its statue/pedestal spawns already-collected—zero cycle soft-locks and 100% completion still reaches 100%.

### Settings Exposed (`agent-default`)
- **Logic:** `Simple` | `Normal` *(default)* | `Advanced`
- **Bomb jumps (IBJ):** `Off` | `Vertical` *(default)* | `Full` (horizontal + vertical)
- **Wall jumps in logic:** `Off` | `On` *(default)*
- **Hazard runs:** `Off` *(default)* | `Normal`
- **Starting items:** `None` *(default)* | `Morph Ball` | `Morph + Bombs` | `Power Grip`

### Wire & Persistence
- Bump `RANDO_VERSION` to `2` and include the canonical settings tag in the RNG seed key so any setting change deterministically produces a fresh, versioned placement.
- Save keys (`slotsFor`) keep `:rando:<seed>` for default settings and append `:<settingsTag>` for non-default settings so different settings on the same seed name don't overwrite each other's saves.
- `HELO` carries optional `randoSettings?: Settings` alongside `rando?: string`, strictly validated by `parseReliable()` (#23). `handshake()` treats differing `randoSettings` (even on the same seed name) as a seed mismatch so the joiner is offered to switch to the host's exact seed + settings and produces an identical ROM SHA-1.

## Risks & Mitigations
- **Unbeatable strict combinations (e.g. Simple + IBJ Off + Wall Jumps Off + Start None):** verified empirically across all combinations in `harness/tests/rando.ts` (and vanilla beatability checked under strict settings).
- **Status screen toggles / Zero Suit clobbering:** `CoopRandoFrame()` checks `~gEquipment.beamBombs` / `~gEquipment.suitMisc` (which MZM never clears on toggle or Zero Suit) and skips while `SUIT_SUITLESS`.
- **Untrusted `HELO.randoSettings`:** `sanitizeRandoSettings()` rejects unknown keys/values or `randoSettings` sent without `rando`.

## Acceptance Criteria
- [x] **Logic options change reachability & placement:** `Simple` vs `Normal` vs `Advanced`, `IBJ` (`off`/`vertical`/`full`), `Wall jumps` (`off`/`on`), and `Hazard runs` (`off`/`normal`) each alter `sweep()` reachability and produce beatable placements (`harness/tests/rando.ts`, plus 720-seed stress check across all 144 combinations).
- [x] **Starting items work in real gameplay:** on a seed with `start: "morph_bombs"` or `"grip"`, Samus starts with those items owned and active on frame 1 (able to morph/bomb), the slot holding a starting item spawns already-collected, and toggling an item off on the Status Screen stays off (`harness/tests/rando.ts`).
- [x] **Settings shared & validated in `HELO`:** `parseReliable()` accepts valid `randoSettings` and rejects malformed payloads; `handshake()` detects a settings mismatch even on the same seed name and lets the joiner switch to match the host's exact ROM SHA-1 (`harness/tests/pure.ts`, `harness/tests/rando.ts`).
- [x] **UI & spoiler log:** Randomizer menu edits settings cleanly (`web/src/ui/screens/rando_settings.ts`), persists them across reloads, regenerates active seeds on change, and lists active settings in the spoiler log.
