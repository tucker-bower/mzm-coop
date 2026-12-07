# M0: Core, Page, and Toolchain

Retrospective milestone doc. **Status:** Done.

## Goal
Boot a player's local *Metroid: Zero Mission* ROM in the browser on our mGBA WASM build, run our C co-op module inside the ROM through size-neutral hooks, and prove frame-level determinism.

## Architecture & References
- **Overview:** [`docs/TECHNICAL_SUMMARY.md`](../TECHNICAL_SUMMARY.md)
- **Extension bank:** [`extension-bank.md`](extension-bank.md) (D49)
- **Key decisions:** D1–D25 (`docs/DECISION_LOG.md`) — single-emulator adapter (`core/coop_core.c` + `web/src/core.ts`), mailbox-only host writes (D25), generated addresses from ELF (`web/src/generated/game.ts`, D24), ROM stays local in the browser, size-neutral retail hooks.

## Acceptance Criteria
- [x] **Emulator & determinism:** mGBA runs headless in Node (`harness/core.ts`) and in the browser (`web/src/core.ts`); identical inputs from boot produce identical framebuffer/RAM hashes (`harness/tests/core.ts`).
- [x] **Size-neutral module patching:** `module/build.sh` builds `web/public/coop.patch.json` and `web/src/generated/game.ts`; patch applies cleanly in memory to a US ROM without moving retail code or data (`harness/tests/patch.ts`).
- [x] **ABI & struct alignment:** agbcc vs GCC struct sizes and mailbox offsets match the compiled decompilation (`harness/tests/memory.ts`).
- [x] **Extension bank:** mGBA extension VRAM/OAM/RAM/command registers work identically across native and WASM builds (`harness/tests/ext.ts`).
- [x] **ROM never leaves the device:** browser loads the player's ROM via File API / IndexedDB; no ROM bytes are transmitted over the network (`web/src/rom.ts`).
