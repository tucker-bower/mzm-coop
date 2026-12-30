# Shared enemies (M4)

**Problem.** Each game runs its own copy of a room's enemies. Two players in one room fight different enemies: you're hit by enemies you can't see, and your shots pass through the ones you can (Tucker's couch playtest, 2026-12-05).

## Options

1. **Lockstep both games.** Both games run the same inputs, so they stay identical. Ruled out: the two Samuses are different players, so the games diverge from the first frame.
2. **Per-sprite ownership.** Each enemy is run by whichever player is nearer, and owners trade state. This is the best feel when players are far apart in a big room. Its costs: ownership handoffs, two sources of truth in one room, and parents and children (hives, spawners) split between owners.
3. **Room authority (recommended).** One player's game runs the room's enemies. The other's game shows them: it takes the authority's sprite state each frame, runs its own frame on top (as prediction), and sends back what its own Samus did to them (hits, kills, freezes, drops taken). The authority applies those with the game's own damage code. One source of truth per room; the guest's own collisions (being hurt, standing on a frozen enemy) still run in its own game.

## Design (option 3)

- **Who.** The player who has been in the room longer is its authority. Ties go to the senior player (the host online, player 1 on the couch). The senior decides and sends the verdict with its presence, and the junior follows it. The verdict holds until one of them leaves. When the authority leaves, the guest becomes the room's authority, alone, with the enemies where they are.
- **Which sprites.** Shared: a list of regular enemies and item drops, plus any secondary sprite (a projectile, a part) whose parent is shared. Everything else stays each player's own: chozo statues, items, save and map stations, elevators, ziplines, banners, gates, bosses (M6) and event sprites. The list lives in `module/module.h` (`COOP_SHARED_LIST`). Since D57 it includes Tourian's Metroids, cannons and Rinkas, Chozodia's waiting pirates and the eye doors (Gadoras), and since D58 the Imago larvae and tangle vines, whose parts move by `gSubSpriteData`: in their rooms the snapshot carries it as in a boss fight. Since D64, the black pirates (Chozodia, after the Ruins Test).
- **Authority to guest.** After each frame the authority's host sends its 24 sprite slots: a `SNAP` fast message with the existing slots, the area, the room and the spriteset. The guest's host writes the newest snapshot into the mailbox, and the guest's module applies it at the start of the next frame, but only in the same room with the same spriteset. Shared slots take the authority's state, and shared slots that are missing from the snapshot are cleared. The guest keeps its own fields (`standingOnSprite`, `ignoreSamusCollisionTimer`, the Samus collision bits), and never touches a slot holding one of its own sprites.
- **Guest to authority.** At the start of each frame, the guest's module compares each shared slot with how it left it. A health drop is a hit (damage, killed, frozen); a drop that vanished was taken. Each goes out as an event, then over the reliable channel to the authority's host. The authority's module applies it as a command, with `ProjectileDealDamage` or `ProjectileIceBeamDealDamage` and `ProjectileFreezeSprite`, if the slot still holds that sprite.
- **Prediction.** A slot the guest hit is held as the guest has it, until the authority's snapshot catches up (health at or below the guest's, or the sprite gone) or 45 frames pass. So the guest's hits show at once and don't flicker back.
- **Which Samus** (D47, `module/aim.c`). Each regular enemy (the shared list, not drops) goes for the nearer of you. The patcher points each one's AI entry at a wrapper that measures from the enemy to each Samus's feet (blocks across plus blocks up or down). When the partner is nearer by more than two blocks, the AI runs seeing the partner's Samus, as a boss's does when it goes for the partner (D41). It turns back when ours is nearer by more than two blocks, so an enemy between you doesn't flicker. The choice is kept per sprite slot. Both games make it the same way (each has the other as its partner), so the guest's own run of an enemy goes the way the authority's does. A partner who is down, dying, in another room or unlinked is nobody's target.
- **Which enemy** (D80). A slot holds the same enemy while its id stays the same, or changes between two ids of one living enemy (`LivingId`): a Metroid and a frozen one, a waiting pirate and a plain one.
- **On screen** (D81). A guest keeps its own on-screen bit for each enemy, as the game only lets sprites on screen touch Samus. Enemies that wait to be on screen before they act (`module/on_screen.c`) count either player's screen.
- **Enemy health** (setting, default 200%): scaled once per enemy when it spawns in the authority's game while a partner is linked. Bosses are left out (M6).

## Acceptance criteria

- Two linked games in one room: the guest's shared sprites match the authority's (id, position within a frame's movement), and a control game shows they would differ without the link.
- A real shot from the guest damages the authority's enemy, and a kill by the guest kills it for both, with one drop.
- An enemy the authority kills is gone for the guest.
- A Skree dives at the guest under it, with the authority at the door, in both games. With both near, it goes for the nearer, and turns only for more than two blocks. A partner who is down, dying, unlinked or in another area's room of the same number is not its target.
- The guest's own sprites (save station, chozo statue) are never overwritten.
- The authority is whoever entered the room first. When it leaves, the guest keeps the enemies as they were.
- With "Enemy health" at 200%, a linked authority's new enemies have twice the game's health. Alone, they have the game's own.

## Risks

- **Enemies near the guest, far from the authority, act as the authority's game has them.** Most enemies' AI doesn't depend on being on screen, so they still move, and they react to the nearer Samus (D47), so a Skree dives at the guest under it. Per-sprite ownership (option 2) is still the upgrade path if lag on the guest's side feels wrong in play.
- **Bandwidth.** About 56 bytes per shared slot (the module publishes which), every frame: typically 0.2 to 0.6 KB, up to 30 KB/s online. A delta encoding can come later.
- **Bosses** are not shared yet: each player fights their own (M6).
