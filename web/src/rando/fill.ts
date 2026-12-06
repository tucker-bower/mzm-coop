// Placing the items (D66): a seed, by assumed fill. Each item in turn, in a random order,
// goes to a random empty place that can be reached holding every item not yet placed, so
// whatever order they're found in, the game can be finished. Abilities go to the 14 places
// abilities were, and tanks to the 86 tanks' (each in its own pool, for now: a tank shown
// where a statue's ball was, or an ability as a block, needs the game's graphics changed).
// Deterministic: the same seed and settings give the same game, in any browser.
import { LOGIC, sweep, type Items, type Logic } from "./logic.ts";
import locationsData from "./locations.json" with { type: "json" };

export const RANDO_VERSION = 1;

/** Items as MZMR names them, in its numbering (module.h CoopRandoItem). */
export const ITEMS = ["Undefined", "None", "Energy", "Missile", "Super", "Power",
  "Long", "Charge", "Ice", "Wave", "Plasma", "Bomb", "Varia", "Gravity",
  "Morph", "Speed", "Hi", "Screw", "Space", "Grip"] as const;
export type Item = (typeof ITEMS)[number];

/** Each item's name in the logic. */
export const LOGIC_NAME: Record<Item, string> = {
  Undefined: "", None: "Nothing", Energy: "Energy Tank", Missile: "Missile Tank", Super: "Super Missile Tank",
  Power: "Power Bomb Tank", Long: "Long Beam", Charge: "Charge Beam", Ice: "Ice Beam", Wave: "Wave Beam",
  Plasma: "Plasma Beam", Bomb: "Bomb", Varia: "Varia Suit", Gravity: "Gravity Suit", Morph: "Morph Ball",
  Speed: "Speed Booster", Hi: "Hi-Jump", Screw: "Screw Attack", Space: "Space Jump", Grip: "Power Grip",
};

/** Names for players (the spoiler log). */
export const ITEM_LABEL: Record<Item, string> = {
  ...LOGIC_NAME, Undefined: "?", None: "Nothing", Hi: "Hi-Jump Boots", Bomb: "Bombs",
};

export const isTank = (i: Item) => i === "Energy" || i === "Missile" || i === "Super" || i === "Power";

export interface Place {
  /** MZMR's number, 0-99 (and the logic's location id). */
  n: number;
  area: number;
  room: number;
  mapX: number;
  mapY: number;
  /** ROM offsets of the tank's clipdata and background tile (0: none, a hidden tank's). */
  clip: number;
  bg1: number;
  item: Item;
}

export const PLACES = (locationsData as unknown as { locations: Place[] }).locations;

/** The logic's name for each place. */
export const PLACE_NAMES: string[] = (() => {
  const names: string[] = [];
  for (const l of LOGIC.locations) if (l.id !== null && l.id < PLACES.length) names[l.id] = l.name;
  return names;
})();

export interface Settings {
  /** Abilities among abilities' places and tanks among tanks' (the only choice yet). */
  pools: "split";
}

export const DEFAULT_SETTINGS: Settings = { pools: "split" };

export interface Seed {
  seed: string;
  version: number;
  settings: Settings;
  /** What each place (by number) has now. */
  items: Item[];
  /** The order a player could find them in: for each sphere, the places first reachable. */
  spheres: number[][];
}

/** A seeded random number generator: sfc32, seeded from the text by cyrb128. */
export function rng(text: string): () => number {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  let a = (h1 ^ h2 ^ h3 ^ h4) >>> 0, b = (h2 ^ h1) >>> 0, c = (h3 ^ h1) >>> 0, d = (h4 ^ h1) >>> 0;
  return () => {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    const t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    const r = (t + d) | 0;
    c = (c + r) | 0;
    return (r >>> 0) / 4294967296;
  };
}

function shuffle<T>(a: T[], rand: () => number): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const add = (items: Items, item: Item, n = 1) => items.set(LOGIC_NAME[item], (items.get(LOGIC_NAME[item]) ?? 0) + n);

