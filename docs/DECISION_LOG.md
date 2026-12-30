# Decision log

Why we chose what we chose. Search for a Dnn rather than reading it through: later decisions can supersede earlier ones.

Format: **ID: decision** (owner | agent-default, date), then the context, the options considered, and why. "Owner" decisions are Tucker's; "agent-default" ones are reversible defaults the agent chose and Tucker can overturn.

**D1: Zero Mission first, Fusion next; A Link to the Past shelved** (owner, 2026-12-05)
ALttPO already gives *A Link to the Past* working online co-op, so building another would waste our effort. Minish Cap was considered and passed on: classic Zelda is puzzle-paced, and co-op shines with action. Zero Mission has running and gunning, upgrades to share and bosses to fight together, and no working co-op exists. Fusion follows on the same engine lineage.

**D2: Each player runs their own copy of the game** (agent-default, from SOTN Co-op, 2026-12-05)
As in SOTN Co-op: two full games that trade events, not one game with two players in lockstep. Lockstep needs both machines to run the same frame with the same input. It stutters when the link is slow, and it doesn't let two players be in different rooms, which is most of a Metroid. Each game draws the other's Samus from what it's told.

**D3: Browser only, desktop first** (owner default, README open question 5, 2026-12-05)
Open a page, drop your ROM, share a code. No installer. Phones later.

**D4: mGBA compiled to WebAssembly, behind one adapter** (agent-default, 2026-12-05)
Options: mGBA (accurate, MPL-2.0, already built for the web by gbajs3), VBA-M, or a JS emulator (gbajs). mGBA is the most accurate and the best maintained. It's built with Emscripten as an ES module (`MODULARIZE`), so several games share one heap: the couch, the title screen behind the menus, and the harness's two-game tests. Everything else talks to it through `core/coop_core.c` (`mzc_*`) and `web/src/core.ts`, so the core could be swapped. The commit is pinned in `core/build.sh`.

**D5: The co-op module is C built against the decompilation, in free cartridge space** (agent-default, 2026-12-05)
metroidret/mzm builds a matching ROM, so its symbols give exact addresses and struct layouts. Our module is compiled with modern GCC (`arm-none-eabi-gcc`, Thumb, `-Os`) against the decomp's headers, then linked at ROM 0x08C00000, past the end of the 8 MB game. We don't rebuild the game itself, so we never need the game's bytes in our build. GCC's struct layouts were checked against the decomp's map.

**D6: Hooks swap one pointer and chain to whatever was there** (agent-default, 2026-12-05)
A Thumb `BL` reaches only ±4 MB, and our module is 12 MB in, so hooks can't be branch patches. Instead each hook replaces a pointer the game calls through: the in-game case of the main loop's jump table (0x08000294) and the in-game vblank callback (0x0800C730). The patcher copies the old pointer into the module's chain slot, and the module calls it after its own work. Because it chains to whatever pointer the ROM has, it works on a randomizer's ROM as well as retail. A guard refuses a ROM whose slot doesn't hold a ROM pointer.

**D7: The patch is our bytes only, applied in the browser** (agent-default, from SOTN Co-op D9, 2026-12-05)
`coop.patch.json` holds the module (base64) and the hook list. No game bytes: `make_patch.ts` and a test check no 16-byte run of retail appears in it. The page applies it to the player's own ROM in memory. The ROM is kept in the browser's IndexedDB and never uploaded.

**D8: Free RAM and graphics found by experiment** (agent-default, 2026-12-05)
The mailbox and module RAM live at the end of EWRAM (0x0203F300 to 0x0203FFFF). It was painted and played through; the game didn't write there. The partner's graphics use OBJ VRAM rows 28-31 (tile 896 up), and palettes 6 and 7, which Samus's rooms leave empty. **Risk:** boss rooms, cutscenes and other areas may use them. Each needs checking as play reaches it (research.md).

**D9: Partner drawn from her own ROM pointers** (agent-default, 2026-12-05)
Both games run the same ROM, so the partner's `SamusPhysics` (pointers to her graphics and OAM lists for this frame) is valid in both. The module DMA-copies those graphics into the partner's rows and writes her OAM in the same order `SamusDraw` uses, during vblank. This gives her every pose and animation the game has, for 120 bytes a frame of link traffic.

**D10: The UI is drawn in the game's own font, over its own title screen** (owner request, from SOTN Co-op D192, 2026-12-05)
Players of SOTN Co-op loved its menus in the game's font and art. Here the font is read from the player's ROM at run time (4bpp sheet at 0x415460, widths at 0x40D7B0), the logo is cut from a hidden run of the title screen, and the live title screen, with its music, is the backdrop. No art is shipped. The font has no arrows or `<>`, so ◀▶▲▼ are drawn in its style (outline 1, fill 4).

**D11: Online is WebRTC, signalled through ntfy.sh, with room codes** (agent-default, 2026-12-05; signalling replaced by our own relay in D76)
Two data channels: reliable and ordered for JSON events, unordered with no retransmits for presence each frame. Signalling needs a public relay. ntfy.sh is free, needs no account and supports SSE, so there's no server of our own to run. The topic is a SHA-256 of the room code, so the code isn't readable from the topic name. Six characters from 32 unambiguous letters and digits (no 0/O, 1/I). ICE is non-trickle with Google and Cloudflare STUN. No TURN yet, so some strict networks won't connect (help page says so). Revisit if players hit it.

**D12: Settings are split into adventure settings (shared, presets) and your settings (personal)** (owner request, from SOTN Co-op, 2026-12-05)
Adventure settings are the host's: what's shared, how tough, the game. They come in pages, with four built-in presets, your own saved presets, and preset codes (`MZC1-` + base64 of only the values that differ from the defaults) to paste to friends. A joiner takes the host's settings. Your settings are yours alone: name, suit colour, picture, sound, controls, streamer mode. Settings that aren't built yet are shown, marked SOON and disabled, so players see what's coming.

**D13: Energy and ammo stay each player's own; capacity is shared** (owner default, README open question 2, 2026-12-05)

**D14: Enemy health with a partner defaults to 200%** (superseded by D37) (owner default, README open question 3, 2026-12-05)
An adventure setting (Challenge page). Not live yet: it lands with M4, shared enemies.

**D15: The Zero Suit section happens to both players** (owner default, README open question 4, 2026-12-05)

**D16: AGPL-3.0** (owner default, README open question 6, 2026-12-05)

**D17: The co-op menu never pauses the game** (agent-default, from SOTN Co-op, 2026-12-05)
Online, the partner plays on, so pausing your game would desync your sense of time. Escape (or F2, or a controller's Home button) opens it over the running game. The game's own Start pause still works.

**D18: Saves are the cartridge's, kept per mode in the browser** (agent-default, 2026-12-05)
Each game's battery save is written to IndexedDB when it changes (checked every ten seconds and on quit), under a key per mode: solo, host, guest, couch player 1 and 2. Joint saves (both players' progress in one) are M3.

**D19: Tests make their in-game state fresh, not from a savestate fixture** (agent-default, 2026-12-05)
A savestate holds the CPU's place inside the module's code. After the module is rebuilt, an old state resumes in the wrong code: the first fixture soft-reset the game 62 frames after loading. The harness now plays from power-on into the game each time (about a second at 40× speed).

**D20: Node runs the TypeScript directly; esbuild bundles the page** (agent-default, 2026-12-05)
Node 22's type stripping runs `.ts` with no build step for the harness and tools, which rules out TypeScript-only syntax such as parameter properties. esbuild bundles the page in milliseconds. `tsc --noEmit` is the type check.

**D21: Progression is shared by watching results, sent as one-time gains** (agent-default, 2026-12-05; superseded by D26)
Options: hook each pickup routine in the module, or watch `gEquipment` and the collected-items list from the host between frames. Watching results needs no new hooks, and works whatever a randomizer placed where: we never need to know what an item *is*, only what it gave. A gain is the rise in capacity or the new bits, sent once and then counted as seen on both sides, so there's no echo. Collected-item locations are shared separately ("Items taken once"), so a tank one player takes is gone for the other and can't be double-counted. Energy and ammo stay each player's own (D13). Losses are never sent, so the Zero Suit section and reloads don't spread.

**D22: "Items taken once" split from "Share the world"** (agent-default, 2026-12-05; merged into "Share tanks" by D26)
"Share the world" promised bosses, hatches and events, which aren't built. Rather than ship it half-working, the part that is built became its own setting, and "Share the world" stays SOON.

