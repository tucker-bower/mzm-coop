# tools/rando

Generators for the randomizer's data (D66). Their output is committed in `web/src/rando/`; run them again only to update the logic or the places. Neither runs the code it reads.

| File | What it does |
|---|---|
| `export_logic.py` | Reads the Archipelago Metroid: Zero Mission world's Python with `ast` (never imports it) and writes `web/src/rando/logic.json`: regions, connections and locations as rule trees, with D66's options folded in and the Tourian-escape-to-Chozodia connection added. `python3 -I tools/rando/export_logic.py <ap-world-dir> > web/src/rando/logic.json` (the world at commit 22ddd9a) |
| `export_locations.py` | Reads MZMR's `mzmr/Items/Location.cs` and writes `web/src/rando/locations.json`: the 100 places, their rooms, map squares and ROM offsets |

Licences: [web/src/rando/NOTICE.md](../../web/src/rando/NOTICE.md).
