# ui/screens

The menus, one file per screen; each `Screen` returns what the player chose. `index.ts` re-exports them all.

| File | Holds |
|---|---|
| `common.ts` | The version and the title bar every screen draws |
| `main_menu.ts` | The main menu |
| `settings.ts` | Adventure settings and your settings, with presets and preset codes |
| `text_entry.ts` | Typing a room code or a name |
| `message.ts` | A message with a choice of buttons |
| `wait.ts` | Waiting for a partner, with a status line |
| `help.ts` | The help pages (including What's new) |
| `changelog.ts` | Concise player-facing release highlights shown in Help -> What's new (#19) |
| `saves.ts` | Your saves: each to download as a `.sav` or replace from one (D41) |
| `rando_settings.ts` | Randomizer logic options and starting items (#28) |
