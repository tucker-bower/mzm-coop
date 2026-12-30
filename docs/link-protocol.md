# Link protocol

What two games say to each other. Version `PROTOCOL = 14` (`web/src/link/protocol.ts`). A partner on another version is refused at HELO with a message to reload.

## Channels

| Channel | WebRTC | Carries |
|---|---|---|
| reliable | negotiated id 0, `"rel"`, ordered, reliable | JSON messages, ≤16 KB each |
| fast | negotiated id 1, `"fast"`, unordered, `maxRetransmits: 0` | binary, one message per packet |

On the couch and in tests, `localPair()` gives the same interface in one page. Messages queue until `pump(link)`, once a frame.

## Reliable messages (JSON)

| `t` | Fields | When |
|---|---|---|
| `helo` | `v` protocol, `rom` SHA-1 of the co-op ROM, `name` (≤12), `suit`, `host`, `rules` (host only), `rando?` (seed name, D66), `randoSettings?` (seed settings when `rando` is set, #28), `worldId?`, `worldName?` (#42) | First thing, both sides. A different `rom` is refused unless a joiner switches to the host's built-in randomizer seed and settings |
| `start` | | Host pressed Start in the lobby |
| `rules` | `rules`: changed adventure settings | Host changed settings live |
| `chat` | `text` | Reserved |
| `bye` | `reason?` | Leaving |
| `item` | `area, room, type, x, y` | A new entry in this game's collected-items list ("Share tanks") |
| `hit` | `a`: `[slot, spriteId, damage lo, damage hi, flags, area, room]` (`COOP_HIT_*` flags: killed, frozen, taken, secondary) | A guest's Samus hurt, killed, froze or picked up one of the authority's sprites (M4) |
| `pull` | `a`: `[area, door, scene]` | This player came into a boss room, or a scene started on the way into one: come too, by this door, playing the scene on the way (0: none) (D35) |
| `pulled` | `ok` | The answer: coming, or busy |
| `saved` | `a`: `[area, room]`, `bg`: the saver's 8 background-layer positions, `r`: 1 if the saver was filled | This player saved at a station: save yours there too (D39), filled first if `r` (D41) |
| `blocks?` | `a`: `[area, room]` | This player came into the partner's room as its guest: send its blocks (D42, D45) |
| `blocks` | `a`: `[area, room]`, `w`, `h`: the room in blocks, `at`: the first cell, `bg1`, `clip`: little-endian u16s from there, base64, up to 2048 cells a message | The answer: this game's background 1 and clipdata maps. The asker's game takes the blocks that differ, but not whether a tank is there (D79) |
| `cells` | `a`: `[area, room]`, `c`: `[cell, bg1, clipdata]` flattened, up to 512 cells | Cells of this room that changed in this game since the last frame, while the partner is in the room too; hatches left out outside boss rooms (D45). The receiver ignores a tank gone or back: that follows each game's own items (D79) |
| `broken` | `b`: `[area, room, x, y][]`, up to 512 | Blocks that never reform, broken in this game, that the partner may not have (D45). On a new link, all of them |
| `escape` | `l`: time left in hundredths, `s`: `COOP_ESCAPE_*` bits (running, failed, aboard the gunship, aboard the escape ship) | This game's escape: on a change, and four times a second while either player's runs (D46) |
| `world` | `w`: `[kind, word, bits][]`, up to 512: `COOP_WORLD_*`, the word, its bits as a u32 (hatches: opened) | Bits of the shared world this game has that the partner may not: events, scenes seen, the explored map, hatches, map stations (D43). On a new link, all of them |
| `abil` | `bits`: `[beams, beamsOn, suit, suitOn]`, owned and switched on | This game's abilities grew ("Share upgrades") |
| `sync` | `items`: `[area, room, type, x, y][]`, `bits` | On link: everything this game has, so a late or returning partner catches up |

Anything else, or anything malformed, is dropped (`parseReliable`, tested).

## Fast messages (binary, little-endian)

| Type | Byte 0 | Then |
|---|---|---|
| PRES | 1 | u32 sequence (the host's own, D34), u16 frames in this room, u8 enemies verdict (from the senior: 0 apart, 1 senior runs the room, 2 junior does), u8 the scene playing (`gCurrentCutscene`, D35), raw `CoopSamus` bytes (`samusSize` from the ROM header), then 8 little-endian `u16` GBA button masks (`PRES_INPT_FRAMES = 8`, newest first, 16 bytes) for partner-body rollback (D68). Its `flags` say whether a boss fight is on (`COOP_SELF_BOSS`) and whether the player is dying or has fallen (`COOP_SELF_DYING`, `COOP_SELF_FALLEN`, D38), and whether she's inside the gunship with its hatch shut (`COOP_SELF_ABOARD`: the receiver doesn't draw her, #55); its `bossEvents` are the bosses that file has killed, which the receiver sets in its own (a union, D26) |
| PING | 2 | f64 sender's `performance.now()`, u32 sender's host frame (13 bytes total, D65) |
| PONG | 3 | the PING's f64 + u32, echoed (verified against the sender's last PING) |
| SNAP | 4 | The room authority's shared sprites, every frame: u32 seq (host-owned, D34), u8 area, room, spriteset, flags, u32 slot mask, then 56 bytes per slot in the mask. Byte 8's bit 0 (`COOP_SNAP_BOSS`) adds a 96-byte boss block (`CoopBossState`: present, target Samus, the frame counters, `gBossWork`, `gSubSpriteData1` and 2, liquid offset) at the end (D36, D55, D58). The newest is kept |

PRES goes every frame (487 bytes: 9-byte header + 462-byte `CoopSamus` + 16-byte button history, ~29.2 KB/s); SNAP, from an authority with a guest, about 56 bytes per enemy (a typical room: 0.2–0.6 KB, up to ~35 KB/s). Fast messages over 2 KB are dropped. Presence and snapshots pass through an adaptive jitter buffer (`Playout`, capped at 100 ms); the 8-frame button history is ingested immediately for partner-body rollback. A ping goes every 60 frames, and its round trip is shown with the FPS.

## Signalling

`hostRoom(code)` and `joinRoom(code)` meet on the relay's room (`tools/signal-relay/`, D76; a WebSocket to `<relay>/room/<topic>`) whose topic is `mzmc` + the first 12 bytes, in hex, of SHA-256(`"mzm-coop/" + code`). Each message, JSON `{t, id, sdp}`, reaches whoever else is in the room then. The joiner sends an offer, and the host answers. ICE is gathered fully before sending (non-trickle). Joining gives up after 25 s, and a silent link after 20 s, each with a message saying what to try.

## Progression (M2, `web/src/link/progress.ts`, D26)

Progress is a union that only grows: the items each player took, by location, and their ability bits. Every message can arrive any number of times. The receiver's module adds an item only if it isn't in this file's collected list (then the tank's capacity, by the game's own table and cap, and its block vanishes if the receiver is in that room), and ORs ability bits in. Nothing is a delta, so nothing double-counts and nothing echoes: an item the module adds is marked as already reported. Current energy and ammo are topped up only with "Tanks refill: Both". Commands wait until the receiver is in play and not in a banner. When a file starts on either side, the host gives its game all the partner's items and bits again.
