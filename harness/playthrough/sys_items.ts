// Sweep: every tank and every upgrade in the game (#63), taken by A or B by touch, the partner in
// the room or elsewhere, sharing on or off (settings.ts shareTanks, shareAbilities). Checked: what
// each game's equipment gained, each item recorded once, gone from (or kept in) the partner's
// room, the partner told once, nothing doubled or lost.
//   node harness/playthrough/sys_items.ts [on|off] [part/of] [area:room ...]     (default: on 0/1)
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { itemsOf } from "../lib.ts";
import { G, Key, warp, playing, sprites, AREA, OUTDIR, gear, pos, room, worldDiff, world, watchedPair, logger, Clip, clipAt, placeAt, PSPRITE, POSE, type Watch } from "./sys_lib.ts";
import type { Game } from "../lib.ts";

const args = process.argv.slice(2);
const sharing = args.includes("off") ? 0 : 1;
const part = (args.find((a) => /^\d+\/\d+$/.test(a)) ?? "0/1").split("/").map(Number);
const only = args.filter((a) => /^\d+:\d+$/.test(a));
const mutate = args.includes("mutate");
const { log } = logger(`sys_items_${sharing ? "on" : "off"}_${part[0]}`);

type Side = "a" | "b";
interface Item { area: number; room: number; kind: string; x: number; y: number; hidden: boolean; name: string }
const TYPE: Record<string, number> = { E: G.ITEM_TYPE_ENERGY, M: G.ITEM_TYPE_MISSILE, S: G.ITEM_TYPE_SUPER_MISSILE, P: G.ITEM_TYPE_POWER_BOMB };
const NAME: Record<string, string> = { E: "Energy Tank", M: "Missile Tank", S: "Super Missile Tank", P: "Power Bomb Tank" };
const survey = JSON.parse(readFileSync(join(OUTDIR, "sys_survey.json"), "utf8"));
const items: Item[] = [];
for (const r of survey) for (const t of r.tanks ?? [])
  items.push({ area: r.area, room: r.room, kind: t.kind[0], x: t.x, y: t.y, hidden: t.kind[1] === "h", name: NAME[t.kind[0]] });
/** Upgrades (rando/locations.json): the room, the bit, and its name. */
const UP: [number, number, "beams" | "suit", number, string][] = [
  [0, 0, "suit", 0x40, "Morph Ball"], [0, 5, "beams", 1, "Long Beam"], [0, 27, "suit", 0x10, "Varia Suit"], // (the Charge Beam is Deorem's drop: sys_items2.ts)
  [0, 25, "beams", 0x80, "Bombs"], [1, 33, "suit", 4, "Space Jump"], [1, 34, "suit", 2, "Speed Booster"], [2, 18, "suit", 8, "Screw Attack"],
  [2, 27, "beams", 4, "Wave Beam"], [2, 8, "beams", 2, "Ice Beam"], [2, 13, "suit", 1, "Hi-Jump"], [3, 13, "suit", 0x20, "Gravity Suit"],
  [5, 12, "suit", 0x80, "Power Grip"], [5, 14, "beams", 8, "Plasma Beam"],
];
const upgrades: Item[] = UP.map(([area, rm, , , name]) => ({ area, room: rm, kind: "U", x: -1, y: -1, hidden: false, name }));
items.unshift(...upgrades); // first: a hidden tank's power bomb needs the ball

const E = G.gEquipment;
const eq = (g: Game) => ({
  E: g.read16(E + G.EQ_MAX_ENERGY), M: g.read16(E + G.EQ_MAX_MISSILES), S: g.read8(E + G.EQ_MAX_SUPERS), P: g.read8(E + G.EQ_MAX_PBS),
  e: g.read16(E + G.EQ_CUR_ENERGY), m: g.read16(E + G.EQ_CUR_MISSILES), s: g.read8(E + G.EQ_MAX_SUPERS + 6), p: g.read8(E + G.EQ_CUR_PBS),
  beams: g.read8(E + G.EQ_BEAMS), suit: g.read8(E + G.EQ_SUIT),
});
const INC: Record<string, number> = { E: 100, M: 5, S: 2, P: 2 };
const isTank = (c: number) => c >= G.CLIP_BEHAVIOR_ENERGY_TANK - 4 && c <= G.CLIP_BEHAVIOR_POWER_BOMB_TANK + 4 && c !== 0;
const live = (g: Game, it: Item) => { const c = clipAt(g, it.x, it.y); return c >= G.CLIP_BEHAVIOR_ENERGY_TANK && c <= G.CLIP_BEHAVIOR_POWER_BOMB_TANK + 4; };
const entries = (g: Game, it: Item) => itemsOf(g, it.area).filter((i) => i[0] === it.room && (it.kind === "U" ? i[1] === G.ITEM_TYPE_ABILITY : i[2] === it.x && i[3] === it.y)).length;
const k2 = (side: Side, k: number): [number, number] => (side === "a" ? [k, 0] : [0, k]);
/** Solid by collision type (air is type 0). */
function isSolid(g: Game, x: number, y: number): boolean {
  const T = G.gTilemapAndClipPointers, B = G.gBgPointersAndDimensions;
  const w = g.read16(B + G.BG_CLIP_WIDTH);
  if (x < 0 || y < 0 || x >= w || y >= g.read16(B + G.BG_CLIP_HEIGHT)) return true;
  const clip = g.read16(g.read32(B + G.BG_CLIP_DECOMP) + (y * w + x) * 2);
  return g.read8(g.read32(T + 4) + clip) !== 0;
}

