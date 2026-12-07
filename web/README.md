# web

The page. `index.html` and `src/main.ts` are the entry; `src/link/` talks to the partner, `src/ui/` draws the menus in the game's own font, `src/play/` runs a play session, `src/rando/` makes randomizer seeds (D66), and `src/generated/` holds the game's symbols. `public/` holds the committed patch; the core build adds its wasm (`public/core/`, not committed). `npm run build` bundles it all into `dist/`.
