# web/src/play

Getting players into a game and running it.

| File | What it does |
|---|---|
| `lobby.ts` | Solo, couch and online (host or join), the HELO handshake (a joiner on another randomizer seed may switch, D66), then the session |
| `session.ts` | A play session: one game (solo, online) or two (couch), each beside its host; the in-game menu |
| `game_rom.ts` | The ROM a game runs: the player's, randomized if a seed is chosen, with the co-op patch (D66) |
| `saves.ts` | `.sav` validation, download, and file picker helpers (D39, D41) |
| `backup.ts` | Every world in one backup file: making it, checking it, and what restoring it would do (D75) |
| `backup_menu.ts` | Back up and restore, from Settings -> Saves or Select World's import (D75) |
| `worlds.ts` | World saves: per-save World settings, optional randomizer seed, SRAM reader, and legacy save migration (#42, D73) |
| `world_picker.ts` | Shared Select World / New World / Import / Manage / World Settings flow (#42, D73) |
| `boot.ts` | Auto-skip boot: steps headless past Title, File Select, and opening cutscene straight into gameplay (#42, D73) |
| `report.ts` | F9 bug reports: the log, screenshots, saves and savestates, emailed through the relay labelled `[MZM]` or saved (D59, D61) |
| `audio.ts` | Sound out: a channel per game |
