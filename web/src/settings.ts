// Settings, in two kinds (SOTN Co-op D162, D193, #42 D73):
// - World settings belong to a World Save: the host's apply to everyone in it, and they
//   travel in HELO. Every co-op change to the game is one, defaulting to how it plays now.
// - Settings ("Your settings") are each player's own: name, suit colour, controls, picture and sound.
// Presets are named sets of World settings. Players make their own, and share them as
// a short code.

import { defaultControls, loadControls, type Controls } from "./controls.ts";

export type SettingKind =
  | { type: "toggle" }
  | { type: "choice"; options: { value: number; label: string }[] }
  | { type: "range"; min: number; max: number; step: number; unit?: string };

export interface SettingDef {
  id: string;
  label: string;
  help: string;
  page: string;
  kind: SettingKind;
  default: number;
  /** False until the milestone that builds it: shown, marked SOON, not editable. */
  live: boolean;
  /** Set by the Difficulty: shown only when it's Custom. */
  custom?: boolean;
}

const toggle = { type: "toggle" } as const;
const pct = (min: number, max: number, step = 25) => ({ type: "range", min, max, step, unit: "%" }) as const;

/** World settings: stored per World Save; the host's apply to everyone in the session. */
export const ADVENTURE: SettingDef[] = [
  // Co-op
  { id: "showPartner", page: "Co-op", label: "See your partner", kind: toggle, default: 1, live: true,
    help: "Your partner's Samus appears in your game when you're in the same room." },
  { id: "partnerHud", page: "Co-op", label: "Partner finder", kind: toggle, default: 1, live: true,
    help: "Shows where your partner is, and how far, when they're in another room." },
  { id: "shareAbilities", page: "Co-op", label: "Share upgrades", kind: toggle, default: 1, live: true,
    help: "Suits, beams, bombs and boots one of you finds are both of yours." },
  { id: "shareTanks", page: "Co-op", label: "Share tanks", kind: toggle, default: 1, live: true,
    help: "A tank either of you takes raises both your maximums, and is gone from both worlds. Off: you each find your own." },
  { id: "shareMap", page: "Co-op", label: "Share the map", kind: toggle, default: 1, live: false,
    help: "Rooms either of you explores show on both maps." },
  { id: "shareWorld", page: "Co-op", label: "Share the world", kind: toggle, default: 1, live: false,
    help: "Bosses beaten, hatches opened and events are the same in both games." },
  { id: "refillBoth", page: "Co-op", label: "Tanks refill", kind: { type: "choice", options: [
    { value: 0, label: "Finder" }, { value: 1, label: "Both" }] }, default: 0, live: true,
    help: "Who a tank refills: the one who found it, or both of you." },
  { id: "warp", page: "Co-op", label: "Warp to partner", kind: toggle, default: 1, live: false,
    help: "On the map, press L to warp to your partner's side." },
  // Challenge (SOTN Co-op D193, D213)
  { id: "level", page: "Challenge", label: "Difficulty", kind: { type: "choice", options: [
    { value: 0, label: "Easy" }, { value: 1, label: "Medium" }, { value: 2, label: "Hard" }, { value: 3, label: "Nightmare" },
    { value: 4, label: "Custom" }] }, default: 1, live: true,
    help: "Sets enemy health, damage taken and boss aggro together. Medium: the game's own fights, made for two. Custom shows the three." },
  { id: "enemyHp", page: "Challenge", label: "Enemy health", kind: pct(25, 400), default: 100, live: true, custom: true,
    help: "Enemies' and bosses' health for one player. With two of you, it's doubled." },
  { id: "damageTaken", page: "Challenge", label: "Damage taken", kind: pct(25, 400), default: 100, live: true, custom: true,
    help: "How hard enemies and hazards hit. 100% is the game's own." },
  { id: "aggro", page: "Challenge", label: "Boss aggro", kind: pct(0, 100, 10), default: 50, live: true, custom: true,
    help: "Every 3 seconds, the chance that a boss turns on the other one of you." },
  { id: "revive", page: "Challenge", label: "Revive at partner", kind: toggle, default: 1, live: true,
    help: "If you fall while your partner stands, you get up at their side. In a boss fight you stay down until they win it. Off: you stay down until they fall too." },
  { id: "saveRefill", page: "Challenge", label: "Saving refills partner", kind: toggle, default: 1, live: true,
    help: "Saving at a station fills both of you up: energy and all your ammo. Off: the game's own stations, which fill nobody." },
  { id: "pvp", page: "Challenge", label: "Friendly fire", kind: toggle, default: 0, live: false,
    help: "Your shots can hurt your partner. Off by default." },
];

