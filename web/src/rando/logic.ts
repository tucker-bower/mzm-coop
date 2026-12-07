// What a set of items reaches (D66, #28). The rules are the Archipelago Metroid: Zero Mission
// world's (MIT, lilDavid and NoiseCrush, itself from Biospark's MZM Randomizer), exported
// with runtime option predicates by tools/rando/export_logic.py: regions joined by
// connections, and locations in regions, each with a rule over items held and active options.
import logicData from "./logic.json" with { type: "json" };

export type LogicDifficulty = "simple" | "normal" | "advanced";
export type IbjLogic = "off" | "vertical" | "full";
export type OptName = "logic" | "ibj" | "walljumps" | "hazards";

export interface LogicOptions {
  logic: LogicDifficulty;
  ibj: IbjLogic;
  walljumps: boolean;
  hazards: boolean;
}

export const DEFAULT_LOGIC_OPTIONS: LogicOptions = {
  logic: "normal",
  ibj: "vertical",
  walljumps: true,
  hazards: false,
};

const LOGIC_LEVEL: Record<LogicDifficulty, number> = { simple: 0, normal: 1, advanced: 2 };
const IBJ_LEVEL: Record<IbjLogic, number> = { off: 0, vertical: 1, full: 2 };

export type Rule =
  | { t: "true" } | { t: "false" }
  | { t: "item"; name: string; n: number }
  | { t: "loc"; name: string } | { t: "ent"; name: string }
  | { t: "and"; of: Rule[] } | { t: "or"; of: Rule[] }
  | { t: "sum"; terms: [string, number][]; n: number }
  | { t: "opt"; name: OptName; min: number };

export interface LogicLocation {
  name: string;
  region: string;
  /** MZMR's location number (0-99), or null for an event. */
  id: number | null;
  rule: Rule;
}

export interface Logic {
  source: string;
  regions: string[];
  connections: { name: string; from: string; to: string; rule: Rule }[];
  locations: LogicLocation[];
  /** Event locations, and the item reaching each gives. */
  events: Record<string, string>;
  goal: string;
}

export const LOGIC = logicData as unknown as Logic;

/** Items held: name -> count. */
export type Items = Map<string, number>;

export const START_REGION = "Brinstar Start";

function optLevel(opts: LogicOptions, name: OptName): number {
  switch (name) {
    case "logic": return LOGIC_LEVEL[opts.logic];
    case "ibj": return IBJ_LEVEL[opts.ibj];
    case "walljumps": return opts.walljumps ? 1 : 0;
    case "hazards": return opts.hazards ? 1 : 0;
  }
}

/** What `items` reaches under `opts`: regions, entrances and locations, with the events those give. */
export function sweep(logic: Logic, held: Items, opts: LogicOptions = DEFAULT_LOGIC_OPTIONS): { regions: Set<string>; locations: Set<string>; items: Items } {
  const items = new Map(held);
  const regions = new Set([START_REGION]);
  const entrances = new Set<string>();
  const locations = new Set<string>();
  const has = (name: string, n: number) => (items.get(name) ?? 0) >= n;
  const ok = (r: Rule): boolean => {
    switch (r.t) {
      case "true": return true;
      case "false": return false;
      case "item": return has(r.name, r.n);
      case "loc": return locations.has(r.name);
      case "ent": return entrances.has(r.name);
      case "and": return r.of.every(ok);
      case "or": return r.of.some(ok);
      case "sum": return r.terms.reduce((s, [name, w]) => s + w * (items.get(name) ?? 0), 0) >= r.n;
      case "opt": return optLevel(opts, r.name) >= r.min;
    }
  };
  for (let changed = true; changed;) {
    changed = false;
    for (const c of logic.connections) {
      if (entrances.has(c.name) || !regions.has(c.from) || !ok(c.rule)) continue;
      entrances.add(c.name);
      regions.add(c.to);
      changed = true;
    }
    for (const l of logic.locations) {
      if (locations.has(l.name) || !regions.has(l.region) || !ok(l.rule)) continue;
      locations.add(l.name);
      const ev = logic.events[l.name];
      if (ev) items.set(ev, (items.get(ev) ?? 0) + 1);
      changed = true;
    }
  }
  return { regions, locations, items };
}
