import { gameAt, warp, G, sprites } from "./lib.ts";
import { setEvent } from "./fight.ts";
for (const ev of [false, true]) {
  for (const [a, r] of [[5, 64], [6, 42]]) {
    const g = await gameAt(); g.runFrame(0);
    if (ev) setEvent(g, G.EVENT_FULLY_POWERED_SUIT_OBTAINED);
    try { warp(g, a, r); } catch { console.log("no warp", a, r); continue; }
    for (let i = 0; i < 60; i++) g.runFrame(0);
    console.log("event", ev, a, r, "at", g.read8(G.gCurrentArea), g.read8(G.gCurrentRoom), "sprites", sprites(g).filter((s) => !s.secondary).map((s) => s.id).join(","));
  }
}
