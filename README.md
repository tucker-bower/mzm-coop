# Zero Mission Co-op

*Two hunters. One planet.*

A browser-based co-op mod for *Metroid: Zero Mission*, for online and couch play. Each of you explores Zebes on your own screen. Every upgrade either of you finds powers up both of you: suits, beams, missiles, energy tanks and the map. When you share a room you run, gun and fight bosses side by side, and you can warp to your partner from the map at any time. Randomized seeds work too.

**Play: [tucker-bower.github.io/mzm-coop](https://tucker-bower.github.io/mzm-coop/).** Drop in your copy of the game, then host and send your partner the join link. There's nothing to install, no account and no server to set up.

> **Status: early prototype (M0, M1, most of M2, start of M4).** Drop your ROM in the page, then play solo, on the couch, or online with a join link. You see your partner's Samus when you share a room, upgrades and tanks are shared, and you fight the same enemies. Not yet played by hand. Where each part stands: [docs/ROADMAP.md](docs/ROADMAP.md); building it: [DEVELOPER_GUIDE.md](DEVELOPER_GUIDE.md). [*Fusion*](#next-metroid-fusion) is the planned next game.

### AI usage disclaimer
AI writes this code, as it did for [SOTN Co-op](https://github.com/tucker-bower/sotn-coop). A human designs it, makes the architecture and game-feel decisions, and playtests it. All source is public, and the prior work it builds on is credited below.

---

## What it will be like to play

1. Open the page in a desktop browser. Phones come later, with touch controls or a controller.
2. Drop your `.gba` on the page, or choose the file. The page checks which version it is. It never uploads it; your ROM stays on your device.
3. **Host** online and send your friend the join link it copies for you. They open it and they're in (the first time, they drop in their own ROM). Or read them the six-character room code to type under **Join**. For **couch co-op**, plug in two controllers and choose **Couch** instead.
4. Play. Your partner appears in your game as a second Samus, with a suit colour of their own.

You need your own copy of the game: *Metroid: Zero Mission* (USA), SHA-1 `5de8536afe1f0078ee6fe1089f890e8c7aa0a6e8`. We can't give you the game, and we never distribute game data. Randomizers start from the same USA ROM, so the one file covers both.

## Why Zero Mission
We looked for a game whose community has no co-op yet, that would be fun with two, and that has the foundations we need. The full comparison is in `docs/research.md` once the repo is set up.
- **Nobody has built this yet.** The only co-op for it is a BizHawk Lua script that shares inventory, health and ammo, splitting item locations between players. You can't see each other, fight together or play without installing an emulator and a script. *A Link to the Past*, *Super Metroid* and *Link's Awakening* already have real co-op mods, so our effort counts for more here.
- **It's made for running and gunning together.** It's an action game built on exploring for upgrades, the same genre as *Symphony of the Night*, so SOTN Co-op's proven design carries over almost as it is: explore independently, power each other up and fight bosses together.
- **The decompilation is essentially done.** [metroidret/mzm](https://github.com/metroidret/mzm) has decompiled 2,718 of 2,721 functions (99.89%) and builds a matching ROM, under the MIT licence. That gives us what sotn-decomp gave SOTN Co-op: named symbols, struct layouts and the game's own headers to compile our code against.
- **The randomizer scene is active:** the classic [MZMR](https://github.com/biosp4rk/mzmr), [Randovania](https://randovania.org) (through [mars-patcher](https://github.com/MetroidAdvRandomizerSystem/mars-patcher-py)) and an [Archipelago mod](https://github.com/lilDavid/MZM-Archipelago).
- **Fusion comes next,** with an engine from the same lineage and a decompilation of its own at 88%.

## Features (the goals)

**A shared Zebes**
- **Explore independently.** Each of you has your own screen and room, and you can see where your partner is on the map.
- **Power each other up, live.** When either of you gets an item, both of you have it within a moment. That covers every suit, beam, missile type, bomb and movement upgrade, and every tank (energy, missile, super missile, power bomb). It includes the unknown items, which come alive for both of you together.
- **The world is shared:** the explored map, opened hatches, destroyed blocks that stay destroyed, bosses beaten, statue hints and story events are the same in both games.
- **What stays your own:** your current energy and ammo, and where you are. Picking up a tank still refills the one who found it, and the other player gets its capacity.
- **Shared saves.** Saving at a save station saves both games, and fills you both up (an adventure setting). Either of you can pick up the adventure later, host it or play it solo.

**Fight together**
- **Your partner is a real second Samus in your game.** On the same screen you see them run, jump, shinespark and shoot, and their shots hit your enemies.
- **The same enemies.** In a shared room, both of you fight the same enemies, and either of you can be their target.
- **Bosses together.** When one of you enters a boss arena, the other is brought in. Kraid, Ridley, Mother Brain and the rest get more health with a partner (an adventure setting).
- **Escapes together.** Timed escapes run one shared timer, and the escape succeeds only when you both make it out.
- **Warp to your partner.** Open the map and press L to go to your partner's side.
- **Falling in battle.** If you die while your partner is alive, you're revived at their side once any boss fight is over. If you both die, you continue from your last save.

**Your way**
- **Online:** share a room code and play, with no account and no server.
- **Couch:** two controllers in one browser tab, side by side or stacked.
- **Randomizer built in:** drop in a randomized ROM, and co-op layers onto it. Both players need the same seed, and the lobby compares the two to check.
- **Adventure settings:** every change we make to the game is a setting with a sensible default: a Difficulty (Easy to Nightmare, or Custom: enemy health, damage taken, boss aggro), revives, save refills, PvP (off by default).
- **Bug reports:** a key that sends us what happened.

## Design philosophy
These are carried over from SOTN Co-op, where they've held up through hundreds of PRs and real playtests.

1. **Jump in fast.** Getting from "I have the ROM" to playing with a friend should take under a minute. Every screen we add has to earn its place.
2. **Each player runs their own copy of the game, and the copies are kept in sync.** The engine was built for one Samus, one camera and one room in video memory. We leave it as it is and do the work in the syncing.
3. **It should feel like the game was made for two.** That means the partner on screen, shared enemies, bosses together and revives. Shared inventory on its own isn't the goal.
4. **Independent, but never far apart.** You can always go your own way, and the warp brings you back together in seconds.
5. **Vanilla by default, every change a setting.** The game should play the way you remember. Co-op changes are adventure settings, and their defaults are chosen for fun.
6. **No game data, ever.** We ship a patch of only our own code. It's applied in your browser to the ROM you bring, and a test proves the patch carries no retail bytes.
7. **No servers of ours.** The site is static. Room codes meet through a free public relay, and play goes directly between players.
8. **Randomizer first, not later.** Every co-op feature is tested on randomized seeds as well as vanilla.

## How it works

```
 Player A's browser tab                                   Player B's browser tab
 ┌──────────────────────────────┐                        ┌──────────────────────────────┐
 │ GBA core (WebAssembly)       │                        │ GBA core (WebAssembly)       │
 │   Zero Mission + co-op patch │                        │   Zero Mission + co-op patch │
 │   co-op module ⇄ mailbox     │                        │   mailbox ⇄ co-op module     │
 │              ⇅               │                        │              ⇅               │
 │ host (TypeScript), between   │ ⇄ WebRTC data channel ⇄│ host (TypeScript)            │
 │ frames: reads/writes mailbox │                        │                              │
 └──────────────────────────────┘                        └──────────────────────────────┘
              room codes meet through a public relay (ntfy.sh), then play is direct
```

This is SOTN Co-op's architecture, moved into the browser. A small **co-op module** inside each game reports what happens and applies what the partner did. A **host** next to each game carries that between them. The game never touches the network, and the host never touches game state outside the mailbox.

### The co-op module, built on the decompilation
- **Written in C, compiled against the decompilation's headers,** with its toolchain. It's the same pattern as SOTN Co-op's module on sotn-decomp: our code uses the game's own structs and functions by name.
- **It runs from ROM space the game doesn't use.** A GBA cartridge can address 32 MB, and Zero Mission uses 8 MB. Our code goes high in the unused space, clear of where randomizers put theirs.
- **Hooks are size-neutral.** Each one redirects an existing call to a module function with the same signature, which does its work and then calls the original. No retail code moves, as SOTN Co-op's D33 requires.
- **What it does inside the frame:**
  - It draws the partner's Samus after the game draws its own sprites, with her graphics in object video memory.
  - It runs the partner's body with the partner's buttons, as SOTN Co-op's M13 does, so the partner's shots really hit.
  - It applies events at safe moments, never mid-transition or mid-cutscene.
  - It reports what happened this frame.
- **The mailbox** is a fixed struct holding presence, event rings in both directions and room snapshots. Its layout is written once in C and once in TypeScript, and a test checks that the two agree.

### The emulator core
- **mGBA, compiled to WebAssembly** (MPL-2.0). It's the most accurate actively maintained GBA emulator, and [an existing WebAssembly build](https://github.com/thenick775/mgba) already runs in browsers (gbajs3).
- **Our own pinned build plus a small patch,** so the page and the tests run the exact same core. Like SOTN Co-op's SwanStation build, it's driven through one thin adapter with four operations: run a frame, read and write memory, set the pad, and save or load a state.
- **The core can give us room the GBA doesn't have,** as our SwanStation build gave SOTN Co-op 16 MB of RAM and extra video memory banks. The candidates are a separate memory region for the mailbox and a second bank of object video memory for the partner's graphics. That's decided in M0, once we know how full the game's own memory is.
- **Two cores in one tab, for the couch.** An Emscripten module can be loaded twice, so couch co-op needs no worker processes.
- **Determinism is a rule.** Each game is deterministic on its own. Anything timing-dependent, like the jitter buffer, lives in the host.

### Syncing progress
- **As events, not by diffing state.** A diff can't tell "my partner found a missile tank" from "I fired a missile". Finds are add-on-find events, so each player gets their own copy of each upgrade. Set-only flags (the map, events, beaten bosses, broken blocks) merge as a union and converge in any order.
- **Live refresh.** When your partner breaks a block or opens a hatch in the room you're standing in, it happens on your screen too, not just the next time you enter the room.
- **Shared rooms**, as in SOTN Co-op's M4: the first player into a room is its authority and runs its enemies. The other game mirrors the authority's sprite slots, which is valid because both run the same ROM. The other game's hits and pickups go back to the authority as events.

### Online
- **WebRTC data channels:** an unreliable channel for presence (60 times a second) and the partner's buttons, and a reliable, ordered one for events.
- **Room codes** meet on [ntfy.sh](https://ntfy.sh), as in SOTN Co-op, so we run no signalling server. Public STUN servers handle NAT traversal. There's no relay of ours. When a direct connection can't be made, the lobby says why and what to try. We'll add an optional relay only if real players need one.
- **The wire protocol** follows SOTN Co-op's: `HELO` (versions, the ROM's hash, the room token), `PRES` (presence), `EVTS`/`ACK` (reliable events) and `SNPC` (room snapshots, compressed and kept under the MTU). It will be documented well enough to write another client from.
- **Rollback for the partner's body,** as SOTN Co-op does (D226). The body runs on a guess of the partner's buttons and corrects itself when the real ones arrive, so a fast-moving Samus is shown where she is now.

### Saves
Adventures are kept in the browser (IndexedDB), written as soon as you save, with nothing to manage. **Your saves**, on the main menu, downloads any of them as a `.sav` file (which other emulators read too) or loads one in. A **joint save** holds both games' saves, so either partner can continue, host or play solo.

### Testing
Co-op features count as working only when a test proves it, using two real games:
- **A headless harness in Node** runs the same WebAssembly core with the frames stepped, two games in one process with a simulated network, and asserts on RAM by symbol name from the decompilation's map. For example: "A picks up the Varia Suit, and B has it within N frames."
- **Fixtures** are savestates made by script from the player's own ROM. They're never committed.
- **One runner**, with categories and a small gate for PRs. Tests stay only while they catch things, as SOTN Co-op learned (D212).
- **Browser checks** (Playwright) drive the real page: dropping the ROM, the lobby, two tabs connecting.
- **Every co-op test runs on a pinned set of randomizer seeds as well as vanilla.**

## Randomizer compatibility
This is built in from the start (design principle 8).
- **Supported first:** [MZMR](https://github.com/biosp4rk/mzmr), the established Zero Mission randomizer. Randovania's Zero Mission support (through mars-patcher, still in progress) and the Archipelago mod come next, as they mature.
- **How it layers:** randomizers change item placements and some code. Our patch is a separate layer, so the page makes the co-op ROM as a three-way merge of the retail ROM, the randomized ROM and our patch, as SOTN Co-op does (`patcher/layer.py`). Where a randomizer hooks the same code we do, we chain to its hook instead of replacing it.
- **Same seed:** `HELO` compares the ROM's hash, so partners must be on the same seed.
- **A find is "this item", not "this location".** A randomized location holds whatever the seed put there, so your partner gets the item itself, and the location is marked collected in both games.
- **Not in scope:** multiworld (each player on a different seed, trading items). Archipelago and Randovania already do that. We're the "same world, together on screen" mode.

## Roadmap
Milestones in the order we'll build them. Each gets a one-page design with testable acceptance criteria before the code, as in SOTN Co-op.

| # | Milestone | Done when |
|---|---|---|
| M0 | **Core, page and toolchain.** mGBA to WebAssembly, drop a ROM on the page, play with keyboard or gamepad, save and load states. Build the decompilation to match retail, and inject a "hello" module through one hook. Headless harness in Node | The game plays in a browser; the module runs in it; a determinism test passes |
| M1 | **Link and presence.** Two games in one tab (couch), and online with room codes. See your partner's Samus on screen and on the map | Two games show each other in the same room, online and couch, in tests and by hand |
| M2 | **Shared progression, live.** Upgrades, tanks, the map, events, bosses beaten, blocks and hatches | "A finds it, and B has it within N frames" for each kind, on vanilla and a randomizer seed |
| M3 | **Warp, revives, joint saves** | Warp to the partner from the map; die and respawn beside them; save, reload, swap who hosts |
| M4 | **Shared rooms:** the same enemies, fight together | One enemy, killed once, gone in both games |
| M5 | **The partner as a real second Samus:** her shots hit, with rollback online | The partner's missile kills the enemy in both games |
| M6 | **Bosses, escapes and the story together**, including the Zero Suit section | Every boss is beatable together; both escape together; no soft locks |
| M7 | **Release 1.0:** a static site, playtested start to finish, randomizer presets covered | A full playthrough by two people, online |
| Later | Phones (touch or controller), up to 4 players, PvP | — |

**The first prototype is M0 and M1, and M2 if there's time.** The goal is to load the game in a browser, connect two games, see each other, and share the first upgrades.

## Next: Metroid Fusion
Fusion is the planned next game. Its engine comes from the same lineage, and [metroidret/mf](https://github.com/metroidret/mf) is decompiled to 88%. Its randomizer, Randovania with mars-patcher, is mature. The link, page, harness and much of the module should carry over. A BizHawk script for Fusion already shares items and shows players roughly, so the bar there is a little higher.

## How we work
The same as SOTN Co-op, and we'll port its `AGENTS.md`:
- **Tucker** owns architecture, design, scope and game feel, and approves designs and PRs. **The agent** owns implementation, testing and evidence, and works autonomously for long stretches.
- **Every piece of work is a GitHub issue.** Bigger work gets a one-page design with options, a recommendation and acceptance criteria. Reversible decisions get a sensible default, recorded in `docs/DECISION_LOG.md`; expensive ones wait for Tucker, batched.
- **Each fact has one home:** `docs/TECHNICAL_SUMMARY.md` (how it works), `docs/DECISION_LOG.md` (why), `docs/research.md` (what we learned about the game and tools), `docs/design/`, and the wire protocol's own doc. Every folder has a README.
- **Evidence over claims.** "Works" means a test passes, with a clip or screenshot for anything visual, and reading RAM preferred over reading screenshots.
- **Never commit game data:** ROMs, savestates or anything extracted from them. Machine-specific setup goes in a git-ignored `LOCAL.md`.
- **Minimize upstream diffs.** Our code lives in this repo. Changes to the decompilation and mGBA go in `patches/`, as small, well-commented hooks.
- **Languages:** TypeScript for the page, the host and the harness; C for the module; Python for one-off tooling, where practical.

## Prior work we're studying
- **[metroidret/mzm](https://github.com/metroidret/mzm)** and **[mf](https://github.com/metroidret/mf)**: the decompilations our module is built on (MIT).
- **[bizhawk-co-op](https://github.com/milesthenerd/bizhawk-co-op-metroid-fusion)**: a Lua script that shares inventory, health and ammo for Zero Mission, and in Fusion shows other players and roughly syncs enemy health. The prior art for what players have wanted from Metroid co-op.
- **[MZMR](https://github.com/biosp4rk/mzmr)**, **[Randovania](https://randovania.org)**, **[mars-patcher](https://github.com/MetroidAdvRandomizerSystem/mars-patcher-py)** and **[MZM-Archipelago](https://github.com/lilDavid/MZM-Archipelago)**: the randomizers we layer onto.
- **[mGBA](https://github.com/mgba-emu/mgba)** by endrift, and **[thenick775's WebAssembly build](https://github.com/thenick775/mgba)**, used by gbajs3.
- **[ALttPO / o2](https://github.com/alttpo/o2)**: years of online play in *A Link to the Past* and *Super Metroid*. The best reference there is for drawing a remote player into a game's own sprites and syncing world state.
- **[SOTN Co-op](https://github.com/tucker-bower/sotn-coop)**: our own previous project, where every principle above was tested.
- **[sm64coopdx](https://github.com/coop-deluxe/sm64coopdx)**, **Ocarina of Time Online** and **[Slippi](https://slippi.gg)**: the bar for co-op that feels native, and for connecting with a code.

## Open questions for Tucker
These are the decisions that are expensive to reverse or that change game feel. Each has a default the prototype will use unless you say otherwise.

1. **The ROM:** there's no *Zero Mission* ROM on this machine yet. The prototype needs the USA version (SHA-1 above), in Downloads like the last one. *Without it, nothing past M0's page shell can run.*
2. **Energy and ammo:** the BizHawk script shares them as one pool. *Default: each player's own,* as in SOTN Co-op. Each of you has your own fight to manage, and a pool drains when one player is careless. Capacity is shared, so tanks still help both.
3. **Enemy and boss health with a partner:** *Default: 200%, SOTN Co-op's default.* Two Samuses with full beams shred normal enemies. It's an adventure setting.
4. **The Zero Suit section:** after the crash on Chozodia, the story strips Samus of her suit. *Default: it happens to both of you,* and you sneak through together.
5. **Browser only:** *Default: yes,* desktop browsers first and phones later. There's no installer, unlike SOTN Co-op.
6. **Licence:** *Default: AGPL-3.0, like SOTN Co-op.* mGBA (MPL-2.0) and the decompilation (MIT) are both compatible with it.

## Credits and licence
*Metroid* and *Metroid: Zero Mission* are trademarks of Nintendo. This project is not affiliated with Nintendo. Buy the game.

Licence to be confirmed (see the [open questions](#open-questions-for-tucker)). No game data is in this repository, and none will ever be in a release.