**D23: The partner is drawn in two enemy graphics slots the room leaves free** (superseded by D49) (agent-default, 2026-12-05)
The first build drew the partner in fixed OBJ VRAM rows 28-31 and palettes 6-7. Those rows are enemy graphics slots 6-7 and those palettes are the game's freeze and stun palettes: on the couch the partner wore enemy colours and enemies drew from the partner's tiles. Options: a fixed area (none is free in every room), shrinking the game's sprite budget (changes retail behaviour), or picking per room. The host picks two of the eight 2 KB slots the room's spriteset doesn't load (counting graphics that span slots, and any seen in use), with palettes 8 + slot, and the module re-checks `gSpriteData` before drawing. 54 of 340 rooms have fewer than two free (22 none), mostly boss rooms: there the partner isn't drawn yet; a fallback is open work.

**D24: Game addresses and layouts are generated, never hand-copied** (agent-default, from the hygiene review, 2026-12-05)
`module/build.sh` writes `web/src/generated/game.ts` from the decompilation's ELF (addresses, object sizes) and `module/exports.c` (struct offsets and enum values, as GCC sees them). The file is committed so the page builds without the decompilation. Hook sites in `tools/make_patch.ts` are found from function symbols the same way.

**D25: The host writes only the mailbox; commands and events go through two rings** (agent-default, from the hygiene review, 2026-12-05)
Before, the host wrote `gEquipment` and other game state between frames, and every feature added mailbox fields. Now the mailbox holds presence (continuous) plus a command ring (host to game) and an event ring (game to host): 16 messages of 8 bytes each, one producer and one consumer, touched by the host only between frames. The module runs commands only in play, outside an item banner, so each change happens with the game's own side effects (the minimap, the block's tiles and clipdata, the capacity cap). A new feature adds a command or an event, not fields; `COOP_VERSION` guards the layout.

**D26: Progress is a union that only grows, and catch-up is sending it again** (agent-default, from the hygiene review, 2026-12-05; supersedes D21 and D22)
What each player has is a set: the items taken (by location) and ability bits. The module reports this file's collected list and abilities as events; the host sends them on; the partner's module adds each one idempotently: an item already in its list is a no-op, and capacity follows from the item (the game's own per-tank amount and cap), never from a sent delta. So a late join, a reconnect or a reloaded file just sends everything again (a `sync` on link; all of the partner's on each file start), with no settle timer and no double counting. "Share tanks" now covers both the capacity and the tank vanishing; "Items taken once" is gone.

**D27: Two players, not three or four** (agent-default, owner left it to judgement, 2026-12-05)
Each extra Samus needs two more free graphics slots (D23 finds two in most rooms, rarely four), a mesh or relay of links, and room authority among N. That's a lot of complexity for a mode most people won't play. Revisit only if the slot problem gets a general answer.

**D28: Step game tables by the game's stride: agbcc pads structs to 4** (agent-default, 2026-12-05)
`struct Door` is 9 bytes to GCC and 12 in the game, so the first warp read the wrong doors. The module steps door tables by `COOP_DOOR_STRIDE`, and test `struct sizes` checks each struct we use against the game's own object sizes.

**D29: Shared enemies by room authority** (agent-default, 2026-12-05; [design](design/shared-enemies.md))
Options: lockstep (impossible: two different players), per-sprite ownership (best when far apart, but handoffs and split parents), or one authority per room. The player in the room longer runs its enemies; the other's game takes the authority's sprite slots each frame, runs its own frame on top, and reports its Samus's hits, which the authority applies with the game's own damage code. Only listed regular enemies, drops and their secondary sprites are shared; a player's own sprites (statues, stations, items, bosses) are never touched. A slot the guest hit keeps the guest's version until the authority agrees, so hits show at once. Enemy health (default 200%) is applied once per new enemy by a linked authority. Bosses come with M6.

**D30: Shared enemies are always on** (owner, 2026-12-05)
Fighting enemies together is the core of co-op, not an option, so there is no "Share enemies" setting. "Enemy health" stays, to tune the difficulty.

**D31: Distributed as a website on GitHub Pages, with join links** (owner, 2026-12-05)
Pick-up-and-play first. Options: a desktop app (downloads, installs, OS warnings, a build per OS), an emulator script (BizHawk or RetroArch set-up, what this project exists to avoid), our own server (cost, upkeep, and a legal target), or a static site. It's the static site: open a link, drop your ROM once (the browser keeps it), play. The host copies a join link (`…/mzm-coop/#K7QX2M`); the partner opens it and lands in the room, so there's nothing to type. GitHub Actions builds and publishes on every push to main. GitHub never has the game, so the rule is: commit only what CI can't build without the ROM. That's `web/public/coop.patch.json` (our module's bytes, made against the decompilation) and `web/src/generated/game.ts`; the patch records a hash of its sources, and test `the committed patch is built from these sources` fails when it's stale. The core is built in CI from the pinned mGBA and emsdk. No relay for strict networks until players need one (D11).

**D32: The partner's shots are drawn, not simulated** (agent-default, 2026-12-05)
Options: spawn the partner's projectiles in your game (they'd hit your enemies a second time, on top of the hits their own game already reports: D29), or draw them. They're drawn: each player's presence carries their projectiles (the OAM frame, a ROM pointer valid in both games, plus position and flips), and the module draws them as `ProjectileDraw` does, after the partner's Samus. No graphics are copied: beams load into the same VRAM for everyone and upgrades are shared, and missiles and bombs are in the common sprite graphics. So shots show even in rooms too full to draw the partner's Samus. Cost: 196 bytes more per presence. Not yet: the partner's particles (hits, explosions) and the power bomb's blast.

**D33: Bosses share health, not their whole state** (superseded by D36) (agent-default, 2026-12-05; [design](design/shared-bosses.md))
Room authority (D29) copies sprites, but a boss is also its background, cutscenes, palettes, doors and the events its death sets, all in the game that runs it. So both games run their own boss, and only its health is one pool: each game reports its Samus's hits, the other takes them off the same sprite (down to the lower health, so a late arrival catches up), and a kill goes through the game's own `ProjectileDealDamage`, so each game plays its own death and sets its own events. Enemy health doesn't scale bosses yet: their AI compares health with fixed amounts.

**D34: Presence and snapshots are numbered by the host** (agent-default, 2026-12-05)
They were numbered by the game's frame counter, which jumps back when a game is reset or reloaded; the partner then ignored every presence until the counter caught up. Each host now numbers what it sends, and a new link starts afresh. Found by the boss tests; test `a partner whose game went back in time is still seen` fails on the old numbering.

**D35: Bosses are fought together, and story scenes are seen together** (owner, 2026-12-05; [design](design/together.md))
As in sotn-coop (its D25, D26, D102). Entering a room with a living boss brings the partner: their host warps them to the door you came in by, and your game is held (not run, with a "Waiting for…" banner) until they're in the room. A scene that starts on the way into a room (Kraid rising, the four elevator scenes, Mecha Ridley) brings them the same way, and the warp plays the same scene on the way in. Scenes that start inside a room you share (a statue opening, Ridley rising) start in each game by itself, and the first to start waits for the other. At a shared scene's end, the first out waits for the other, so you get control back together. A partner busy in their own boss fight or scene says no, and every wait has a limit (5 s for an answer, 15 s to arrive, 10 s at a scene's end), so a partner who doesn't come never stops your game. Scenes of one player's own (the intro, Chozodia's, the ending) are never shared. Holding is the host's: it doesn't run the game's frame, so nothing in the game changes.

**D36: One boss, fought together: sotn-coop's model** (owner, 2026-12-05; supersedes D33; [design](design/shared-bosses.md))
Tucker: "it's imperative that players feel like they are battling together against a singular foe." A boss room is shared by room authority like any other (D29): the authority's game runs the boss, and the guest's game takes its sprites each frame, with the fight's state outside them (`gBossWork`, `gSubSpriteData1/2`) and the authority's frame counters (so the same random numbers), then runs its own frame on top. So the guest's game runs the same fight with its own background, sounds, death and events. A kill on either side kills the guest's copy the game's own way, and snapshots leave it alone for 45 frames while it dies. Aggro as sotn-coop's D62: the boss goes after one Samus, with a "Boss aggro" chance (50%) of switching every 3 s; while it's after the partner, its AI runs with the partner's Samus in `gSamusData`, in both games.

