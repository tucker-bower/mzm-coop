# web/src

The page's code (TypeScript, bundled by `tools/build_web.ts`).

| Path | What it does |
|---|---|
| `main.ts` | The bootstrap: load the core and patch, take the ROM, then the main menu |
| `core.ts` | The TypeScript side of the emulator: `Core.newGame(rom)` gives a `Game` (frames, memory, savestates, saves) |
| `patch.ts` | Applies the co-op patch to a ROM |
| `rom.ts` | The player's ROM and the browser's key-value store (IndexedDB) |
| `art.ts` | The game's own art for the menus, made from the player's ROM (D9) |
| `controls.ts` | Keyboard and controller layouts, rebindable (D56) |
| `settings.ts` | Your settings and the adventure's rules, with presets |
| `generated/` | The game's symbols and the module's offsets (generated) |
| `link/` | Everything between a game and its partner |
| `play/` | Play sessions, the lobby, saves, bug reports, the randomizer menu |
| `rando/` | The randomizer: logic, fill, writing a seed into a ROM (D66) |
| `ui/` | The app loop, input, drawing, widgets and screens |
