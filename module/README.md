# module

The C code that runs inside the game: it publishes this Samus to the mailbox each frame and draws the partner's Samus each vblank. Built against the metroidret/mzm decompilation's headers and symbols by `build.sh`, which writes `web/public/coop.patch.json` (git-ignored). The layout the host reads is in the header at 0x08C00000 (`coop.h`). See docs/TECHNICAL_SUMMARY.md.
