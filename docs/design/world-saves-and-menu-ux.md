# World Saves, Menu Flow, Couch Join, and Dynamic Button Prompts (#42)

**Status:** Approved by Tucker (2026-12-07); ready for implementation.

## 1. Goals & Mental Model

Make Zero Mission Co-op self-explanatory for first-time players by aligning the UI with how the game actually works:

1. **World settings belong to a save, not globally to the app.** Rename *"Adventure settings"* to **World settings**, and rename *"Your settings"* on the main menu to **Settings**.
2. **Host sets the rules; both players see them clearly.** When hosting, you pick (or create) a save, review/configure its **World settings**, and then open the lobby. When joining, you see the host's World settings clearly (read-only) before entering.
3. **Skip straight into gameplay.** Once ready (Host, Join, Couch, or Solo), skip MZM's own title screen, file select, and opening cutscene automatically and drop straight into gameplay.
4. **Clear, live button prompts everywhere.** Every screen shows the exact buttons to press (confirm, cancel, switch tabs, adjust values) using crisp pixel button icons that detect the active controller type (PlayStation / Nintendo / Xbox fallback) or switch to keyboard keycaps automatically.
5. **Intuitive Couch Co-op controller join.** Players press Confirm on their controller to claim Player 1 / Player 2, see a clear "Joined" state, and can press Cancel to un-join and switch controllers.

---

## 2. Main Menu Restructure

Removing disconnected top-level items (*Your saves*, *Randomizer*, *Adventure settings*, and burying *Change ROM* inside *Settings*) trims the main menu from 10 items to **6 clear actions**:

| Main Menu Item | What It Does |
|---|---|
| **Host online** | Pick/create a World Save → World settings → Lobby (code/link) → Gameplay |
| **Join online** | Enter room code (or jump straight in from `#CODE` link) → Quietly builds matching world ROM if randomized → Ready → Gameplay |
| **Couch co-op** | Controller Join screen (P1 & P2) → Pick/create a World Save → World settings → Gameplay |
| **Play solo** | Pick/create a World Save → World settings → Gameplay |
| **Settings** | *(Renamed from "Your settings")* Name, suit colour, display, sound, controls, rollback netcode, and Change ROM |
| **Help** | How to play, controls, What's new, About |

**Where Randomizer, ROMs, and `.sav` management live:**
- **Randomizer** is chosen once when creating a **New World** (*Standard* vs *Randomizer*, with seed name & Randomizer settings right there). Each randomized world quietly derives and caches its own world-specific ROM (`world:<id>:rom`) from the player's untouched original ROM, automatically generates a matching ROM for joiners from the host's seed, and deletes `world:<id>:rom` when that world is deleted—players never have to think about ROMs.
- **Change ROM** sits quietly inside **Settings → You** for the small minority of users who want to replace their base ROM.
- **Import `.sav`, Export `.sav`, Rename, Spoiler log, and Delete** live directly on the **Select World** screen (`Import .sav` as a list action; pressing `[X]` / `Manage` on any existing save opens its actions).

---

## 3. Data Model & Zero-Loss Migration

### World Save Record (IndexedDB)
Store a lightweight index (`worlds:index`) plus per-world 32 KB GBA SRAM blobs (`world:<id>:sram`, and `world:<id>:sram2` for Couch player 2):

```ts
export interface WorldSave {
  id: string;                   // Unique local ID (e.g. "w_<base36>")
  name: string;                 // Default: "World 1" or randomizer seed name; editable
  worldSettings: Values;        // World settings (host's rules; applied on load)
  rando: { seed: string; settings: RandoSettings } | null;
  fileSlot: 0 | 1 | 2;          // Which GBA File A/B/C inside the .sav (default 0 = File A)
  createdAt: number;
  updatedAt: number;
  /** Shared world identifier exchanged in HELO so returning joiners auto-match their save. */
  worldId: string;
}
```

