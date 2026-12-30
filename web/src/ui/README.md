# web/src/ui

The menus, drawn in the game's own font at 480x270 (like SOTN Co-op's launcher). Screens are in [screens/](screens/README.md).

| File | What it does |
|---|---|
| `app.ts` | The canvas and the app loop: screens run one at a time (`app.run(screen)`), toasts, scaling to a whole multiple |
| `input.ts` | Keyboard, controllers and the mouse as menu actions |
| `surface.ts` | The pixel surface menus draw on: text, panels, images |
| `setting_row.ts` | A setting as a settings-list row: its value, help, and SOON or Always on |
| `widgets.ts` | Lists, toggles, sliders, text wrapping and live button prompts |
| `glyphs.ts` | Native-pixel controller & keyboard button glyphs (Xbox, PlayStation, Switch, Keyboard, #42) |
| `rom_drop.ts` | The first visit: drop your ROM (kept only in this browser) |