/** Reveals a hidden tank with a real power bomb laid from the nearest standing spot. */
function reveal(w: Watch, side: Side, it: Item): boolean {
  const g = w.p[side].game;
  let best: [number, number, number] | null = null;
  for (let dy = -4; dy <= 9; dy++) for (let dx = -9; dx <= 9; dx++) {
    const x = it.x + dx, y = it.y + dy;
    if (isSolid(g, x, y) || !isSolid(g, x, y + 1)) continue;
    const low = isSolid(g, x, y - 1) || isSolid(g, x, y - 2); // a tunnel: only if there's nowhere to stand
    const d = Math.abs(dx) + Math.abs(dy) * 1.5 + (low ? 50 : 0);
    if (!best || d < best[2]) best = [x, y, d];
  }
  if (!best) { log(`   no spot to lay a power bomb near ${it.x},${it.y}`); return false; }
  placeAt(g, best[0] * 16 + 8, (best[1] + 1) * 16 - 1);
  w.run(20);
  const press = (k: number, n: number) => w.run(n, ...k2(side, k));
  for (let i = 0; i < 4 && ![G.SPOSE_MORPH_BALL, POSE.ROLLING].includes(g.read8(G.gSamusData + G.SD_POSE)); i++) { press(Key.Down, 4); press(0, 10); }
  press(Key.R, 6); press(Key.R | Key.B, 2); press(Key.R, 10);
  const ok = w.until(() => live(g, it), 400) >= 0;
  w.until(() => g.read8(G.gCurrentPowerBomb) === 0, 500);
  press(Key.Up, 4); press(0, 20);
  return ok;
}

/** Puts a Samus on a tank, or shoots a statue's ball open and walks into it; then its banner is
 * answered as a player would. Returns whether the item was taken. */
function take(w: Watch, side: Side, it: Item): boolean {
  const g = w.p[side].game;
  const n0 = g.read8(G.gNumberOfItemsCollected + it.area);
  if (it.kind !== "U") {
    if (it.hidden && !live(g, it) && !reveal(w, side, it)) return false;
    placeAt(g, it.x * 16 + 8, (it.y + 1) * 16 - 0.25);
  } else {
    const ball = sprites(g).find((s) => (s.secondary ? s.id === G.SSPRITE_CHOZO_BALL : [G.PSPRITE_MORPH_BALL, PSPRITE.CHARGE_BEAM, PSPRITE.POWER_GRIP].includes(s.id)));
    if (!ball) return false;
    const bx = ball.x * 16, by = ball.y * 16;
    if (ball.secondary) {
      // In front of the statue: the side with room to stand, 3 blocks off, on the floor.
      const col = Math.floor(ball.x), row = Math.floor(ball.y);
      const clear = (d: number) => [1, 2, 3].every((k) => !isSolid(g, col + d * k, row));
      const statue = sprites(g).find((s) => !s.secondary && Math.abs(s.x - ball.x) < 4 && s.y > ball.y - 1);
      const d = statue && Math.abs(statue.x - ball.x) > 0.2 ? Math.sign(ball.x - statue.x) : clear(1) ? 1 : -1;
      const dir = d > 0 ? Key.Left : Key.Right;
      const pose0 = () => sprites(g).find((s) => s.slot === ball.slot)?.pose ?? 0;
      const start = pose0();
      for (const off of [3, 2, 1, 4, 5]) {
        const c = col + d * off;
        if (isSolid(g, c, row)) continue;
        let fy = row; while (!isSolid(g, c, fy) && fy < row + 8) fy++;
        if (fy > row + 2 && off < 6) continue; // off the statue's step: the walk in would need a jump
        placeAt(g, c * 16 + 8, fy * 16 - 0.25);
        w.run(20);
        w.run(3, ...k2(side, dir));
        // Standing shots, then shots through a jump.
        for (let i = 0; i < 160 && pose0() === start; i++) w.step(...k2(side, (i % 12 < 2 ? Key.B : 0) | (i > 50 && i % 50 < 14 ? Key.A : 0)));
        if (pose0() !== start) break;
      }
      if (pose0() === start) { log(`   ball not opened (samus ${pos(g).x},${pos(g).y} ball ${bx},${by} dir ${d})`); return false; }
      w.run(60);
      for (let i = 0; i < 240 && !g.read16(G.gPreventMovementTimer) && g.read16(G.gMainGameMode) === G.GM_INGAME; i++)
        w.step(...k2(side, (pos(g).x < bx ? Key.Right : Key.Left) | (i % 60 > 30 && i % 60 < 50 ? Key.A : 0)));
    } else {
      placeAt(g, bx, by + 4);
    }
  }
  return answer(w, side, () => g.read8(G.gNumberOfItemsCollected + it.area) > n0);
}
/** Presses A at banners (and through the status screen an upgrade opens) until `done` and in play. */
function answer(w: Watch, side: Side, done: () => boolean, max = 1500): boolean {
  const g = w.p[side].game;
  let calm = 0;
  for (let i = 0; i < max && calm < 40; i++) {
    calm = done() && playing(g) && !g.read16(G.gPreventMovementTimer) && g.read8(G.gSamusData + G.SD_POSE) !== POSE.FACING_THE_FOREGROUND ? calm + 1 : 0;
    w.step(...k2(side, calm === 0 && i > 60 && i % 24 < 3 ? Key.A : playing(g) && g.read8(G.gSamusData + G.SD_POSE) === POSE.FACING_THE_FOREGROUND && i % 24 > 12 ? Key.Right : 0)); // (Varia leaves her facing us until a direction)
  }
  return calm >= 40;
}

