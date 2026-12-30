# module

The C that runs inside the game, built with `make` by `build.sh` against the metroidret/mzm decompilation's headers and symbols. `build.sh` also regenerates `web/src/generated/game.ts` and writes `web/public/coop.patch.json`. Both are committed: GitHub builds the site without the ROM, so it can't build them (D31). See docs/TECHNICAL_SUMMARY.md.

| File | Holds |
|---|---|
| `coop.h` | The mailbox: everything the host and module share, and the header at 0x08C00000 the host reads its layout from |
| `module.h` | What the module's files share: its RAM (`gCoopState`), prototypes, the game's door stride |
| `coop.c` | The header, the command and event rings, `CoopFrame` and `CoopVBlank` |
| `partner.c` | Drawing the partner in the extension bank; suit colours for both Samuses |
| `partner_body.c` | The partner as a real second Samus: swaps Samus state from `COOP_EXT_RAM`, runs MZM's own Samus update + read-only collisions + 32-frame rollback snapshot ring (#10, #11) |
| `ext.h`, `ext.c` | The extension bank (D49): its layout (mirroring `patches/mgba.patch`) and each vblank's drawing as commands |
| `aim.c` | Regular enemies go for the nearer Samus (D47) |
| `progress.c` | Reporting this file's items and abilities; adding the partner's (D26) |
| `shots.c` | Publishing this player's projectiles with their presence; drawing the partner's in the bank, as the game draws its own |
| `sounds.c` | Capturing whitelisted local Samus SFX in vblank and playing the partner's sounds in your room, attenuated by distance (#22, D71) |
| `bosses.c` | One boss, fought together (D36): the fight's state on the guest, aggro (the AI aimed at the partner), health rows scaled by the Difficulty (D37); Deorem's eye shown to its AI in the game's scale (D42); the Ruins Test fought together (D62); the hook list `rando.c` uses too |
| `power_bomb.c` | The partner's power bomb blast played in your game when you share a room, seen only (D54) |
| `item_taken.c` | An ability the partner took leaves your room too: its waiting sprite sent to its own "taken" pose (#49, D78) |
| `rando.c` | The randomizer's abilities (D66): around each sprite that hands one out, swaps what it gave for the seed's item from the table in the ROM, and its message banner |
| `damage.c` | Damage taken: rescales each drop in Samus's energy (D37) |
| `save.c` | Joint saves (D39): a station save reported; the partner's saved here, at their place |
| `revive.c` | Falling with a partner (D38): the death held at its end, the revive at the partner's place, boss kills shared; down in a boss fight, the game's Game Over screen until the partner wins (D63) |
| `enemies.c` | Shared enemies: taking the authority's snapshot, reporting and applying hits, enemy health |
| `latch.c` | A Metroid holding on to one of you (#73, D81): each game speaks for its own Samus, who is held, letting go, and the flag that slows her |
| `on_screen.c` | Enemies that wait to be on screen: the partner's screen counts too (#74, D81) |
| `locked_rooms.c` | Rooms that lock until their enemies are dead unlock once their event is set, whoever's game ran the last death (#65, D80) |
| `escape.c` | Escapes together (D46): the partner's escape time and state (`COOP_CMD_ESCAPE`), and the gunship and escape ship held until both are aboard |
| `broken_blocks.c` | Blocks that never reform (D45): the partner's put in this game's per-area lists the game's way (`COOP_CMD_BROKEN`), and out of the room Samus is in |
| `map_partner.c` | The partner on the pause map (D44): their map tile, worked out as the game's minimap does, and Samus's head tinted blue in the last hardware sprite |
| `shared_world.c` | The shared world (D43): the partner's events, scenes seen, explored map, hatches and map stations OR'd in (`COOP_CMD_WORLD`); the HUD minimap redrawn and this room's opened hatches made plain |
| `world.c` | `CoopWarp`: any room (or a door's), through the game's own room load, the screen dark as a door leaves it (#51), optionally playing a scene on the way (D35). Going to the partner: L on the map, onto their last spot standing (D40). A boss room's blocks set to its authority's (`COOP_CMD_BLOCK`, D42) |
| `hooks.s` | The two hook stubs and their chain slots |
| `exports.c` | Not linked: struct offsets and enum values for `generated/game.ts` |
| `sram_exports.c` | Not linked: `Sram`/`SaveFile` offsets compiled with agbcc's 32-bit struct boundary (#42) |
| `module.ld` | Where code and RAM go |
| `Makefile` | The build: `-Wall -Werror`, header dependencies tracked |
| `build.sh` | `make`, then `tools/gen_game.ts` and `tools/make_patch.ts` |