/** Short player-readable summary of a World's rules (for Host Lobby & Join confirmation). */
export function worldRulesSummary(rules: Values): string {
  const preset = BUILT_IN_PRESETS.find((p) => ADVENTURE.every((d) => (p.values[d.id] ?? d.default) === (rules[d.id] ?? d.default)));
  const diffDef = ADVENTURE.find((d) => d.id === "level")!;
  const diff = describe(diffDef, rules.level ?? diffDef.default);
  const share = (rules.shareAbilities ?? 1) && (rules.shareTanks ?? 1)
    ? "Shared items"
    : (rules.shareAbilities ?? 1) ? "Shared upgrades" : (rules.shareTanks ?? 1) ? "Shared tanks" : "Separate items";
  const rev = (rules.revive ?? 1) ? "Revive on" : "No revive";
  return preset ? `${preset.name} (${diff}, ${share}, ${rev})` : `Custom (${diff}, ${share}, ${rev})`;
}

export type Values = Record<string, number>;

/** The Difficulty's levels (SOTN Co-op D213): what each sets. Custom (4) sets nothing. */
export const LEVELS: Values[] = [
  { enemyHp: 50, damageTaken: 50, aggro: 50 },
  { enemyHp: 100, damageTaken: 100, aggro: 50 },
  { enemyHp: 150, damageTaken: 150, aggro: 50 },
  { enemyHp: 200, damageTaken: 200, aggro: 50 },
];
export const CUSTOM = 4;

/** A level's values are the level's: sets them, unless it's Custom. */
export function applyLevel(values: Values): Values {
  const set = LEVELS[values.level];
  if (set) Object.assign(values, set);
  return values;
}

/** Enemy health per player, by how many play (SOTN Co-op D213: each one more adds less). */
export const PLAYERS_HP = [100, 200, 275, 350];

/** Enemies' and bosses' health in percent, for these rules and this many players. */
export function enemyHealth(rules: Values, players: number): number {
  const per = rules.enemyHp ?? 100;
  return Math.round((per * PLAYERS_HP[Math.min(Math.max(players, 1), PLAYERS_HP.length) - 1]) / 100);
}

export function defaults(defs: SettingDef[] = ADVENTURE): Values {
  return Object.fromEntries(defs.map((d) => [d.id, d.default]));
}

export interface Preset {
  name: string;
  values: Values;
  builtIn?: boolean;
}

export const BUILT_IN_PRESETS: Preset[] = [
  { name: "Co-op", builtIn: true, values: defaults() },
  { name: "Casual", builtIn: true, values: applyLevel({ ...defaults(), level: 0, refillBoth: 1 }) },
  { name: "Hunter", builtIn: true, values: applyLevel({ ...defaults(), level: 2, revive: 0 }) },
  { name: "Just visiting", builtIn: true, values: applyLevel({ ...defaults(), shareAbilities: 0, shareTanks: 0, shareMap: 0, shareWorld: 0, level: 0 }) },
];