- **Mode-agnostic saves:** Any World Save can be loaded in Host Online, Solo, or Couch (Couch pairs `world:<id>:sram` for P1 with `world:<id>:sram2` for P2). A player can start a run Solo and invite a friend later, or practice a co-op save solo.
- **Rich save cards (no emulator needed):** Export `struct Sram` / `struct SaveFile` field offsets in `module/exports.c` → `web/src/generated/game.ts` (D24) so TypeScript reads `exists`, `currentArea`, `maxEnergy`, `maxMissiles`, `inGameTimer` (H:MM), and `difficulty` directly from the 32 KB `.sav`. Each row shows e.g.:
  - `Brinstar · 299 Energy · 0:42 · Co-op`
  - `Zebes-Chozo-Kraid-Ridley · Norfair · 499 Energy · 1:18 · Rando`
- **Seamless migration:** On first boot after upgrading, scan legacy keys (`sram:online`, `sram:host`, `sram:guest`, `sram:solo`, `sram:couch1`/`sram:couch2`, and `*:rando:*`), create a `WorldSave` for each non-empty `.sav` carrying the user's prior `adventure` settings (and seed if from `:rando:`), and leave legacy keys intact as non-destructive fallback.

---

## 4. Screen-by-Screen User Flows

### Flow A: Host Online
```mermaid
flowchart LR
    M["Main Menu: Host online"] --> S["Select World\n(New World / Existing / Import .sav)"]
    S -->|New World| N["New World Setup\n(Name, Standard vs Randomizer)"]
    S -->|Existing Save| W["World Settings\n(Pre-filled from save)"]
    N --> W
    W -->|Confirm| L["Host Lobby\n(Code, Link, World summary)"]
    L -->|Partner joins + Start| B["Auto-skip Title & File Select\n(~150 ms)"]
    B --> G["Gameplay"]
```

1. **Select World:** Lists **+ New world**, all existing World Saves (newest first, with area / energy / time / rando badge), and **Import .sav**. Pressing `[X]` (or `Manage`) on a save lets you Export `.sav`, Download Spoiler Log (if rando), Rename, or Delete.
2. **New World Setup** *(only for + New world)*:
   - World name (optional, defaults to e.g. `"Co-op World"` or the generated seed name).
   - Game mode: **Standard** or **Randomizer** (when Randomizer is chosen, shows Seed + Randomizer settings inline/submenu).
3. **World Settings** *(shown for BOTH new and existing saves)*:
   - Pre-populated with that save's stored World settings (or `"Co-op"` defaults for a new world).
   - Tabbed (`Co-op` | `Challenge`) with live dynamic tab buttons (`[LB]`/`[RB]`, `[L1]`/`[R1]`, or `[Q]`/`[E]`). No presets framework (D74).
   - Clear primary action: **Continue to Lobby** (saves any World settings changes onto the World Save immediately).
4. **Host Lobby:**
   - Copies join link automatically; displays room code (masked if streamer mode), **Copy link**, **Copy code**, and a concise **World summary banner** (e.g., *Co-op · Medium · Share all* + seed if randomized).
   - Once partner connects & readies up, Host presses **Start** → both games auto-skip Title + File Select → straight into gameplay!

### Flow B: Join Online (Room Code or `#CODE` Invite Link)
```mermaid
flowchart LR
    J["Join online / #CODE link"] --> C["Connecting & HELO"]
    C --> V["Host's World Summary\n(Read-only rules + seed)"]
    V --> P["Pick Your Save\n(Auto-matched / New / Existing)"]
    P -->|Ready| W["Waiting for Host to start"]
    W -->|Host starts| B["Auto-skip Title & File Select"]
    B --> G["Gameplay"]
```

1. **HELO extension:** Host sends `worldId`, `worldName`, `rules` (World settings), and `rando`/`randoSettings` (optional backward-compatible fields, strictly validated by `parseReliable()`).
2. **Join World Confirmation:**
   - Displays **Host's World** clearly: e.g., *"Joining Alice's World — Hunter · Share upgrades & tanks · Seed: Zebes-Chozo-Kraid-Ridley"* with a note: *"World settings are set by Alice."*
   - **Save pairing:**
     - **Returning duo:** If Bob already has a local save with matching `worldId`, pre-selects *"Resume your save (Norfair · 399 Energy · 1:12)"* as the top default option.
     - **First-time joiner:** Top default option is **"Start new save"** (one button press!). Also offers **"Use an existing save"** if they want to bring in another save.
   - If the host is on a Randomizer seed, Bob's browser automatically builds the matching randomized ROM from his retail ROM when he clicks Ready (no separate extra prompt unless his ROM isn't retail!).
