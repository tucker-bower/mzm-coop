# .github/workflows

| File | What it does |
|---|---|
| `pages.yml` | Runs `typecheck`, all ROM-free tests (`npm run test:ci`), and a build on every PR; on pushes to `main` or `v*` tags, publishes prod (`/`) from the latest `v*` release tag and dev (`/dev/`) from `main` on GitHub Pages (D31, D67). The bug-report relay's URL comes from `MZM_REPORT_RELAY` (D61), the room-code relay's from `MZM_SIGNAL_RELAY` (D76, optional). GitHub never has the game. |