const results: { ok: boolean; line: string }[] = [];
const newPair = async () => {
  const w = await watchedPair(sharing ? {} : { shareTanks: 0, shareAbilities: 0 }, undefined, log);
  w.equipment = !!sharing;
  for (const g of [w.p.a.game, w.p.b.game]) gear(g, { energy: 99 });
  return w;
};
let w = await newPair();
const fresh = args.includes("fresh");
const mine = items.map((it, n) => ({ it, n })).filter(({ it, n }) => (only.length ? only.includes(`${it.area}:${it.room}`) : n % part[1] === part[0]));
for (const { it, n } of mine) {
  const by: Side = n % 2 ? "b" : "a", other: Side = by === "a" ? "b" : "a";
  const together = sharing ? Math.floor(n / 2) % 3 !== 2 : true;
  const T = w.p[by].game, P = w.p[other].game;
  const label = `${AREA[it.area]} ${it.room} ${it.name}${it.hidden ? " (hidden)" : ""}${it.kind === "U" ? "" : ` @${it.x},${it.y}`}`;
  w.label = `item ${it.area}:${it.room} ${it.name}`;
  const f0 = w.failures.length;
  const bad: string[] = [];
  const clip = new Clip(1400);
  try {
    for (const g of [T, P]) { g.write16(E + G.EQ_MAX_ENERGY, 299); g.write16(E + G.EQ_CUR_ENERGY, 299); }
    warp(T, it.area, it.room, 0xff, () => w.step());
    if (together) warp(P, it.area, it.room, 0xff, () => w.step());
    else warp(P, it.area === 5 ? 0 : 5, it.area === 5 ? 4 : 1, 0xff, () => w.step());
    // Set-up: the same tanks in both, below the caps, partly used.
    for (const g of [T, P]) {
      { const top = it.kind === "E" ? 299 : 899; g.write16(E + G.EQ_MAX_ENERGY, top); g.write16(E + G.EQ_CUR_ENERGY, top - 49); }
      g.write16(E + G.EQ_MAX_MISSILES, 50); g.write16(E + G.EQ_CUR_MISSILES, 20);
      g.write8(E + G.EQ_MAX_SUPERS, 10); g.write8(E + G.EQ_MAX_SUPERS + 6, 4);
      g.write8(E + G.EQ_MAX_PBS, 6); g.write8(E + G.EQ_CUR_PBS, 3);
      if (it.hidden) { g.write8(E + G.EQ_BEAMS, g.read8(E + G.EQ_BEAMS) | 0x80); g.write8(E + G.EQ_BEAMS_ON, g.read8(E + G.EQ_BEAMS_ON) | 0x80); g.write8(E + G.EQ_SUIT, g.read8(E + G.EQ_SUIT) | 0x40); g.write8(E + G.EQ_SUIT_ON, g.read8(E + G.EQ_SUIT_ON) | 0x40); }
    }
    w.run(30);
    const t0 = eq(T), p0 = eq(P), notes0 = w.p[other].notes.length;
    w.clipA = by === "a" ? clip : null; w.clipB = by === "b" ? clip : null;
    const got = take(w, by, it);
    w.clipA = w.clipB = null;
    if (!got) bad.push(`SCRIPT: ${by.toUpperCase()} didn't take it (at ${room(T)} ${pos(T).x | 0},${pos(T).y | 0})`);
    else {
      w.run(60);
      const t1 = eq(T), p1 = eq(P);
      if (it.kind !== "U") {
        const k = it.kind as "E" | "M" | "S" | "P", inc = INC[k] + (mutate ? 1 : 0), cur = k.toLowerCase() as "e" | "m" | "s" | "p";
        if (t1[k] - t0[k] !== inc) bad.push(`finder's max ${t0[k]}->${t1[k]}`);
        if (k !== "E" && k !== "P" && !it.hidden && t1[cur] < t0[cur] + inc) bad.push(`finder's current ${t0[cur]}->${t1[cur]}`);
        if (p1[k] - p0[k] !== (sharing ? inc : 0)) bad.push(`partner's max ${p0[k]}->${p1[k]}`);
        if (p1[cur] > p0[cur] && sharing) bad.push(`partner refilled ${p0[cur]}->${p1[cur]} (Tanks refill: Finder)`);
        if (live(T, it)) bad.push("still in the finder's room");
        if (together && room(P) === room(T) && isTank(clipAt(P, it.x, it.y)) === !!sharing) bad.push(sharing ? "still in the partner's room" : "GONE from the partner's room though not shared");
      } else {
        const [, , f, bit] = UP.find((u) => u[4] === it.name)!;
        if (!(t1[f] & bit)) bad.push("finder doesn't have it");
        if (!!(p1[f] & bit) !== !!sharing) bad.push(sharing ? "partner doesn't have it" : "partner has it though not shared");
        if (together) {
          const left = sprites(P).filter((s) => (s.secondary ? s.id === G.SSPRITE_CHOZO_BALL : [G.PSPRITE_MORPH_BALL, PSPRITE.CHARGE_BEAM, PSPRITE.POWER_GRIP].includes(s.id))).length;
          if ((left > 0) === !!sharing) bad.push(sharing ? "its sprite is still in the partner's room" : "its sprite is gone from the partner's room");
        }
      }
      const told = w.p[other].notes.slice(notes0).filter((s) => s.includes(it.name)).length;
      if (told !== (sharing ? 1 : 0)) bad.push(`partner told ${told} times (${w.p[other].notes.slice(notes0).join("; ")})`);
      if (entries(T, it) !== 1) bad.push(`recorded ${entries(T, it)} times for the finder`);
      if (entries(P, it) !== sharing) bad.push(`recorded ${entries(P, it)} times for the partner`);
      if (sharing) {
        const d = worldDiff(world(w.p.a.game), world(w.p.b.game)).filter((s) => !s.startsWith("map"));
        if (d.length) bad.push(`worlds differ: ${d.join("; ")}`);
      }
      // The partner arrives after (sharing on), or takes their own (off).
      if (sharing && !together) {
        warp(P, it.area, it.room, 0xff, () => w.step());
        w.run(30);
        if (it.kind !== "U" && isTank(clipAt(P, it.x, it.y))) bad.push("there when the partner arrives after");
      } else if (!sharing) {
        const t2 = eq(T);
        const own = take(w, other, it);
        w.run(60);
        const p3 = eq(P), t3 = eq(T);
        if (!own) bad.push("the partner can't take their own");
        else {
          if (it.kind !== "U" && p3[it.kind as "E"] - p0[it.kind as "E"] !== INC[it.kind]) bad.push(`partner's own max ${p0[it.kind as "E"]}->${p3[it.kind as "E"]}`);
          if (it.kind !== "U" && t3[it.kind as "E"] !== t2[it.kind as "E"]) bad.push("finder's max moved on the partner's own");
        }
      }
    }
  } catch (e) {
    bad.push(`SCRIPT: ${(e as Error).message}`);
    w = await newPair();
  }
  if (bad.some((b) => b.startsWith("SCRIPT"))) { w.p.done(); const f = w.failures; w = await newPair(); w.failures = f; } // (a death, say: start clean)
  if (bad.length || n % 12 === 0) clip.sheet(`sys_item_${sharing ? "on" : "off"}_${it.area}_${it.room}_${it.kind}${it.x}`, 20);
  for (const f of w.failures.slice(f0)) bad.push(`watch: ${f.key} ${f.what}`);
  const line = `${bad.length ? "FAIL" : "ok  "} ${label}: ${by.toUpperCase()} takes it, partner ${together ? "there" : "elsewhere"}${bad.length ? ": " + bad.join(" | ") : ""}`;
  log(line);
  results.push({ ok: !bad.length, line });
}
log(`\n== ${results.filter((r) => r.ok).length} of ${results.length} ok (sharing ${sharing ? "on" : "off"}, part ${part.join("/")})`);
for (const r of results) if (!r.ok) log(r.line);
process.exit(results.every((r) => r.ok) ? 0 : 1);
