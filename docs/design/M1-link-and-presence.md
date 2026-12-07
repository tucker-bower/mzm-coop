# M1: Link and Presence

Retrospective milestone doc. **Status:** Done.

## Goal
Connect two players (online via WebRTC room codes or locally in Couch mode), draw each partner's Samus when both share a room, show an off-screen/off-room finder otherwise, and show the partner on the pause map.

## Architecture & References
- **Wire protocol:** [`docs/link-protocol.md`](../link-protocol.md) — `HELO`, `PRES`, reliable event channel, WebRTC data channels + public PeerJS/signaling relay (no project backend).
- **Pause map partner indicator:** [`go-to-partner.md`](go-to-partner.md) (D44).
- **Key decisions:** D27 (two-player scope), D30–D34 (presence framing, finder HUD, couch split-pane).

## Acceptance Criteria
- [x] **Same-room presence:** when two linked games occupy the same area and room, each renders the partner's Samus at the partner's position and pose (`harness/tests/presence.ts`).
- [x] **Room transitions:** crossing doors updates area/room cleanly without ghost sprites left behind in the old room (`harness/tests/doors.ts`).
- [x] **Pause map & finder:** opening the pause map marks the partner's area/tile; in different rooms the HUD finder shows the partner's area and distance (`harness/tests/map_partner.ts`).
- [x] **Online WebRTC link:** two real Chromium tabs create and join a room code over WebRTC and exchange presence frames with zero page errors (`npm run smoke -- --online`).
