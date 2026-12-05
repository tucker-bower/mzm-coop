# harness

Headless tests in Node: `npm test`. `lib.ts` loads the core, makes the co-op ROM the way the page does, and steps games. Each file in `tests/` exports a list of tests. Game tests need `roms/mzm_us.gba` and are skipped without it.
