# patches

Our changes to upstream code, applied at build time against pinned commits (AGENTS.md: minimize upstream diffs).

| File | Holds |
|---|---|
| `mgba.patch` | mGBA: the extension bank (D49): 512 KB at 0x01000000, with its own sprite tiles, palettes and objects drawn with the game's, and RAM for the mod (`include/mgba/internal/gba/coop-ext.h`) |
| `save.sh` | Writes your edits in `.env/src/mgba` back to `mgba.patch`, new files included |