**D37: One Difficulty setting sets enemy health, damage taken and aggro** (owner: match sotn-coop, 2026-12-05; supersedes D14)
As sotn-coop's D193/D213: Easy, Medium (default), Hard, Nightmare: enemy health per player 50/100/150/200%, damage taken the same, aggro 50%. Custom shows the three sliders. Enemy health is per player, times 1, 2, 2.75 or 3.5 for 1-4 players (counted as heard in the last 10 s), so Medium with a partner is the old 200%. Bosses are scaled by pointing each boss function's stats-table literal at rows of ours, so their phases come at the same share of their health, and only while no boss is alive. Damage taken rescales each drop in Samus's energy before her update sees it, so the game's own death check decides. Old settings keys are dropped on load.

**D38: Falling revives you beside your partner, except in a boss fight** (owner, 2026-12-05, as sotn-coop's D24; [design](design/revive.md))
Tucker: "Dying should revive you at your partner, EXCEPT during boss fights, where you should stay dead until your partner clutches up." The death plays the game's own way, then the module holds it short of the Game Over while the host decides (`deathHold`). If your partner stands and isn't fighting a boss, you get up where they stand, with full energy: their room loads by a door, and Samus, the camera and the backgrounds are put at the partner's place before the screen fades in. Loading as a save file does hung the game. While they fight a boss, you stay down until it's over. Both down, or "Revive at partner" off and your partner falls: the game's own Game Over in each game (joint saves are still M3). Boss kills are now shared through presence, so a boss your partner finished while you were down stays dead in your file. PROTOCOL 6.

**D39: Saving in either game saves both, and saves live in the browser** (owner, 2026-12-05, as sotn-coop's D31; [design](design/joint-saves.md))
Tucker: saves in the browser "so the player never has to think about it." A station save in one game makes the partner's game save its own file at the saver's place (room, station, camera, background layers), with the game's own `SramSaveFile`, run to the end in one frame. Loading either file, or Continue after both fall, puts both in that save room. The page keeps each game's cartridge save in IndexedDB: written at once after a save, when the tab is hidden or closed, and every 10 s if it changed. Cookies were too small (about 4 KB, and a save is 32 KB). Online play has one save per browser, hosting or joining (`sram:online`, taking over `sram:host`/`sram:guest`). Found on the way: loading a save hangs the game when the background positions are out of the room's bounds, which was also the first revive attempt's hang (D38). PROTOCOL 7.

**D40: L on the map takes you to your partner** (owner's D30 rule, as sotn-coop's D30 and D45; agent's choice of button, 2026-12-05; [design](design/go-to-partner.md))
Every button on MZM's map is taken, so L, Easy Sleep (useless in a browser), becomes "go to partner" while a partner is linked; alone it is still Easy Sleep. The map closes the game's own way, and the first in-game frame loads the partner's room by a door instead of restoring ours; you land on their last spot standing on the ground (revives too). A partner loading, paused or down gets the refusal sound. Found on the way: agbcc aligns every struct to 4 bytes, so the module reads the pause screen's data at the game's own offsets; the pause screen draws over the HUD's sprite graphics, so they're copied back as unpausing does; and our room loads (this, revives, the D35 pull) now play the room's music when it isn't on, as a door does. COOP_VERSION 12.

**D41: Saving refills you both, and saves download as files** (agent, 2026-12-05; the setting and the export were the owner's goals in the README; [design](design/joint-saves.md))
- **The refill.** "Saving refills partner" was only a setting. MZM's own save stations fill nobody (only Chozodia's do), and sotn-coop leaves the partner as they are (its D49). So the setting does what its help text said: with a partner linked, a station save fills both players' energy and ammo, in play and in both files. The owner confirmed this reading ("keep it"). It's on by default, and off leaves the game's own stations. The saver is filled on the save's first frame, before the game copies the equipment; the `saved` message tells the partner's game to fill itself before writing its file.
- **Save files.** Your saves, on the main menu, downloads any save this browser keeps as a `.sav` (the raw 32 KB that other emulators use) or replaces it from one. The file is checked first (size, and a Zero Mission save inside), and replacing a save asks first.
- PROTOCOL 8, COOP_VERSION 13.

**D42: Deorem's health check, the late bosses tested, and a boss room's blocks for a late arrival** (agent, 2026-12-05; the owner said "build both"; [design](design/shared-bosses.md))
- **Deorem.** Its AI compares its eye's health with a constant, the game's full health, so scaled health (D36) made it never "at full health": the 30 s before it leaves ran from the start, and its first attack wasn't the straight drop. Options: patch the compare instructions (they hold 8-bit numbers, too small for 400% × 2 players), or show the AI the health in the game's scale. Chosen: the second, in `CoopBossAI` (`DeoremView`), by share, with full kept full and alive kept above 0.
- **Ridley, the Acid Worm and Deorem** are tested like the others, by setting the story events they wait on in the test's file first (`harness/fight.ts` now holds the shared fight set-up).
- **A boss room's blocks.** With going to the partner from the map (D40), arriving mid-fight is no longer rare, and a fight's changes to its room (Ridley's doors and floor, the Acid Worm's pit, Deorem's walls) were missing for the late one. Measured: in Kraid's, Imago's, the cocoon's and Mecha Ridley's rooms nothing differs; in Ridley's, the Acid Worm's and Deorem's, 6 to 16 blocks do. Options: hook the game's block changes and send each (a call-site patch per caller), or compare whole maps once. Chosen: the late one's host asks; the room's authority's host sends its two maps; the late one's host sends its game only the blocks that differ (`COOP_CMD_BLOCK`). It reads memory and writes the mailbox, as D25 asks.
- PROTOCOL 9, COOP_VERSION 14.

**D43: The world is shared: events, scenes, the map, map stations, hatches** (owner's rule, sotn-coop's D21/D22; the owner asked for the shared map and events; [design](design/shared-world.md))
- **What.** The story's events, scenes seen, the explored map, map stations' downloads and opened hatches are each a bit set that only fills, so they're shared as a union (D26), always on (sotn-coop's D190: two games that disagree about the world can't be played together).
- **How.** The host reads its game's words twice a second and sends what the partner lacks; the partner's host sends its game the new bits (`COOP_CMD_WORLD`), and again at each file start. Options: module-side tracking (the module's RAM has ~200 bytes free, the map alone is 896) or host-side diffing (reads only, D25). Chosen: host-side.
- **Not shared:** a file's difficulty (Easy, Hard events) and Deorem's position pair, set and cleared as it moves; the pair is out of D38's boss list too. Both players are at its fights (D35), so both games move it the same way.
- **Live where it shows:** the HUD's minimap is rebuilt as a door into the area would, and a colour hatch opened by the partner in your room becomes plain, as the game does on a room load. Events take effect on the next room load.
- **Not yet:** blocks that never reform (a compacted per-area list, not a bit set).
- PROTOCOL 10, COOP_VERSION 15.

**D44: Your partner is on your pause map** (M1's promise in the README, as sotn-coop's map cursor; agent, 2026-12-05; [design](design/go-to-partner.md))
- **What.** On the map of their area, Samus's head marks your partner's tile, tinted blue, shown while yours blinks off, as sotn-coop draws the partner's cursor half a blink out of phase. Not on the world map (its icons are areas) or the status screen.
- **How.** The module works out their tile as the game does Samus's own, from presence. Options for drawing: hook the pause screen's sprite pass (a patch in a long function), or write a hardware sprite from the map-screen hook, which runs after vblank's copy. Chosen: the second; the last sprite slot, which the pause screen never reaches, and the one palette row the map doesn't use (a test checks it).
- COOP_VERSION 16.

**D45: Blocks are shared: the ones that never reform, and a shared room's live** (the README's world and live-refresh goals, sotn-coop's D21 and D63; agent, 2026-12-05; [design](design/shared-world.md#blocks-d45))
- **Never-reform blocks.** The game's list per area isn't a bit set: pairs under room markers, with the current room's waiting at the end. Options: hook the game's store and send each (a call-site patch), or read the lists from the host (D25: reads and the mailbox). Chosen: the host reads; the module inserts the game's way, and breaks the block now if Samus is in its room.
- **Live blocks.** Options: send each break as an event (needs hooks in every breaking path: shots, bombs, speed, crumbling, reforming), or compare the room's maps each frame (sotn-coop's D63 mirrors its room tilemap). Chosen: compare, on the host, while both are in the room. It catches everything, frames of the crumble included. Hatch cells stay each game's (each runs its own hatches), except in boss rooms.
- **Arriving** in the partner's room now gets its blocks in every room, not only boss rooms (D42).
- **Found on the way:** our warps (revives, pulls, going to the partner) skipped the door fade's merge of the room's broken blocks, so they were filed under the next room; `CoopWarp` merges first now.
- PROTOCOL 11, COOP_VERSION 17.

**D46: Escapes together: one timer, and out together** (the README's goal; agent, 2026-12-05; [design](design/escapes.md))
- **One timer.** Options: one game's timer drives both (an authority, but each game's own HUD and failure still run on its own), or each runs its own and a game behind takes the other's time. Chosen: the second, with a second's slack for latency, so a pause gives nobody time and nothing races.
- **Out together.** The first aboard waits in the closed ship (the take-off count held, in a wrapper around the ship's AI like the bosses') until the partner has boarded theirs. If time runs out for one, both fail, the one aboard by the game's own escape-failed effect.
- **The shared world** holds back the "escaped" events while the partner's escape runs, or boarding would end theirs with them inside.
- PROTOCOL 12, COOP_VERSION 18.

**D47: Enemies go for the nearer Samus** (the README's "either of you can be their target"; agent, 2026-12-05; [design](design/shared-enemies.md))
- **Options:** the authority's game runs enemies seeing the partner when nearer (only the authority's view counts, the guest's prediction runs on its own Samus), or every game picks the nearer of its own and its partner's Samus. Chosen: every game, the same rule. Each has the other as its partner, so both pick the same Samus, and the guest's prediction goes the way the snapshot will.
- **How:** a wrapper on each regular enemy's AI entry (63 of the shared list; drops left out), chained through a 256-entry table by sprite id. It swaps in the partner's Samus data and physics for the AI's run and puts ours back after, as bosses' aggro does (D41).
- **Nearer:** blocks across plus blocks up or down, to each Samus's feet. A two-block margin each way, kept per sprite slot, so an enemy between you doesn't turn every frame.
- **Not a target:** a partner who is down or dying (revive), in another room, or unlinked.
- **Tested** in real games (harness/tests/aim.ts). The restores of our energy and physics after the AI are defensive (no regular enemy AI writes them): mutants that drop them survive.
- No protocol or version change: the partner's Samus is already in the mailbox.

**D48: In a room with no slot free, the partner is a marker** (superseded by D49: Tucker rejected the marker, 2026-12-06) (the D23 gap; agent, 2026-12-05)
- **Problem:** 22 rooms, mostly bosses' (the fights you most want to see your partner in), load enemy graphics into all eight sprite slots, so there was nowhere to put the partner's Samus and they weren't drawn.
- **Options:** borrow a slot whose enemies aren't on screen (they can come back mid-frame, and a boss loads more as it goes), use loaded-but-idle tiles below the slots (beam, missile and explosion graphics: idle only until someone fires), or draw something small where nothing ever goes.
- **Chosen:** a 16 x 16 helmet over the partner's head, in tiles of Samus's own sheet that no pose reaches (research: her largest graphics stop at row 0's tile 14 and row 1's 12), in Samus's palette (palettes 1-7 are all some sprite's, somewhere). So it never draws over anything, in any room. It's in your suit colours, not theirs: no palette is free for theirs.
- **Tested:** in Brinstar's room 10 (every slot the room's), the marker is one object over B on A's screen, and A's VRAM matches a control game's but for the marker's four tiles. A test reads the decomp's graphics list and checks every pose's tile counts stop short of the marker.
- No protocol or version change.

**D49: The extension bank: sprite hardware and a command processor the GBA doesn't have, in our mGBA** (Tucker, 2026-12-06: "we must show both Samuses", extend the emulator with room to grow; [design](design/extension-bank.md))
- **Options:** reuse player 1's sprite area (Samus's sheet has room, but no palette is free in crowded rooms, so the partner would wear your colours, and screw attack runs out of room); a port of the decompilation (months, loses randomizers, ships compiled game code); or extend the emulator. Chosen with Tucker: extend mGBA.
- **What:** 512 KB at 0x01000000: 4096 tiles, 64 palettes, 256 objects with 32 matrices, drawn in the game's own sprite pass (priorities, windows, blending), no per-line limit; objects that expire unless rewritten; a command processor that copies into the bank and draws whole sprite frames from the game's OAM lists at once; 256 KB of RAM; all in states. A patch of about 400 lines in `patches/mgba.patch`.
- **Why the commands:** drawing the partner with the module's own stores and DMA cost enough of the game's CPU to make Kraid's fight lag (the guest's copy fell out of step: test `bosses`). As commands, the partner is about ten stores a frame.
- **Sized for what's to come** (agent-default): room for four partners' sheets and palettes, the partner's own beams, explosions, names, and the mod's state in the bank's RAM instead of the 3 KB of free EWRAM.
- **Gone:** the host's slot picking (D23), the marker (D48), and the partner's use of the game's OAM and palettes. COOP_VERSION 19.

**D50: The partner's shots in their own beam** (agent-default, 2026-12-06)
- **What:** each game publishes the beam graphics it has loaded (`beamLook`: the pistol, or the beam bits that show). When the partner's isn't yours (a beam switched off, upgrades not shared, the Zero Suit's pistol), your game's bank gets a copy of your beam rows and sprite palettes with theirs loaded, from the ROM as `ProjectileLoadGraphics` loads it, and their shots draw from it (the core's new `REMAP`, bank version 2). Your own game's VRAM and palettes are never touched. COOP_VERSION 20.
- **Why a copy, not just their tiles:** the beam rows also hold the charge gauge, which the pistol leaves as it was, so the copy starts from yours as the game would.

**D51: The mod's code runs with no wait states** (agent-default, 2026-12-06)
- **Why:** the mod's work is the game's CPU time, and some rooms are already at the frame's edge. In Kraid's fight the guest's game lagged on 184 of 600 frames (the authority's on 24); 12,000 cycles more a frame (4%) took the authority from 8 to 85. Measured with the bank's new CLOCK: the guest's enemy sync was ~17,800 cycles a frame, mostly instruction fetches from the cartridge (the game runs with prefetch off: 2-4 cycles an instruction).
- **What:** the module tells the core its code's window (bank header FAST_START/END); the core fetches instructions there at 0 wait states. The game's own code is untouched, so its own slowdown stays as it was. Kraid: 1 and 3 lag frames of 600. Also: the enemy sync's id lookups are bitmaps, not list searches.
- **Rejected:** copying the module into the bank and running it from there (stale code in states across builds, a boot-order hazard); overclocking the CPU (changes the game's own feel).

**D52: The partner through your door's fades** (agent-default, 2026-12-06)
- **What:** the game's loading-time vblank (`VBlankCodeInGameLoad`) is hooked too, so the partner is drawn as your room fades out and as the next one fades in (not in the tunnel between, where the game draws no sprites). The game fades palettes in RAM, so the bank gets a FADE setting with the game's own formulas, set to the level the game just applied; a test checks it against the game's own sprite palette every frame.
- **Default:** a partner who goes through a door vanishes from your screen as they touch it (their game stops drawing them too: they're frozen at the door, fading in their own game). Showing them frozen at the door for half a second looked worse.

**D53: The partner's effects** (agent-default, 2026-12-06)
- **What:** every particle effect's function is wrapped (all 61 entries of the game's table) to note the frame it set for `ParticleDraw`, which the particle doesn't keep, in the bank's RAM. Each game publishes up to 8 of its own effects with its shots, and the partner's are drawn after their shots, as `ParticleDraw` draws them, from the game's own tiles (the common sprite graphics both games load).
- **Default, which effects:** the ones a Samus makes and the other game doesn't: shot flashes, bombs, the charged beams' trails, hit sparks, charging. Not enemy deaths, freezing or dust: shared enemies die and freeze in both games already, so those would show twice.
- **Mailbox:** shots and effects are 8 bytes each (frame and status in one word), and the mailbox grew by 128 bytes into the module's RAM (it used 520 of 704). COOP_VERSION 21.
- **Not done here:** the power bomb's blast (a window and blend effect over the whole screen, not sprites): D54.

**D54: The partner's power bomb blast** (agent-default, 2026-12-06)
- **What:** each game counts the blasts it starts and publishes the last one's centre. When the partner's count changes and they're in your room, your game starts the same blast there with the game's own `PowerBombExplosionStart`: the flash, the haze, the screen shake and the sound, as theirs.
- **Seen only:** the blast is marked the partner's (the game's leftover "owner" byte, which also stops it revealing hidden blocks), and its hitbox is kept outside the room each frame, so your game hits no enemy with it (the partner's game does, and shared enemies carry that over). It breaks the blocks it would break there (never-reform ones are shared anyway).
- **Defaults:** the screen shake and sound play for you too (it's in your room); while it plays you can't lay your own, as alone (the game has one blast at a time); a blast that started before you came in isn't played. COOP_VERSION 22.

**D55: The Acid Worm's acid, in the guest's game** (agent, 2026-12-06)
- **What:** the boss block the authority sends each frame carries the room's liquid offset (`gEffectYPositionOffset`, which the Acid Worm raises and lowers), and the guest takes it with the boss's state. A partner who arrives mid-fight gets the acid where it is, and the two games' acid can't drift. COOP_VERSION 23.
- **Also checked:** a shared suit recolours Samus at once (the game picks her palette every frame), so that known gap was stale and is gone.

**D56: Rebindable controls, and two players on one keyboard** (agent-default, 2026-12-06)
- **What:** four layouts, each rebindable on Your settings, Controls (pick a layout with left and right, OK on a key, press the new one; Back to defaults per layout): the keyboard when it's yours alone, its two halves when two share it, and the controller. Bindings are kept in the browser with your settings (`web/src/controls.ts`).
- **Couch with no controller** offers to share the keyboard (before, player 2 had to plug one in).
- **Defaults:** player 1 on WASD, F shoot, G jump, Q/E for L/R, 1/2 for Start/Select; player 2 on the arrows, K shoot, L jump, I/O for L/R, Enter/Backspace. The whole-keyboard layout stays mGBA's (arrows, X Z A S).
- **Rules:** binding a key takes it off any other GBA key in that layout, and off the other half of a shared keyboard, so the halves never overlap. Esc, F2 and the controller's Home button stay the co-op menu's, and Tab and a few function keys stay the browser's.

**D57: More enemies shared** (agent, 2026-12-06)
- **What:** the shared list grows by 16 kinds found walking every room: Tourian's Metroids, cannons and Rinka spawners, Chozodia's waiting Space Pirates (the second kind tested after Mecha Ridley, where it appears), an Imago larva, and Kraid's and Ridley's eye doors. Each is tested in a room it lives in (`more_enemies`): the guest's game shows the authority's, and one the authority kills is gone in both.
- **Left each player's own, for now:** the Imago larvae and the tangle vines (their parts are placed from `gSubSpriteData`, which the snapshot carries only in a boss fight: shared, the guest's drifted six blocks off), the black Space Pirates (their own AI, and not reachable to test without the story's events), and the Ruins Test.
- **Also:** a statue's hint is shared already, as its event (D43), and the pause map marks the target from it; the world test now checks one.

**D58: The Imago larvae and tangle vines shared too** (agent, 2026-12-06)
- **What:** their parts are placed from `gSubSpriteData`, like a boss's. The module now says when shared sprites like these are in the room (`CoopLink.bossHere` bit 1, `COOP_HERE_SUB_SPRITES`), and the authority's host sends the boss block (boss work, sub-sprites, the liquid's offset) with the snapshot then too; the guest takes it as in a boss fight. A larva shared without it drifted six blocks; with it, the two games agree. Nothing else about a boss fight comes with it (no pulling the partner in, no staying down).

**D59: Bug reports, by F9** (agent-default, 2026-12-06)
- **What:** F9 while playing, or *Save a bug report* in the co-op menu, downloads one JSON file (`web/src/play/report.ts`): the version, the settings, each game's mode, place, Samus and equipment, the module's link state and the host's sync stats, the partner's last presence, the last 300 notes, warnings and errors, a PNG of each game, and each game's save. Help (About) and the README say to attach it to a GitHub issue.
- **Defaults (D61 replaces the first two):** a file the player attaches, not an upload (no servers of ours, Principle 7); no savestates, since they hold the game's graphics (Principle 6), so a report can't be replayed exactly; the save is in, as it's the player's own.

**D60: Kraid's body darkens in both games** (agent, 2026-12-06; issue #6)
- **Problem:** Kraid's body is background, and the game darkens its palette as his health drops, in the code that takes a hit. The partner's hits are taken in their game, so in yours he kept his colour (in a shared fight, not only for a late arrival).
- **What:** a guest follows Kraid's sprite palette row, which comes with the snapshot, and copies the game's own palette row for it when it changes. Of the bosses, only Kraid recolours his room (the decomp's boss AIs write no other background palettes; Mecha Ridley's glow is its own sprite palette, which each game runs).

**D61: Bug reports are emailed, with savestates** (Tucker, 2026-12-06; the relay is an agent-default)
- **Tucker:** most players have no GitHub account, so reports are emailed as SOTN Co-op's are (its D144), labelled MZM so SOTN Co-op's nightly agent leaves them alone; and they hold savestates (they're sent privately, never committed).
- **What:** F9 (or *Send a bug report*) takes the report at once, then asks for a note over the game (typed; Enter, Esc or a button sends). It's one gzipped JSON file: D59's contents, plus each game's savestate now and from about 5 and 10 seconds before (taken every 5 seconds while playing). It's saved to downloads and emailed to the SOTN Co-op inbox, through Resend with the same send-only key, as in SOTN Co-op.
- **Labelled MZM:** the subject is `[MZM] MZM Co-op player report <name> (<version>)`. SOTN Co-op's fetcher searches `subject:(Bug report)` and reads the subject with a regex; neither matches (tested in `pure`). The body starts "Project: mzm-coop", and the email carries an `X-Mzm-Coop-Report` header and a `project: mzm-coop` tag.
- **The relay (agent-default):** a web page can't call Resend (it sends no CORS headers, and the key would be in the page), so a Cloudflare Worker (`tools/report-relay/`) passes the email on with the key as its secret. It only accepts the Pages origin and caps the size. It needs Tucker's one-time deploy (its README), and the page reads its URL from the repo variable `MZM_REPORT_RELAY` at build. Until then, and whenever sending fails, the page opens the player's mail app, addressed with the subject, to attach the downloaded file. Options: the key in the page (rejected: blocked by CORS anyway); a form service with CORS (rejected: none free takes multi-MB attachments).
- **For us:** `node tools/open_report.ts <file>` unpacks a report into `out/reports/<name>/` (about.json, log.txt, PNGs, .sav, .state), and a state loads in the harness with `gameAt()`. Reports and `out/` are git-ignored.

**D62: The Ruins Test, fought together like a boss** (Tucker, 2026-12-06; issue #1)
- **What:** the Ruins Test (Chozodia room 42) is in the boss list, with its parts (`module/bosses.c`): walking in brings the partner (D35), the authority's game runs it, and the guest's takes it each frame and runs the same fight on top, with its own lightning, sounds and suit cutscene. A guest's charged pistol shot at a shown symbol is a hit like any boss's: the authority takes it off with the boss hit code, which flashes the test, and that is what the game counts as a symbol.
- **For two:** the game waits on the Samus its AI sees, so the module adds the other one. Either Samus turning from the statue starts the fight. Once the test frees Samus, a game whose Samus still faces the statue lets her go (the game frees the one it sees, once: a game that saw the partner then, or a partner arriving late, posed by its own copy's start, would stay stuck). Either of you stepping into the reflection at the end ends it, and each game then sets its own Samus in place, so both of you change into the suit together.
- **Agent-defaults:** four symbols, as alone (not scaled by the players); its lightning and hidden-symbol shots hurt whoever is hit, in their own game; the other player is moved into the reflection at the end (a scene, as a boss's scene brings both).
- **Tested:** `ruins_test` (the pull, the guest starting it, a stuck Samus let go, the guest's symbols, either one stepping in). Each module piece is mutation-checked.

**D63: Down in a boss fight: the Game Over screen** (Tucker, 2026-12-06; issue #2)
- **Tucker:** while you're held down, you see the Game Over screen (instead of the blank end of your death).
- **What:** after a second held (a boss fight, or revives off), the game goes on to its own Game Over screen, with its music. It takes no choice while you're held: Continue would load your last save. When your partner wins, the game goes back to play from memory, not from a save (the in-game loop's start with the game's "loading a file" flag, so Samus keeps her equipment and place): the room you fell in loads, then you go to your partner, full and briefly invincible. If your partner falls too, the screen is the game's own, and Continue loads your last save as before. A quick revive (no boss) still comes straight from the death. Module: `revive.c` (`CoopGameOverFrame`, `CoopLeaveDownScreen`), and a sixth frame hook, on agbmain's GM_GAMEOVER case.
- **Agent-defaults:** a second held before the screen (a revive decided sooner skips it); the room you fell in loads before you go to your partner (two fades: the second is the revive's); presence says down and not in play while there.
- **Tested:** `revive` (the screen shows and ignores A's buttons; B's game sees A down; up beside B with her missiles, from memory; both down: the screen is the game's own and Continue works). Mutation-checked.

**D64: The black Space Pirates shared too** (agent, 2026-12-06; issue #5)
- **Found:** they aren't in any room until the story brings them. The room data (`rooms_data.c`) gives Chozodia's rooms 13 and 22 a sprite set with them once `EVENT_FULLY_POWERED_SUIT_OBTAINED` is set (the Ruins Test), and room 60 has them from the start. The room the walk found (92) is past where our warp can land.
- **What:** in the shared list like any regular enemy, with "Enemies go for the nearer Samus" (D47) and health scaling. Tested in room 13 with the event set (`more_enemies`). Every regular enemy is now shared.


**D65: The partner drawn where they are by now (Tucker's "rollback", issue #3)** (Tucker asked for rollback, 2026-12-06; what it became is an agent-default)
- **Tucker:** yes, make rollback.
- **Why not rollback as fighting games do it:** that re-runs both players' games from the frame a late input arrives. Here each player's game is a whole Metroid of its own, fed different link events, so the partner's game can't be kept in step on this side to re-run; and re-running ours a few frames each frame would need several times the emulator's speed. What lags online is only what you see of the partner (everything shared is the authority's, and moves as its snapshots come).
- **What:** the partner is drawn where they are by now, not where their last presence said. Their presence carries Samus's velocity and physics; the host (`web/src/link/predict.ts`) runs the game's own movement on from it (x velocity, speeding up to its cap, and in the air y with gravity and its caps) for the frames it's behind: half the round trip, now measured in frames by the ping, plus the frames since it came. Each new presence's difference from what was drawn is eased out over a few frames (0.6 of it kept each frame), not popped; a jump of over two blocks (a door) isn't eased. The prediction moves the partner for all of the module's uses (drawing, enemies' nearer Samus, the camera's check), never their presence's own record.
- **Limits:** walls and floors aren't known to it, so it's capped at 8 frames ahead (about 130 ms), and a landing or a turn shows for a few frames as an overshoot, eased back. Cutscenes, elevators and forced poses are left as they come.
- **Measured:** with 6 frames' delay each way (about 200 ms round trip), the partner's drawn position was 33 sub-pixels off on average across, predicted 17, and 28 to 18 up and down (`predict` test: under 0.6 of unpredicted); with no delay it's as before.
- **Agent-defaults:** on by default, as *Partner ahead* (Picture page) to turn off; the 8-frame cap, the easing, the two-block snap. The harness's local link takes a delay now (`localPair(delay)`, `linkedPair(…, delay)`).

**D66: The randomizer, in the app (issue #4)** (Tucker asked for it, 2026-12-06; how it works is agent-default)
- **Tucker:** build the randomizer into our app, so a player uploads a normal ROM and gets it randomized right there, as in SOTN Co-op's mods menu.
- **What:** *Randomizer* on the main menu. A seed is a name: *New random seed* (four words to read out to a partner) or *Type a seed*. The game is then that seed in every mode until *Turn off*; the randomized ROM is made again from the player's own ROM each time it's needed (about a tenth of a second), and only the seed's name is kept (IndexedDB `rando`). *Spoiler log* downloads where everything is and an order to find it in. Each seed keeps its own saves (`slotsFor(seed)`); the plain game's stay where they were.
- **Online:** HELO carries the seed's name. A joiner on another seed (or none) is offered *Play that seed*, which makes it and sends a second HELO; the host waits up to 5 minutes for it. Same seed, different files (a ROM randomized elsewhere) is refused as before.
- **Logic:** the Archipelago Zero Mission world's (MIT, lilDavid and NoiseCrush, commit 22ddd9a), read statically by `tools/rando/export_logic.py` into `web/src/rando/logic.json`, with its options fixed: Normal logic and combat, IBJ in logic (vanilla Crateria needs it), no hazard runs, wall jumps (held from the start), either difficulty's tank counts, no layout patches, goal Mecha Ridley, Chozodia by the vanilla way. One connection AP has commented out is added: Tourian's escape to Chozodia (the crash and the Zero Suit section), without which the game's own placement isn't beatable under that logic. A test checks the vanilla placement is beatable (6 spheres), and fails without that connection.
- **Places:** MZMR's (MIT, biosp4rk) 100 item locations, with their ROM offsets (`tools/rando/export_locations.py` → `locations.json`): 86 tanks, each one's clipdata and background tile, and 14 abilities. Every tank offset was checked against the retail ROM.
- **Fill:** assumed fill, seeded (sfc32 from cyrb128 of the version, settings and name), so a name makes the same game in every browser; re-tried if it fails (it hasn't). Abilities go among the 14 abilities' places and tanks among the 86 tanks' (*split pools*).
- **The ROM:** tanks by rewriting their blocks (as MZMR does), so the game collects, counts and shows them as their new kind; the pause screen's per-area counts follow; the Chozo hints point where their abilities are now. Abilities by a table in the ROM's free tail (`COOP_RANDO_TABLE`, 0x087FF000), read by `module/rando.c`: each sprite that hands out an ability runs as the game has it, and if it gave one, the table's item for that room is given instead and its message banner changed to match, so the game's own banner and status screen turn it on. Events stay the place's (a statue used), which is how the logic counts them. After the Fully Powered Suit an unknown item works at once.
- **Shared progression** works on a seed as it does on vanilla (M2's acceptance): tanks by location, abilities as what was given (test).
- **Agent-defaults:** split pools only (a tank where a statue's ball was, or an ability as a block, needs the game's graphics changed: issue #9); the logic options above; four-word names; per-seed saves; the joiner switching to the host's seed (not the other way); the 5-minute wait; no randomized ROM to download (the abilities need the co-op module, so it only works here); a statue's ball and the Morph Ball still look like their original item until picked up; the Fully Powered Suit still gives the Varia Suit, as in vanilla.

**D55 confirmed: the Acid Worm's acid as built** (Tucker, 2026-12-06; issue #7)
- **Tucker:** the defaults all sound good. So: one shared flood that catches both players; only the Samus the worm is going for can trigger the raise; more floods with two players is fine; no grace period for a player who arrives mid-flood. Jitter under latency is left for a playtest.

**D65 reconsidered: rollback as SOTN Co-op does it, after all** (Tucker, 2026-12-06; #10, #11)
- D65's reason against rollback was wrong. SOTN Co-op never re-runs the partner's whole game: it runs the partner's *body* in your game (its M13: the partner's player state swapped in, the character's own code run with their buttons, swapped back) and rolls back only that body (its D226/D227). Our partner is still a drawing from their presence, so there was nothing to re-run; that's the real gap.
- **Tucker:** smooth, responsive netplay is integral to the product.
- **Plan:** the partner as a real body running Samus's code (#10), then its rollback (#11), measured by a netplay test suite (#13). D65's prediction stays as the fallback and the *Partner ahead* setting. Our own mGBA can give the re-runs cycles the game doesn't pay for, which SOTN Co-op's emulator couldn't.

**D67: Dev + prod GitHub Pages channels, SemVer releases, and `CHANGELOG.md`** (Tucker, 2026-12-06; #19)
- **Why:** SOTN Co-op's per-batch releases gave Tucker a scannable feed of what changed and tagged bug reports with an exact version. A continuously-deployed static site shouldn't lose that—nor expose players on the main URL to half-finished commits between batches.
- **What:** One GitHub Pages site, two paths on the same origin (`https://tucker-bower.github.io`, so the bug-report relay CORS, WebRTC, and cached ROM work on both):
  - **Prod (`/`):** built from the latest `v*` release tag (`0.1.1`, `0.1.2`, …).
  - **Dev (`/dev/`):** built from `main` on every push (`<ver>-dev.<sha>`).
- **Releases:** single version source of truth in `package.json` (injected as `__APP_VERSION__`), player-facing notes in `CHANGELOG.md`, and a GitHub Release per `v*` tag with linked issues and a short playtest sheet. PRs run typecheck, all ROM-free tests (`npm run test:ci`), and a web build without deploying.

**D68: M5 partner body & rollback with free-cycles emulator window** (agent-default implementing Tucker's D65-reconsidered, 2026-12-07; #10, #11, #13, #41)
- **What:**
  1. Module `.bss` moved from EWRAM tail to 0-wait-state `COOP_EXT_RAM + 0x100` (~255.75 KB free), and `CoopLink.partnerDrawX/Y/Valid` decoupled drawing from authoritative `partner.data` (#41).
  2. Adaptive `Playout` jitter buffer (80th-percentile jitter, 100 ms cap, 0.3 s hitch rebase) and seeded `netsim` profiles (`lan`, `country`, `playtest`, `wifi`, etc.) with browser `?netsim=` / *Simulate lag* debug setting (#13).
  3. `module/partner_body.c` runs MZM's own `SamusUpdate()`, read-only collisions (skipping screw/speedboost block mutation), and `SamusUpdateGraphicsOam()` / `SamusUpdatePalette()` on an isolated copy of Samus's state in `COOP_EXT_RAM`, driven by an 8-frame redundant GBA button tail appended to `Fast.PRES` (`PROTOCOL = 13`, `COOP_VERSION = 25`), isolating audio via `gSoundQueue` + track header save/restore (#10).
  4. 32-frame snapshot ring + 32-entry button ring rewinds and re-runs up to 16 frames ahead (`COOP_BODY_ROLLBACK` when *Rollback netcode* is on, `COOP_BODY_LIVE` when off, D65 `predict.ts` as fallback during non-simulatable poses/doors), with 5/8 visual ease-out up to 4 blocks (#11).
  5. `COOP_EXT_H_FREE` (`patches/mgba.patch`, `COOP_EXT_VERSION = 5`) suspends GBA cycle/event charging (capped at 500k cycles) during partner-body simulation and rollback re-runs so Kraid boss fight timing and slowdowns are untouched.
- **Measured:** bit-exact 0 sub-pixel / 0 pose-mismatch locally (#10); 2.4–4.2× lower drawn error than D65 across `country`, `playtest`, `transatlantic`, `wifi`, and 100/200/300 ms RTT + 2% burst loss with 0 drift snaps and smoother max per-frame steps (#11).

**D69: Zero Suit section & Chozodia co-op rules** (agent-default, 2026-12-07; #16, [design](design/zero-suit.md))
- **Shared ship-wide stealth alarm:** While both players are in Chozodia (`AREA_CHOZODIA`), either tripping a security laser, searchlight, or pirate alert activates `gAlarmTimer` in both games (carried in `CoopSamus.alarmHalf` with zero wire growth; 30-frame start floor and 60-frame refresh hysteresis prevent latency ping-pong). Security gates close, lasers drop, pirates alert, and save/map stations pause together, and clear together when the 8-second timer expires. Reversible to same-room-only or local-only if playtesting prefers.
- **Chozodia cutscenes together:** `CUTSCENE_BEFORE_RUINS_TEST` joins `ON_THE_WAY` (both see the Chozo mural on entering Room 42) and `CUTSCENE_GETTING_FULLY_POWERED` joins `IN_ROOM` (both regain control together after getting the Fully Powered Suit).
- **Pending abilities & cross-suit warp guard:** `CoopGrantAbilities` buffers partner abilities while `SUIT_SUITLESS` and applies them automatically as soon as the suit returns; L-warp (`world.c` `Reachable`) refuses crossing between `SUIT_SUITLESS` and suited states to prevent sequence-break softlocks.

**D70: Special boss handling verified across every MZM boss (#15)** (agent-default, 2026-12-07; `harness/tests/bosses_all.ts`)
- **Mother Brain (two bugs caught and fixed):**
  1. `MOTHER_BRAIN_PART_EYE` spawns with `health == 0` while inside her glass and wakes up to full HP once the glass shatters. When the guest broke the glass 1 frame ahead of the authority's snapshot, `ApplySnapshot` treated the authority's `a->health == 0` as a boss death and called `DieHere()` on the guest's eye, setting `SP_DESTROYED` so the guest's first shot sent `COOP_HIT_KILLED` and one-shotted Mother Brain. Fixed in `module/enemies.c` by requiring `SP_DESTROYED` (not `health == 0`) to trigger `DieHere`.
  2. `PSPRITE_MOTHER_BRAIN` (primary) is always `SP_IMMUNE_TO_PROJECTILES` (only secondary glass and eye take hits) and drops its own `health` from full to `1` on entering `MOTHER_BRAIN_POSE_DYING`. The guest's `ReportHits` reported that self-write as a fatal hit, causing `CoopApplyBossHit` -> `ProjectileDealDamage` to overwrite `pose` to `SPRITE_POSE_DESTROYED` (`0x62`, unhandled by `MotherBrain()`), freezing Mother Brain permanently before the Zebes escape could start. Fixed by ignoring primary `PSPRITE_MOTHER_BRAIN` in both `ReportHits` and `CoopApplyBossHit`.
  3. Note: guest eye hits use ISFT 2 (not 0x10), so only the authority's hits advance Mother Brain's eye-closing damage threshold; guest damage still subtracts from eye HP and kills normally.
- **Other bosses audited (`bosses_all.ts`, `bosses.ts`, `late_bosses.ts`, `ruins_test.ts`):** Kraid (#6 body palette, #8 dead-room BG2 hide), Deorem 1st & 2nd (HP scale view), Acid Worm (acid surface offset), Imago Cocoon (all 6 vines -> floor fall), Imago (kill -> Super Missile -> unlock), Ridley (mid-fight room blocks), Ruins Test (D62), Mecha Ridley (cover -> core -> 15s death -> Chozodia escape). Every boss is now tested to completion in two real linked games.

**D71: Partner's sounds via VBlank queue capture + distance attenuation (#22)** (agent-default, 2026-12-07; [design](design/partner-sounds.md))
- **Why:** Running sound capture on `partner_body.c` would miss shots, bomb explosions, pickups, and damage and risk rollback double-triggers. Capturing whitelisted one-shot Samus/weapon/pickup SFX from `gSoundQueue[2..8]` inside `CoopVBlank()` (right before `CoopSoundsPlay()`) captures 100% of real Samus sounds with zero echo, zero rollback double-trigger, and zero clobbering of local sounds on the same track.
- **Defaults:** Enabled by default (*Your settings → Sound → Partner's sounds*, auto-suppressed on couch when *Couch sound* is *Both*); audible up to 400 px away in the same room at 3 distance volume tiers (`0x2C`, `0x20`, `0x14` out of MZM's `0x40`); footsteps, low-health beeps, music, enemy SFX, and continuous loops excluded. `COOP_VERSION = 27`, `PROTOCOL = 14`.


## D72: Randomizer settings — runtime logic predicates, starting items in `CoopRandoTable`, and `HELO.randoSettings` (#28, `agent-default`)
- **Decision:** Keep one `web/src/rando/logic.json` with `{ "t": "opt", "name": "logic"|"ibj"|"walljumps"|"hazards", "min": n }` runtime predicates exported by `tools/rando/export_logic.py`; encode starting items (`startBeams`, `startSuit`) into `CoopRandoTable` version 2 so `CoopRandoFrame()` activates them on frame 1 of `GM_INGAME` while preserving split-pool bijection (already-owned starting items fill leftover ability slots and spawn collected); bump `RANDO_VERSION = 2` with the canonical settings tag in the RNG key; send `randoSettings` alongside `rando` in `HELO` (validated strictly in `parseReliable`) and treat differing settings on the same seed name as a seed switch in `handshake()`.
- **Options considered:** Exporting 36 static `logic-*.json` bundles vs runtime `opt` predicates; host-side mailbox injection of starting items vs ROM-table activation in `module/rando.c`.
- **Why:** Runtime `opt` predicates keep `logic.json` compact (140 KB) while supporting all 144 combinations (720/720 verified beatable). ROM-table starting items work identically in solo, couch, and online without host-timing races, respect Status Screen toggles (since `beamBombs`/`suitMisc` are monotonic in MZM), and keep 100% completion reachable.
- **Defaults (`agent-default`):** 5 settings exposed: Logic (`Simple` / **`Normal`** / `Advanced`), Bomb jumps IBJ (`Off` / **`Vertical`** / `Full`), Wall jumps (`Off` / **`On`**), Hazard runs (**`Off`** / `Normal`), Starting items (**`None`** / `Morph Ball` / `Morph + Bombs` / `Power Grip`). Non-default settings append a canonical tag to IndexedDB save keys while default settings preserve existing `:rando:<seed>` keys.


## D73: World settings per save, Couch Join, auto-skip boot, and dynamic pixel button prompts (#42, approved by Tucker)
- **Decision:** Rename *Adventure settings* → **World settings** (stored per `WorldSave` in IndexedDB with zero-loss migration of legacy `sram:*` keys) and *Your settings* → **Settings**. Trim the main menu to 7 items (*Host online*, *Join online*, *Couch co-op*, *Play solo*, *Settings*, *Help*, *Change ROM*). Randomizer is chosen once when creating a New World; `.sav` Import/Export/Spoiler/Delete live inside Select World. All play modes show World settings (read-only for Joiners, pre-filled from the save for Host/Couch/Solo) and auto-skip MZM's title screen, File Select (always picking MZM's Normal on new files), and opening cutscene via `bootToGameplay()`. Couch co-op uses an interactive P1/P2 join screen (Confirm joins, Cancel un-joins). Menus render code-drawn pixel button prompts detecting PlayStation, Nintendo (Switch OS right-`A` confirm / bottom-`B` cancel), Xbox (default fallback), and keyboard keycaps live, including tab-switch headers.
- **Why:** Aligns the UI with the real co-op data model (host-owned World settings scoped to a save), eliminates redundant menu friction, and makes controller/keyboard navigation self-evident to new players.


## D74: Scrap World settings presets framework (Tucker, 2026-12-08)
- **Decision:** Remove the entire World settings presets concept (`Presets` tab, `BUILT_IN_PRESETS`, custom saved presets, and `MZC1-*` preset codes). World settings now open directly onto two clean tabs (`Co-op` and `Challenge`) with a `Confirm`/`Continue` row at the top and a `Reset to defaults` row at the bottom.
- **Why:** SOTN Co-op's presets represented distinct modded ROM builds; in Zero Mission Co-op, World settings are already direct toggles plus a Difficulty selector scoped to each save, so a separate presets/codes layer was pure UI bloat.


## D75: Back up every world in one file (asked for by Tucker; details `agent-default`, 2026-12-22)
- **Decision:** *Settings -> Saves* downloads every world as one JSON file and restores it. Worlds with different progress here ask once: *Keep mine* (first), *Use backup's*, or *Cancel*. The page also asks the browser for persistent storage.
- **Options considered:** a `.sav` for each world (exists, but drops World settings, the randomizer seed and couch player 2's save); restoring as copies (no loss, but leaves a joiner two worlds for one host's); reminders to back up (nagging, so only the last backup's age is shown).
- **Why:** saves live only in the browser, and a randomizer world couldn't be brought back from its `.sav`.


## D76: Room codes meet on our own relay, not ntfy.sh (#52, `agent-default`, 2026-12-28)
- **Decision:** Signalling (D11) moves from ntfy.sh to `tools/signal-relay/`: a Cloudflare Worker with a Durable Object per room topic that passes each WebSocket message to the others in the room, storing nothing. Same topic hash, same offer/answer messages, same timeouts. Its address is `MZM_SIGNAL_RELAY` at build time, defaulting to `wss://mzm-coop-signal.mzm-coop.workers.dev` (the account that runs the report relay). Pages only from the Pages origin (and localhost, for the smoke).
- **Options considered:** publishing to ntfy.sh by a no-cors GET (still refused: ntfy keys on `Sec-Fetch-Site: cross-site`, which a page can't drop, and it's their abuse policy, so not to be worked around); the report relay forwarding to ntfy server-side (the same circumvention); another public broker (PeerJS cloud, public MQTT: a third party again, with its own limits); our relay (free tier, ~60 lines, live-only like ntfy was).
- **Why:** since 16 Dec 2026 ntfy.sh answers every publish from a web page with 403 40399, so Join online never connected on the live site.

## D77: Built-in co-op rules show as "Always on", not SOON (#56, `agent-default`, 2026-12-29)
- **Decision:** *Share the map* and *Share the world* stay as rows in World settings, valued **Always on**, readable but not adjustable (no SOON tag, no arrows), with "Always on in co-op: it isn't a switch yet." in their help. A setting is marked `always: true` in `web/src/settings.ts`; `web/src/ui/setting_row.ts` draws it.
- **Options considered:** hide the rows until their toggles exist (hides two of co-op's main features from a new player); make them real switches (work in the module and the world sync, and a game-feel call); keep them SOON (reads as missing features).
- **Why:** the rows say what's true, and they still tell a new player what co-op shares. Making either a real switch later is a one-line change to its definition plus the feature. (D76 is taken by the relay, PR #53.)

## D78: A shared item vanishes from the partner's room at once (#49, `agent-default`, 2026-12-29)
- **Decision:** When the partner takes an ability while you're in its room, the item's sprite is sent to the game's own "taken" pose the frame the ability arrives; with no banner holding your game, it's gone the next frame. No banner, sound or flash in your game.
- **Options considered:** vanish at once (chosen); flash it for a while first (needs our own timer, as the game's flash lasts only as long as a banner holds the game); leave it until you re-enter the room (the bug).
- **Why:** it's the game's own removal path, one hook point (`rando.c`'s wrapper, which already sees the randomizer's projected item), and the partner's banner and the page's toast already say what happened.

## D79: A tank's presence never travels with a room's blocks (#67, `agent-default`, 2026-12-30)
- **Decision:** a partner's block that would remove a tank from your room, or put one back, is ignored, whatever *Share tanks* says. With sharing on, the tank leaves as the shared item arrives (`progress.c`). A hidden tank shot open is still open for both.
- **Options considered:** always each game's own (chosen); only while *Share tanks* is off (a tank found before the rule was turned on would vanish from the partner's room without counting for them); the sender leaving tanks out (an older partner would still send them).
- **Why:** the item list says who has a tank, so the room can't disagree with it. The same bug also put a taken tank back, to be taken twice.
- **Unchanged:** turning *Share tanks* on mid-game shares earlier finds at the next link; until then they can still be found.

## D79: The mod's bookkeeping costs the game no time in boss fights (#66, `agent-default`, 2026-12-30)
- **Decision:** Use D68's free-cycles window (`CoopFreeBegin`/`CoopFreeEnd`, `module/ext.h`) for the module's own per-frame work: finding and aiming each boss part's and enemy's AI, presence, comparing shared sprites, matching sounds, and drawing the partner. The game's own code, the AIs included, is still charged in full.
- **Options considered:** faster code only (a lookup table for the AIs, one Samus swap a frame): the copies and scans still cost something in rooms with no time to spare, and one swap a frame would show the game's other code the wrong Samus.
- **Why:** measured at Deorem, the mod added 16-26% of a frame (while the boss aims at the partner, over two thirds of that was work repeated for each of its twenty parts), and the game had less than that to spare: about a third of frames lagged (Ridley's fight too). Now a frame or two in 900, against retail's none or one.
- **Effect:** these fights run at the game's own speed, so faster than co-op players have seen them. To undo: make the two helpers do nothing.

## D80: The partner's icon keeps its own blink on another area's map (#68, `agent-default`, 2026-12-30)
- **Decision:** with another area's map open, the partner's icon there shows 30 frames and hides 36, as on your own area's map, starting shown as the map changes. On your own area's map it's still opposite to yours.
- **Options considered:** its own count in the same rhythm (chosen); always shown (reads as part of the map); running the game's stopped animation ourselves (writes the pause screen's data for the same look).
- **Why:** the game doesn't run your icon's animation there, so timing theirs by it left it always on or always off.

## D80: An enemy that changes its id is the same enemy, and locked rooms unlock by their event (#64, #65, `agent-default`, 2026-12-30)
- **Decision:** `PSPRITE_FROZEN_METROID` is shared, and `enemies.c` compares sprites by `LivingId`, so a Metroid freezing or thawing, or a waiting pirate joining the hunt, stays one enemy. A guest's killed enemy stays dead until the authority has the kill, and its drop can't be picked up until then (one round trip). A room that locks until its enemies are dead unlocks as soon as its event is set, by a table of the ten rooms in `module/locked_rooms.c`.
- **Options considered:** for health, only adding the id to the list (still rescales, and drops hits as the id changes) or marking every slot scaled for good (a new enemy in a reused slot would go unscaled). For doors, replaying the death in the guest's game as bosses do (misses a player who never had the enemy), or sending the partner's door state (a protocol change).
- **Why:** the event already reaches both games, so the doors need nothing new on the wire.


## D81: Each game speaks for its own Samus in a Metroid's hold, and either screen wakes an enemy (#73, #74, `agent-default`, 2026-12-30)
- **Decision:** A Metroid holds whoever touches it, in that player's own game first; a guest reports the hold and its end like a hit. One Metroid can hold each player at once. It lets go if the one it holds falls or leaves. In the authority's game, the partner's screen counts for enemies that wait to be on screen, only at the step that waits. A guest keeps its own on-screen bits.
- **Options considered:** sending the guest's bombs to the authority to test there (late, and the presence doesn't say which shots are bombs); working out the guest's touch in the authority's game (misses what the guest sees on a slow connection); counting the partner's screen for every enemy and step (the authority would hear enemies it can't see).
- **Why:** shared enemies already work this way: the player's own game decides what touches them, the authority runs the enemy.
- **Changes the feel:** a guest away from the authority can now be hurt by enemies that used to pass through them.