3. **Wait for Host → Auto-skip → Gameplay.**
   - **Mid-game Co-op menu (`Esc` / `F2` / Home):** Host can tweak live-safe World settings (broadcast live & saved to the World Save); joiner sees **World settings (Read-only — set by [Host])**.

### Flow C: Couch Co-op (Controller Join & Un-Join)
```mermaid
flowchart LR
    M["Main Menu: Couch co-op"] --> CJ["Couch Join Screen\n(P1 & P2 slots)"]
    CJ -->|Both joined + Continue| S["Select World"]
    S -->|New| N["New World Setup"]
    S -->|Existing| W["World Settings"]
    N --> W
    W -->|Confirm| B["Auto-skip both games"]
    B --> G["Split-screen Gameplay"]
```

**Couch Join Screen Layout (480×270):**
```
                  COUCH CO-OP — JOIN PLAYERS
  ┌─────────────────────────┐   ┌─────────────────────────┐
  │        PLAYER 1         │   │        PLAYER 2         │
  │                         │   │                         │
  │     [✓] JOINED          │   │   Press (A) on a        │
  │   Xbox Controller #1    │   │   controller to join    │
  │   Suit: Power (Gold)    │   │                         │
  │                         │   │   or [Enter] for        │
  │   Press (B) to leave    │   │   Keyboard              │
  └─────────────────────────┘   └─────────────────────────┘
   [←/→] Change suit   [A] Join / Continue   [B] Un-join / Back
```

- **Joining:** Any unclaimed gamepad pressing its Confirm button (`button 0`) immediately claims the first open slot (P1, then P2), lighting up the panel in gold/green (`JOINED`) with its detected controller label (*Xbox Controller*, *PlayStation Controller*, *Switch Controller*) and suit colour.
- **Keyboard fallback:** Pressing `Enter` / `Space` on the keyboard joins the first open slot as **Keyboard** (if no controllers are plugged in and P1 is already on Keyboard, pressing `Enter` again switches P1 & P2 to **Shared Keyboard** with a clear key layout preview!).
- **Un-joining:** Pressing Cancel (`button 1`) on a joined controller **un-joins only that player's slot**, releasing that controller so the player can pick up a different controller or swap seats! Pressing Cancel on keyboard un-joins a keyboard player; pressing Cancel when no slots are claimed (or clicking **Back**) returns to the Main Menu.
- **Suit preview right in the slot:** Joined players can tap Left/Right on their own controller to pick their suit colour right on the join screen (persisted to `Settings`).
- **Advancing:** Once both P1 and P2 are joined, a pulsing **Continue** banner activates — either joined player presses Confirm (`A` / `Start` / `Enter`) to proceed to **Select World → World Settings → Gameplay**.

### Flow D: Play Solo
`Main Menu (Play solo)` → `Select World` → `World Settings` → `Auto-skip Title & File Select` → **Gameplay**.

---

## 5. Skipping Title Screen & File Select Straight Into Gameplay

Replace `skipToFileSelect()` in `web/src/play/lobby.ts` with `bootToGameplay(host, opts)` in a new `web/src/play/boot.ts`:

1. Load the save's 32 KB `.sav` into the emulator (`restoreSaveData`) before booting.
2. Run frames headless (no audio pushed to WebAudio, drawing a clean `"Loading..."` status on the canvas so the tab never looks frozen):
   - **Title/Intro (`GM_INTRO`, `GM_TITLE`):** pulse `Key.Start` until `gMainGameMode === GM_FILE_SELECT`.
   - **File Select (`GM_FILE_SELECT`):**
     - Navigate down `fileSlot` times (`0` = File A, already highlighted by default) and pulse `Key.A`.
     - If the slot is **empty (new game)**: MZM opens the Easy/Normal/Hard picker (defaults to Normal; cursor down/up if `mzmDifficulty` differs) and then plays the brief intro cutscene — continue pulsing `Key.A` / `Key.Start` until `gMainGameMode === GM_INGAME && gSubGameMode1 === SUB_GAME_MODE_PLAYING`.
     - If the slot **exists (existing save)**: MZM immediately loads the save room — stop the exact frame `gMainGameMode === GM_INGAME && gSubGameMode1 === SUB_GAME_MODE_PLAYING`.
