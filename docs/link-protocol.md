# Link protocol

What two games say to each other. Version `PROTOCOL = 1` (`web/src/link/protocol.ts`). A partner on another version is refused at HELO with a message to reload.

## Channels

| Channel | WebRTC | Carries |
|---|---|---|
| reliable | negotiated id 0, `"rel"`, ordered, reliable | JSON messages, ≤16 KB each |
| fast | negotiated id 1, `"fast"`, unordered, `maxRetransmits: 0` | binary, one message per packet |

On the couch and in tests, `localPair()` gives the same interface in one page. Messages queue until `pump(link)`, once a frame.

## Reliable messages (JSON)

| `t` | Fields | When |
|---|---|---|
| `helo` | `v` protocol, `rom` SHA-1 of the co-op ROM, `name` (≤12), `suit`, `host`, `rules` (host only) | First thing, both sides. A different `rom` is refused: for a randomizer both need the same seed |
| `start` | | Host pressed Start in the lobby |
| `rules` | `rules`: changed adventure settings | Host changed settings live |
| `chat` | `text` | Reserved |
| `bye` | `reason?` | Leaving |
| `gain` | `energy, missiles, supers, pbs` (capacity added), `beams, beamsOn, suit, suitOn` (bits newly owned and newly switched on) | This player's capacity or upgrades went up by themselves (not from the partner). Sent once |
| `loc` | `area, room, type, x, y` | A new entry in this game's collected-items list |

Anything else, or anything malformed, is dropped (`parseReliable`, tested).

## Fast messages (binary, little-endian)

| Type | Byte 0 | Then |
|---|---|---|
| PRES | 1 | u32 module frame, then the raw `CoopSamus` bytes from the sender's mailbox (`samusSize` from the ROM header) |
| PING | 2 | f64 sender's `performance.now()` |
| PONG | 3 | the PING's f64, echoed |

PRES goes every frame (~250 bytes, ~15 KB/s). The receiver keeps only the newest by frame number, since the channel is unordered. A ping goes every 60 frames, and its round trip is shown with the FPS.

## Signalling

`hostRoom(code)` and `joinRoom(code)` meet on the ntfy.sh topic `mzmc` + the first 12 bytes, in hex, of SHA-256(`"mzm-coop/" + code`). The joiner posts an offer, and the host answers. ICE is gathered fully before sending (non-trickle). Joining gives up after 25 s, and a silent link after 20 s, each with a message saying what to try.

## Progression (M2, `web/src/link/progress.ts`)

`gain` is applied once and then counted as seen, so it never echoes back. Capacity is added, capped at the game's limits; current ammo and energy are only topped up with "Tanks refill: Both". Bits are ORed in, so owned-but-unknown items (Plasma, Space Jump, Gravity before the full suit) stay unknown for both. `loc` is skipped if the location is already in the list, so it's idempotent. Both wait until the receiver is in play.

Planned: `map`, `event`, `boss`, and a catch-up when a partner joins mid-game.
