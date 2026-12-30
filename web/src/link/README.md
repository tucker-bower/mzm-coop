# web/src/link

Everything between a running game and its partner: the mailbox, the protocol, connecting, and each shared feature's host side. The host writes only the mailbox (AGENTS.md); the module does the rest in the game.

| File | What it does |
|---|---|
| `host.ts` | `CoopHost`: runs once per frame beside each game; moves presence, events and commands between the mailbox and the partner; ping and round trip; prediction (D65) |
| `mailbox.ts` | The host's view of the mailbox (`module/coop.h`), its layout read from the module's header (D25) |
| `protocol.ts` | The wire protocol: reliable messages (HELO and the rest, checked), fast messages, and `localPair(delay)` for couch and tests ([docs/link-protocol.md](../../../docs/link-protocol.md)) |
| `rtc.ts` | Online: room codes meet on our relay (`tools/signal-relay/`, D76), then WebRTC between the browsers |
| `predict.ts` | The partner drawn where they are by now: the game's movement run on from their presence (D65; rollback is #11) |
| `playout.ts` | Adaptive jitter buffer for partner presence and enemy snapshots (80th-percentile jitter, 100 ms cap, rebase on hitch; #13) |
| `netsim.ts` | Seeded simulated internet (delay, gamma jitter, Gilbert-Elliott burst loss, spikes, reordering, outages) for tests and browser debug lag sim (#13) |
| `progress.ts` | Shared progression: items and abilities as a union (M2, D26) |
| `world.ts` | The shared world: events, scenes seen, map, hatches (D43) |
| `room_blocks.ts`, `never_reform.ts` | A shared room's blocks (a tank's presence is each game's own, D79); blocks that never reform (D42, D45) |
| `enemies.ts` | Shared enemies: room authority, snapshots and hits (M4, D29) |
| `together.ts` | Boss rooms and scenes for both (D35) |
| `revive.ts` | What a fall becomes: up beside the partner, down in a boss fight, or the Game Over (D38, D63) |
| `joint_save.ts` | Station saves for both (D39) |
| `escape.ts` | Escapes together (D46) |
| `go.ts` | L on the map: going to the partner (D40) |
