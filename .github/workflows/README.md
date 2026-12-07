# .github/workflows

| File | What it does |
|---|---|
| `pages.yml` | On every push to main: builds the core (mGBA to wasm) and the page, runs `test:pure` (which checks the committed patch is current), and publishes the site on GitHub Pages (D31). The bug-report relay's URL comes from the repo variable `MZM_REPORT_RELAY` (D61). GitHub never has the game. |
