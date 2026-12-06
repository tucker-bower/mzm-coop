"""Exports MZM Randomizer's item locations (MIT, biospark: github.com/biosp4rk/mzmr,
mzmr/Items/Location.cs) as data for our randomizer (D66): each location's number, area,
room, map tile, original item, and the ROM offsets of its block in the room data (clipdata,
and the background tile, 0 for a hidden tank). Read as text, never run.

usage: python3 -I tools/rando/export_locations.py <Location.cs> > web/src/rando/locations.json
"""
import json
import re
import sys

src = open(sys.argv[1], encoding="utf-8-sig").read()
out = []
for m in re.finditer(r"case (\d+):\s*return new Location\s*\{(.*?)\};", src, re.S):
    body = m.group(2)

    def field(k):
        f = re.search(rf"\b{k}\s*=\s*([^,\n]+)", body)
        if not f:
            sys.exit(f"export_locations: location {m.group(1)} has no {k}")
        return f.group(1).strip()

    def num(v):
        return int(v, 16) if v.startswith("0x") else int(v)

    out.append({
        "n": num(field("Number")), "area": num(field("Area")), "room": num(field("Room")),
        "mapX": num(field("MinimapX")), "mapY": num(field("MinimapY")),
        "clip": num(field("ClipdataOffset")), "bg1": num(field("BG1Offset")),
        "item": field("OrigItem").split(".")[1],
    })
if [o["n"] for o in out] != list(range(100)):
    sys.exit("export_locations: expected locations 0-99")
json.dump({"source": "github.com/biosp4rk/mzmr mzmr/Items/Location.cs (MIT)", "locations": out}, sys.stdout,
          separators=(",", ":"))
sys.stdout.write("\n")
