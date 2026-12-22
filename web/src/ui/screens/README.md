# ui/screens

The menus, one file per screen; each `Screen` returns what the player chose. `index.ts` re-exports them all.

| File | Holds |
|---|---|
| `common.ts` | The version and the title bar every screen draws |
| `main_menu.ts` | The 6-item main menu with live button prompts (#42) |
| `settings.ts` | Settings (Saves and Controls pages included) and World settings (per-save, Co-op & Challenge tabs, read-only joiner view) |
| `select_world.ts` | Select World screen: New game, existing saves with SRAM progress, Import/Export/Delete/Spoiler (#42) |
| `new_world.ts` | New World setup: World name and one-time Standard vs Randomizer selection (#42) |
| `couch_join.ts` | Couch Co-op P1/P2 controller join & un-join screen (#42) |
| `text_entry.ts` | Typing a room code or a name |
| `message.ts` | A message with a choice of buttons |
| `wait.ts` | Waiting for a partner, with a status line |
| `help.ts` | The help pages (including What's new) |
| `changelog.ts` | Concise player-facing release highlights shown in Help -> What's new (#19) |
| `rando_settings.ts` | Randomizer logic options and starting items (#28) |