/** Whether a finished placement can be beaten, and in what spheres. */
export function playthrough(items: Item[], logic: Logic = LOGIC): { beatable: boolean; spheres: number[][] } {
  const held: Items = new Map();
  const found = new Set<number>();
  const spheres: number[][] = [];
  for (;;) {
    const reach = sweep(logic, held);
    if ((reach.items.get(logic.goal) ?? 0) > 0) return { beatable: true, spheres };
    const fresh = PLACES.filter((p) => !found.has(p.n) && reach.locations.has(PLACE_NAMES[p.n])).map((p) => p.n);
    if (!fresh.length) return { beatable: false, spheres };
    spheres.push(fresh);
    for (const n of fresh) {
      found.add(n);
      if (items[n] !== "None") add(held, items[n]);
    }
  }
}

/** A random seed's name: four words a player can read out to a partner. */
export function newSeedName(rand: () => number = Math.random): string {
  const words = ["Zebes", "Chozo", "Kraid", "Ridley", "Norfair", "Brinstar", "Tourian", "Crateria", "Metroid", "Pirate",
    "Morph", "Screw", "Plasma", "Varia", "Gravity", "Wave", "Ice", "Bomb", "Grip", "Speed", "Zoomer", "Ripper",
    "Skree", "Geemer", "Reo", "Zeela", "Sova", "Dessgeega", "Hornoad", "Kiru", "Imago", "Deorem", "Acid", "Lava"];
  return Array.from({ length: 4 }, () => words[Math.floor(rand() * words.length)]).join("-");
}

/** Places the items for `seed`. Throws if no beatable game came of it in 20 tries (it never has). */
export function generate(seed: string, settings: Settings = DEFAULT_SETTINGS, logic: Logic = LOGIC): Seed {
  const rand = rng(`mzm-coop rando ${RANDO_VERSION} ${settings.pools} ${seed}`);
  for (let attempt = 0; attempt < 20; attempt++) {
    const items = tryFill(rand, logic);
    if (!items) continue;
    const p = playthrough(items, logic);
    if (p.beatable) return { seed, version: RANDO_VERSION, settings, items, spheres: p.spheres };
  }
  throw new Error(`no beatable placement for seed ${seed}`);
}

function tryFill(rand: () => number, logic: Logic): Item[] | null {
  const items: (Item | null)[] = PLACES.map(() => null);
  // Every item there is, by pool: abilities first (fewest places for them), each pool shuffled.
  const abilities = shuffle(PLACES.filter((p) => !isTank(p.item)).map((p) => p.item), rand);
  const tanks = shuffle(PLACES.filter((p) => isTank(p.item)).map((p) => p.item), rand);
  const pool: Item[] = [...abilities, ...tanks];
  while (pool.length) {
    const item = pool.shift()!;
    // Assumed: everything not placed yet is held, and what's placed is found where reachable.
    const assumed: Items = new Map();
    for (const i of pool) add(assumed, i);
    let reach = sweep(logic, assumed);
    for (let grew = true; grew;) {
      grew = false;
      const held: Items = new Map(assumed);
      for (const p of PLACES) if (items[p.n] && reach.locations.has(PLACE_NAMES[p.n])) add(held, items[p.n]!);
      const next = sweep(logic, held);
      if (next.locations.size > reach.locations.size) {
        reach = next;
        grew = true;
      }
    }
    const open = PLACES.filter((p) => items[p.n] === null && isTank(p.item) === isTank(item) &&
      reach.locations.has(PLACE_NAMES[p.n]));
    if (!open.length) return null;
    items[open[Math.floor(rand() * open.length)].n] = item;
  }
  return items as Item[];
}

/** The spoiler log: where everything is, and an order to find it in. */
export function spoiler(s: Seed): string {
  const areas = ["Brinstar", "Kraid", "Norfair", "Ridley", "Tourian", "Crateria", "Chozodia"];
  const lines = [`Zero Mission Co-op randomizer ${s.version}, seed ${s.seed}`,
    `Abilities among the abilities' places, tanks among the tanks'. Logic: ${LOGIC.source}, Normal.`, ""];
  for (const p of PLACES) {
    lines.push(`${String(p.n).padStart(2)}  ${areas[p.area].padEnd(9)} ${PLACE_NAMES[p.n].padEnd(52)} ${ITEM_LABEL[s.items[p.n]]}`);
  }
  lines.push("", "A way through (each sphere: what the ones before it reach):");
  s.spheres.forEach((sp, i) => {
    const majors = sp.filter((n) => !isTank(s.items[n])).map((n) => ITEM_LABEL[s.items[n]]);
    lines.push(`${i + 1}. ${sp.length} places${majors.length ? `: ${majors.join(", ")}` : ""}`);
  });
  return lines.join("\n") + "\n";
}
