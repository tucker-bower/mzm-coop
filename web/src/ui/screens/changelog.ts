// Player-facing release highlights shown in Help -> What's new (#19).
// Keep entries concise and non-technical; technical details live in CHANGELOG.md.
export interface ReleaseNote {
  version: string;
  date: string;
  items: string[];
}

export const WHATS_NEW: ReleaseNote[] = [
  {
    version: "0.6.0",
    date: "2026-12-24",
    items: [
      "You can now back up every world to one file in Settings -> Saves, and restore it here or in another browser. It keeps your progress, World settings and Randomizer seed.",
      "Restoring always asks before replacing different progress.",
    ],
  },
  {
    version: "0.5.1",
    date: "2026-12-08",
    items: [
      "Simplified World settings by removing the unnecessary Presets tab and preset codes; World settings now open directly onto Co-op and Challenge.",
    ],
  },
  {
    version: "0.5.0",
    date: "2026-12-08",
    items: [
      "Redesigned saves and World settings: each world now keeps its own World settings and optional Randomizer seed (chosen once when creating a new world), and your existing saves carry over automatically.",
      "Hosting, solo, and couch co-op now skip Zero Mission's title screen, file select, and opening cutscene straight into gameplay.",
      "Joining a friend's randomizer room now matches their seed quietly in the background without extra prompts, and shows their World settings clearly.",
      "Added a Couch co-op controller join screen: press Confirm on a controller to join Player 1 or 2, and Cancel to un-join or switch controllers.",
      "Added live controller and keyboard button icons across every menu (supporting Xbox, PlayStation, Nintendo Switch layout, and keyboard), and moved Change ROM into Settings.",
    ],
  },
  {
    version: "0.4.0",
    date: "2026-12-07",
    items: [
      "You can now hear your partner's jumps, shots, bombs, and pickups when you share a room, fading out with distance (toggleable under Your settings -> Sound).",
      "Added Randomizer Settings: customize Logic difficulty (Simple, Normal, Advanced), Bomb Jumps (IBJ), Wall Jumps, Hazard Runs, and Starting Items (Morph Ball, Morph + Bombs, or Power Grip).",
      "Joining a partner's randomizer room now matches both their seed name and their randomizer settings automatically.",
      "Renamed the 'Partner ahead' setting to 'Rollback netcode' for clarity.",
    ],
  },
  {
    version: "0.3.0",
    date: "2026-12-07",
    items: [
      "Zero Suit and Chozodia together: tripping a laser or pirate alarm alerts both players, security gates lock and clear together, and Ruins Test cutscenes play for both.",
      "Abilities found while your partner is suitless now arrive automatically once the Fully Powered Suit returns.",
      "Every boss is now verified start-to-finish together, fixing two Mother Brain bugs (instant eye kill and a freeze before the escape).",
      "Fixed Kraid's body still appearing in his room after defeat, and guarded L-warp against elevators, morph tunnels, and suit mismatches.",
      "Enemies and flying bosses now move smoothly ahead on higher-latency online links, and Help now includes this What's new page.",
    ],
  },
  {
    version: "0.2.0",
    date: "2026-12-07",
    items: [
      "Smoother online play: your partner now runs MZM's real movement and animations locally with rollback, cutting lag drift 2-4x on slower connections.",
      "Added an adaptive jitter buffer for steadier movement on Wi-Fi, plus a Simulate lag option in settings for testing.",
    ],
  },
  {
    version: "0.1.2",
    date: "2026-12-06",
    items: [
      "Fixed randomizer ability-swap softlocks and infinite item respawns.",
      "Hardened online messages, joint saves across room transitions, and the F9 bug-report relay.",
      "Added third-party open-source license notices.",
    ],
  },
  {
    version: "0.1.1",
    date: "2026-12-06",
    items: [
      "Fixed online rooms dropping after 25 seconds, freezing Rippers and Metroids as a guest, and boss doors unlocking early.",
      "Enabled Saving refills partner by default and fixed several save, gamepad, and couch audio issues.",
    ],
  },
  {
    version: "0.1.0",
    date: "2026-12-06",
    items: [
      "First release: online and couch co-op in the browser, shared items, enemies, bosses, escapes, revives, joint saves, warp-to-partner, and built-in randomizer.",
    ],
  },
];

export function formatWhatsNew(): string {
  return WHATS_NEW.map((r) => `v${r.version} (${r.date})\n${r.items.map((it) => `- ${it}`).join("\n")}`).join("\n");
}
