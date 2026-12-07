# M4: Shared Rooms and Enemies

Retrospective milestone doc. **Status:** Done.

## Goal
When both players occupy the same room, both fight one shared set of enemies: whoever entered first is room authority, the guest's shots damage and kill authority's enemies, enemies target the nearer Samus, and both players see each other's projectiles and power bombs.

## Architecture & References
- **Shared enemies & room authority:** [`shared-enemies.md`](shared-enemies.md) (D29).
- **Key decisions:** D29 (first-entrant room authority, deterministic tie-break), D32/D50/D53/D54 (partner projectiles, beam effects, power bomb blasts), D37 (co-op difficulty HP scaling), D47 (nearest-Samus enemy AI targeting), D57/D58/D64 (Tourian, Chozodia, black pirates, Imago area coverage).

## Acceptance Criteria
- [x] **Room authority & shared HP:** entering a room assigns authority to the first entrant; guest hits reduce authority HP, kills remove the enemy in both games with a single drop (`harness/tests/enemies.ts`).
- [x] **Broad enemy coverage:** Tourian metroids, Chozodia space pirates (including black pirates), and Imago-area enemies sync cleanly (`harness/tests/more_enemies.ts`).
- [x] **Nearest-Samus targeting:** enemies aim at and chase whichever Samus is closer (`harness/tests/aim.ts`).
- [x] **Visible partner weapons:** partner beams, missiles, bombs, and power bomb blasts render in the local game (`harness/tests/shots.ts`, `harness/tests/power_bomb.ts`).
