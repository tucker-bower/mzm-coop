// Settings, in two kinds (SOTN Co-op D162, D193):
// - Adventure settings belong to an adventure: the host's apply to everyone in it, and they
//   travel in HELO. Every co-op change to the game is one, defaulting to how it plays now.
// - Your settings are each player's own: name, suit colour, controls, picture and sound.
// Presets are named sets of adventure settings. Players make their own, and share them as
// a short code.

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
}

const toggle = { type: "toggle" } as const;
const pct = (min: number, max: number, step = 25) => ({ type: "range", min, max, step, unit: "%" }) as const;

/** Adventure settings: the host's apply to the whole adventure. */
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
  { id: "shareEnemies", page: "Co-op", label: "Share enemies", kind: toggle, default: 1, live: true,
    help: "In the same room you fight the same enemies, and both of you can hit them. Off: you each fight your own." },
  { id: "shareMap", page: "Co-op", label: "Share the map", kind: toggle, default: 1, live: false,
    help: "Rooms either of you explores show on both maps." },
  { id: "shareWorld", page: "Co-op", label: "Share the world", kind: toggle, default: 1, live: false,
    help: "Bosses beaten, hatches opened and events are the same in both games." },
  { id: "refillBoth", page: "Co-op", label: "Tanks refill", kind: { type: "choice", options: [
    { value: 0, label: "Finder" }, { value: 1, label: "Both" }] }, default: 0, live: true,
    help: "Who a tank refills: the one who found it, or both of you." },
  { id: "warp", page: "Co-op", label: "Warp to partner", kind: toggle, default: 1, live: false,
    help: "On the map, press R to warp to your partner's side." },
  // Challenge
  { id: "enemyHealth", page: "Challenge", label: "Enemy health", kind: pct(50, 400), default: 200, live: true,
    help: "Enemies' health while you have a partner. 100% is the game's own. Bosses keep theirs for now." },
  { id: "damageTaken", page: "Challenge", label: "Damage taken", kind: pct(25, 300), default: 100, live: false,
    help: "How hard enemies hit. 100% is the game's own." },
  { id: "revive", page: "Challenge", label: "Revive at partner", kind: toggle, default: 1, live: false,
    help: "If you fall while your partner stands, you're back at their side once any boss fight is over." },
  { id: "saveRefill", page: "Challenge", label: "Saving refills partner", kind: toggle, default: 1, live: false,
    help: "A save station refills both of you." },
  { id: "pvp", page: "Challenge", label: "Friendly fire", kind: toggle, default: 0, live: false,
    help: "Your shots can hurt your partner. Off by default." },
  // Game
  { id: "difficulty", page: "Game", label: "Difficulty", kind: { type: "choice", options: [
    { value: 0, label: "Normal" }, { value: 1, label: "Hard" }, { value: 2, label: "Easy" }] }, default: 0, live: false,
    help: "The game's own difficulty, chosen for both of you." },
  { id: "skipIntro", page: "Game", label: "Skip the intro", kind: toggle, default: 1, live: true,
    help: "Go straight from the menus to the file select." },
];

export type Values = Record<string, number>;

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
  { name: "Casual", builtIn: true, values: { ...defaults(), enemyHealth: 100, damageTaken: 50, refillBoth: 1 } },
  { name: "Hunter", builtIn: true, values: { ...defaults(), enemyHealth: 300, damageTaken: 150, revive: 0, difficulty: 1 } },
  { name: "Just visiting", builtIn: true, values: { ...defaults(), shareAbilities: 0, shareTanks: 0, shareMap: 0, shareWorld: 0, enemyHealth: 100 } },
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
    return { name: String(o.n).slice(0, 20) || "Shared", values };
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
  { id: "volume", page: "Sound", label: "Volume", kind: pct(0, 100, 10), default: 80, live: true,
    help: "The game's sound." },
  { id: "menuMusic", page: "Sound", label: "Menu music", kind: toggle, default: 1, live: true,
    help: "The title theme behind the menus." },
  { id: "couchAudio", page: "Sound", label: "Couch sound", kind: { type: "choice", options: [
    { value: 0, label: "Player 1" }, { value: 1, label: "Player 2" }, { value: 2, label: "Both" }] }, default: 0, live: true,
    help: "Whose game you hear on the couch. F1 swaps while playing." },
  { id: "streamer", page: "You", label: "Streamer mode", kind: toggle, default: 0, live: true,
    help: "Room codes never show on screen; they're still copied for you to send." },
];

const STORE = "mzmcoop.settings.v1";

export interface Stored {
  name: string;
  player: Values;
  adventure: Values;
  presetName: string;
  presets: Preset[];
}

export function load(): Stored {
  const base: Stored = { name: "Samus", player: defaults(PLAYER), adventure: defaults(), presetName: "Co-op", presets: [] };
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORE) : null;
    if (!raw) return base;
    const s = JSON.parse(raw) as Partial<Stored>;
    return {
      name: typeof s.name === "string" ? s.name.slice(0, 12) : base.name,
      player: { ...base.player, ...s.player },
      adventure: { ...base.adventure, ...s.adventure },
      presetName: s.presetName ?? base.presetName,
      presets: Array.isArray(s.presets) ? s.presets : [],
    };
  } catch {
    return base;
  }
}

export function save(s: Stored): void {
  try {
    localStorage.setItem(STORE, JSON.stringify(s));
  } catch {
    /* private mode: settings last the session */
  }
}