/** A preset as a short code to paste to a friend: base64 of only the values that differ from the defaults. */
export function presetCode(p: Preset): string {
  const d = defaults();
  const diff: Values = {};
  for (const k of Object.keys(p.values)) if (p.values[k] !== d[k]) diff[k] = p.values[k];
  return "MZC1-" + btoa(JSON.stringify({ n: p.name, v: diff })).replace(/=+$/, "");
}

export function presetFromCode(code: string): Preset | null {
  const m = /^MZC1-([A-Za-z0-9+/]+)$/.exec(code.trim());
  if (!m) return null;
  try {
    const o = JSON.parse(atob(m[1])) as { n: string; v: Values };
    const values = defaults();
    for (const def of ADVENTURE) if (typeof o.v[def.id] === "number") values[def.id] = clamp(def, o.v[def.id]);
    return { name: String(o.n).slice(0, 20) || "Shared", values: applyLevel(values) };
  } catch {
    return null;
  }
}

export function clamp(def: SettingDef, v: number): number {
  const k = def.kind;
  if (k.type === "toggle") return v ? 1 : 0;
  if (k.type === "choice") return k.options.some((o) => o.value === v) ? v : def.default;
  return Math.min(k.max, Math.max(k.min, Math.round(v / k.step) * k.step));
}

/** Validates and clamps an untrusted rules object from the wire (#23). Null if not an object. */
export function sanitizeRules(raw: unknown): Values | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const out: Values = {};
  for (const d of ADVENTURE) {
    const v = r[d.id];
    if (typeof v === "number" && Number.isFinite(v)) out[d.id] = clamp(d, v);
  }
  return out;
}

export function describe(def: SettingDef, v: number): string {
  const k = def.kind;
  if (k.type === "toggle") return v ? "On" : "Off";
  if (k.type === "choice") return k.options.find((o) => o.value === v)?.label ?? "?";
  return `${v}${k.unit ?? ""}`;
}

/** Steps a value left (-1) or right (+1), wrapping toggles and choices. */
export function step(def: SettingDef, v: number, dir: number): number {
  const k = def.kind;
  if (k.type === "toggle") return v ? 0 : 1;
  if (k.type === "choice") {
    const i = k.options.findIndex((o) => o.value === v);
    return k.options[(i + dir + k.options.length) % k.options.length].value;
  }
  return clamp(def, v + dir * k.step);
}

/**
 * Suit colours: each player's own, shown the same on both screens. Only Samus's warm armour
 * colours change (the visor, greys and outlines stay), so Varia's shape and the beam glow
 * still read. `code` is the module's: the gold ramp's recolour in the low nibble, the red
 * ramp's in the high (module/coop.c Recolor: 1-5 swap colour channels, 6 is silver).
 */
export const SUIT_COLOURS = [
  { label: "Classic", code: 0x00 },
  { label: "Fusion", code: 0x12 },
  { label: "Gravity", code: 0x40 },
  { label: "Dread", code: 0x61 },
  { label: "Emerald", code: 0x52 },
  { label: "Violet", code: 0x34 },
  { label: "Silver", code: 0x16 },
];

/** Partners who chose the same colour: the junior (joiner, player 2) shows the next one. */
export function suitsFor(mine: number, theirs: number, senior: boolean): [number, number] {
  const n = SUIT_COLOURS.length;
  mine = ((mine % n) + n) % n;
  theirs = ((theirs % n) + n) % n;
  if (mine !== theirs) return [mine, theirs];
  return senior ? [mine, (theirs + 1) % n] : [(mine + 1) % n, theirs];
}