3. **Why headless stepping instead of a ROM patch?**
   - Takes ~100–250 ms total in WASM (300–700 frames at max speed).
   - 100% authentic MZM boot: `SramLoadFile()`, `InitAndLoadGenerics()`, and `CoopRandoFrame()` (starting items) execute normally with zero fragile retail hooks.
   - Works identically on vanilla ROMs, built-in randomizer seeds, and externally modified/randomized ROMs.
4. **Safety cap:** If a heavily hacked third-party ROM doesn't reach `GM_INGAME` within 4,000 frames, stop cleanly and hand control to the player at whatever screen MZM is on (never hangs).
5. **What happens to `"Skip the intro"` in World Settings?** Since skipping title + file select + intro is now standard, remove `"Skip the intro"` from World Settings (reduces clutter). *(If you'd still like an option to watch the opening cutscene on a new file, we can keep a `"Watch opening cutscene"` toggle off by default.)*

---

## 6. Dynamic Controller Detection & Pixel Button Prompts

### Active Input & Controller Brand Detection (`web/src/ui/input.ts`)
- Track two reactive fields on `Input`:
  - `activeKind: "keyboard" | "pad"` — switches immediately on any `keydown` (to `"keyboard"`) or any gamepad button/stick press (to `"pad"`). Defaults to `"pad"` if a gamepad is already connected at startup, else `"keyboard"`.
  - `padBrand: "xbox" | "playstation" | "nintendo"` — derived from the active `Gamepad.id`:
    - **PlayStation:** `/dualsense|dualshock|playstation|054c|ps[345]/i` → Cross, Circle, Square, Triangle, L1, R1.
    - **Nintendo:** `/nintendo|switch|joy-con|pro controller|057e/i` → B (bottom), A (right), Y (left), X (top), L, R.
    - **Xbox (default fallback):** everything else (`xbox`, `xinput`, `045e`, `steam`, generic USB/Bluetooth) → A, B, X, Y, LB, RB.

### Extremely Simple Pixel Button Glyphs (`web/src/ui/glyphs.ts`)
Zero external images, zero ROM graphics — compact bitmap sprites drawn directly onto `Surface` matching MZM's 480×270 pixel art style:

| Action | Xbox (Default) | PlayStation | Nintendo | Keyboard |
|---|---|---|---|---|
| **Confirm** | 11×11 green circle `A` | 11×11 blue circle `✕` | 11×11 dark circle `B` *(or `A`, see Q2)* | Beveled keycap `Enter` |
| **Cancel** | 11×11 red circle `B` | 11×11 red circle `○` | 11×11 dark circle `A` *(or `B`, see Q2)* | Beveled keycap `Esc` |
| **Secondary / Manage** | 11×11 blue circle `X` | 11×11 pink circle `□` | 11×11 dark circle `Y` | Beveled keycap `M` / `Tab` |
| **Prev / Next Tab** | 18×11 pill `LB` / `RB` | 18×11 pill `L1` / `R1` | 16×11 pill `L` / `R` | Keycaps `Q` / `E` |
| **Navigate / Adjust** | 11×11 pixel D-pad `↕` / `↔` | 11×11 pixel D-pad `↕` / `↔` | 11×11 pixel D-pad `↕` / `↔` | Keycaps `↑↓` / `◀▶` |

### Where Prompts Appear
1. **Bottom prompt bar on EVERY screen:** Upgrade `hints(s, app.input, ...)` in `web/src/ui/widgets.ts` to take semantic actions (`"ok"`, `"back"`, `"page"`, `"step"`, `"manage"`) rather than hardcoded strings like `"Z"` or `"L R"`. Every screen (`MainMenu`, `SelectWorld`, `WorldSettings`, `Settings`, `RandoSettings`, `CouchJoin`, `Wait`, `Message`, `Help`, mid-game overlay) gets consistent, live-updating prompts like:
   - Controller: `(A) Confirm   (B) Cancel`
   - Keyboard: `[Enter] Confirm   [Esc] Cancel`
2. **Settings / World Settings / Help tab headers:** Replace the hardcoded `"L"` and `"R"` labels flanking the tab strip (`settings.ts:253-259`, `help.ts`) with the live `pageL` / `pageR` pixel glyphs (`[LB]` / `[RB]`, `[L1]` / `[R1]`, `[L]` / `[R]`, or `[Q]` / `[E]`)!

---

## 7. Risks & Mitigations

- **Legacy save loss during migration:** Never delete old IndexedDB keys during migration; only copy into the new `WorldSave` schema once (`worlds:migrated` flag) and keep old keys readable if rollback is ever needed.
- **Imported `.sav` with saves in File B or File C:** Inspect all 3 slots (`files[0..2]`) on import; if more than one slot exists, prompt the player which File (A/B/C) to import; if only one exists, auto-select it.
- **Nintendo Switch Pro Controller A/B swap across browsers/OSes:** On W3C Standard Gamepad mapping, Chrome maps Switch Pro's bottom face button (physically `B`) to `buttons[0]` and right face button (physically `A`) to `buttons[1]`. Our menu uses `buttons[0]` = Confirm, `buttons[1]` = Cancel — see Question 2 below so the displayed glyph always matches the physical button pressed.
- **Browser smoke test & screenshots:** Existing `tools/browser_smoke.ts` drives menus by key sequence; update it alongside implementation and capture visual screenshots of every new screen (Main Menu, Select World, World Settings, Couch Join, Settings tabs with Xbox/PS/Keyboard glyphs).

---

## 8. Acceptance Criteria

- [x] **Terminology:** *"Adventure settings"* is renamed to **World settings** everywhere in UI and docs; *"Your settings"* is renamed to **Settings** on the main menu.
- [x] **Host Online flow:** `Host online → Select World (New or Existing) → World settings (pre-filled from save) → Host Lobby → Partner joins + Start → Auto-skip Title & File Select → Gameplay` works end-to-end and persists World settings per save.
- [x] **Join Online flow:** Joiner sees Host's World settings clearly (read-only), auto-matches their save on repeat sessions via `worldId` (or creates a fresh save on first join), builds matching randomizer ROM if needed, and skips straight into gameplay.
- [x] **Mid-game menu:** Host edits live-safe World settings (broadcast & persisted to the save); joiner sees them read-only (*"Set by [Host]"*).
- [x] **Auto-skip boot:** `bootToGameplay()` lands cleanly in `GM_INGAME` / `SUB_GAME_MODE_PLAYING` for both new games (vanilla + randomizer with starting items) and existing saves, verified by harness tests (`harness/tests/save.ts`).
- [x] **Couch Co-op join:** Pressing Confirm on a controller joins P1/P2 with clear visual "Joined" state; pressing Cancel un-joins that slot and frees the controller; keyboard & shared-keyboard fallback works cleanly (`web/src/ui/screens/couch_join.ts`).
- [x] **Dynamic button prompts:** Switching between keyboard and Xbox / PlayStation / Nintendo controllers live-updates bottom prompt icons and Settings/World Settings tab buttons (`LB`/`RB`, `L1`/`R1`, `L`/`R`, `Q`/`E`), verified by pure unit tests + visual screenshots (`harness/tests/pure.ts`).
- [x] **Zero-loss migration:** Pre-existing `sram:*` IndexedDB saves migrate cleanly into `WorldSave` entries without losing progress (`harness/tests/pure.ts`).

---

## 9. Approved Decisions (Tucker, 2026-12-07)

1. **Randomizer chosen once on New World:** Randomizer is prompted and selected only when creating a new world (never a separate global main-menu toggle). Main menu stays at 7 clean items; `.sav` Import/Export/Delete/Spoiler live inside **Select World**.
2. **Nintendo Switch face buttons:** Switch controllers follow Switch OS layout (**right `A` = Confirm**, **bottom `B` = Cancel**), matching their physical labels (`button 1` = Confirm, `button 0` = Cancel under W3C Standard Gamepad mapping).
3. **Solo World Settings:** **Play solo → Select World** also shows **World settings** so solo players can configure Difficulty/refills (or host that save online later).
4. **MZM's own Easy / Normal / Hard:** Always auto-select MZM's **Normal** during `bootToGameplay()`, since World settings' **Difficulty** (`Easy` / `Medium` / `Hard` / `Nightmare` / `Custom`) already scales combat/HP/damage cleanly without requiring Hard mode unlock in SRAM.
