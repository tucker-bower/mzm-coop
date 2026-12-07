# web/public

Served as is with the page.

| File | What it is |
|---|---|
| `coop.patch.json` | The co-op patch: the built module and its hooks, applied to the player's ROM in the browser (`web/src/patch.ts`). Written by `module/build.sh` (`tools/make_patch.ts`) and committed, with a hash of its sources that `test:pure` checks (D31). Holds none of the game's bytes. |

The core's build (`core/build.sh`) puts mGBA's wasm in `core/` here; it isn't committed.