/** Your settings: each player's own. */
export const PLAYER: SettingDef[] = [
  { id: "suit", page: "You", label: "Suit colour", kind: { type: "choice", options: SUIT_COLOURS.map((s, i) => ({ value: i, label: s.label })) },
    default: 0, live: true, help: "Your armour's colour, on your screen and your partner's. If you both choose the same, whoever joined shows the next one." },
  { id: "suit2", page: "You", label: "Player 2 colour", kind: { type: "choice", options: SUIT_COLOURS.map((s, i) => ({ value: i, label: s.label })) },
    default: 1, live: true, help: "Couch co-op: player 2's armour colour." },
  { id: "scale", page: "Picture", label: "Picture", kind: { type: "choice", options: [
    { value: 0, label: "Pixel perfect" }, { value: 1, label: "Fill" }] }, default: 0, live: true,
    help: "Pixel perfect keeps every pixel square, at a whole multiple." },
  { id: "couchLayout", page: "Picture", label: "Couch layout", kind: { type: "choice", options: [
    { value: 0, label: "Side by side" }, { value: 1, label: "Stacked" }] }, default: 0, live: true,
    help: "How two games share the screen on the couch." },
  { id: "showFps", page: "Picture", label: "Show speed", kind: toggle, default: 0, live: true,
    help: "Frames per second and the link's delay, top right." },
  { id: "predict", page: "Picture", label: "Rollback netcode", kind: toggle, default: 1, live: true,
    help: "Online: simulates your partner ahead to where they are now and rolls back smoothly when they turn or jump, instead of waiting for the network." },
  { id: "netsim", page: "Picture", label: "Simulate lag", kind: { type: "choice", options: [
    { value: 0, label: "Off" }, { value: 1, label: "City" }, { value: 2, label: "Country" },
    { value: 3, label: "Playtest" }, { value: 4, label: "Bad Wi-Fi" }] }, default: 0, live: true,
    help: "Debug: adds simulated delay, jitter and packet loss to the link so you can test bad connections at home." },
  { id: "volume", page: "Sound", label: "Volume", kind: pct(0, 100, 10), default: 80, live: true,
    help: "The game's sound." },
  { id: "menuMusic", page: "Sound", label: "Menu music", kind: toggle, default: 1, live: true,
    help: "The title theme behind the menus." },
  { id: "partnerSounds", page: "Sound", label: "Partner's sounds", kind: toggle, default: 1, live: true,
    help: "Hear your partner's shots, jumps, morphs, bombs and pickups when you share a room, quieter by distance." },
  { id: "couchAudio", page: "Sound", label: "Couch sound", kind: { type: "choice", options: [
    { value: 0, label: "Player 1" }, { value: 1, label: "Player 2" }, { value: 2, label: "Both" }] }, default: 0, live: true,
    help: "Whose game you hear on the couch. F1 swaps while playing." },
  { id: "streamer", page: "You", label: "Streamer mode", kind: toggle, default: 0, live: true,
    help: "Room codes never show on screen; they're still copied for you to send." },
];

const STORE = "mzmcoop.settings.v1";

export interface Stored {
  name: string;
  controls: Controls;
  player: Values;
  adventure: Values;
  presetName: string;
  presets: Preset[];
}

export function load(): Stored {
  const base: Stored = { name: "Samus", controls: defaultControls(), player: defaults(PLAYER), adventure: defaults(), presetName: "Co-op", presets: [] };
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORE) : null;
    if (!raw) return base;
    const s = JSON.parse(raw) as Partial<Stored>;
    return {
      name: typeof s.name === "string" ? s.name.slice(0, 12) : base.name,
      controls: loadControls(s.controls),
      player: { ...base.player, ...s.player },
      adventure: applyLevel({ ...base.adventure, ...known(s.adventure) }),
      presetName: s.presetName ?? base.presetName,
      presets: Array.isArray(s.presets) ? s.presets : [],
    };
  } catch {
    return base;
  }
}

/** Only today's adventure settings (old ones, such as "enemyHealth" before D36, drop out). */
function known(v: Values | undefined): Values {
  const out: Values = {};
  for (const d of ADVENTURE) if (typeof v?.[d.id] === "number") out[d.id] = clamp(d, v[d.id]);
  return out;
}

export function save(s: Stored): void {
  try {
    localStorage.setItem(STORE, JSON.stringify(s));
  } catch {
    /* private mode: settings last the session */
  }
}
