# M3: Warp, Revives, and Joint Saves

Retrospective milestone doc. **Status:** Done.

## Goal
Let partners regroup on demand, recover from death without breaking co-op pacing, and save/load/download joint progress from either console.

## Architecture & References
- **Warp to partner:** [`go-to-partner.md`](go-to-partner.md) (D40).
- **Revives & boss death:** [`revive.md`](revive.md) (D38, D63).
- **Joint saves:** [`joint-saves.md`](joint-saves.md) (D39, D41).

## Acceptance Criteria
- [x] **L-warp to partner:** pressing L on the pause map warps Samus to the partner's last safe standing spot, refusing unsafe states (different suit, mid-elevator, Chozo grab, ungrounded 1-tile crawl) (`harness/tests/go.ts`, `harness/tests/softlocks.ts`).
- [x] **Revives:** dying in a normal room revives beside the partner; dying during a boss fight holds on Game Over until the partner wins or both fall (`harness/tests/revive.ts`).
- [x] **Joint saves & reloads:** saving at a station in either game writes both games' SRAM to the saver's station, optionally refills both, survives swap-host reloads, and supports `.sav` export/import (`harness/tests/save.ts`).
