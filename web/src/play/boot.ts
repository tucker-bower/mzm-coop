// Auto-skip boot (#42, D73): steps a freshly loaded MZM game headless past its title screen,
// file select, Normal difficulty confirmation (for new files), and opening cutscene straight
// into gameplay (GM_INGAME + SUB_GAME_MODE_PLAYING, past SPOSE_SAVING_LOADING_GAME).
// Zero ROM hacks: SramLoadFile, InitAndLoadGenerics, and CoopRandoFrame all run normally.
import { Key, type Game } from "../core.ts";
import * as G from "../generated/game.ts";

export interface BootOptions {
  /** Which GBA file slot (0 = File A, 1 = File B, 2 = File C) to open. */
  fileSlot?: 0 | 1 | 2;
  /** Safety cap so heavily modified ROMs never hang. */
  maxFrames?: number;
}

const inPlay = (g: Game) =>
  g.read16(G.gMainGameMode) === G.GM_INGAME &&
  g.read16(G.gSubGameMode1) === G.SUB_GAME_MODE_PLAYING &&
  g.read8(G.gSamusData + G.SD_POSE) !== G.SPOSE_SAVING_LOADING_GAME;

/**
 * Steps `game` headless straight into gameplay for `fileSlot` (default File A).
 * Returns true if gameplay was reached within `maxFrames`.
 */
export function bootToGameplay(game: Game, opts: BootOptions = {}): boolean {
  const targetSlot = opts.fileSlot ?? 0;
  const maxFrames = opts.maxFrames ?? 3000;

  let frames = 0;
  // 1. Title / Intro -> File Select
  while (frames < 1200 && game.read16(G.gMainGameMode) !== G.GM_FILE_SELECT) {
    if (inPlay(game)) return true;
    game.runFrame(frames % 20 < 3 ? Key.Start : 0);
    frames++;
  }
  if (game.read16(G.gMainGameMode) !== G.GM_FILE_SELECT) return inPlay(game);

  // Let File Select finish fading in and reading SRAM.
  for (let i = 0; i < 40 && frames < maxFrames; i++, frames++) game.runFrame(0);

  // 2. Align File Select cursor from gMostRecentSaveFile to targetSlot (0..2).
  const curSlot = game.read8(G.gMostRecentSaveFile) % 3;
  const steps = (targetSlot - curSlot + 3) % 3;
  for (let s = 0; s < steps && frames < maxFrames; s++) {
    for (let i = 0; i < 4 && frames < maxFrames; i++, frames++) game.runFrame(Key.Down);
    for (let i = 0; i < 12 && frames < maxFrames; i++, frames++) game.runFrame(0);
  }

  // 3. Confirm file (and Normal difficulty if new) + skip opening cutscenes (ship landing & visor
  // close-up) until gameplay has been steady for 120 frames straight into playable Brinstar / save room.
  let tick = 0;
  let steady = 0;
  while (frames < maxFrames) {
    const readyNow = inPlay(game);
    steady = readyNow ? steady + 1 : 0;
    if (steady >= 120) return true;
    const mode = game.read16(G.gMainGameMode);
    let k = 0;
    if (mode === G.GM_FILE_SELECT) {
      k = tick % 20 < 3 ? Key.A : 0;
    } else if (mode === G.GM_CUTSCENE) {
      // Alternate A and Start to advance/skip opening monologue & visor cutscenes.
      k = tick % 16 < 3 ? (Math.floor(tick / 16) % 2 ? Key.A : Key.Start) : 0;
    } else if (mode !== G.GM_INGAME) {
      k = tick % 20 < 3 ? Key.Start : 0;
    }
    game.runFrame(k);
    frames++;
    tick++;
  }
  return inPlay(game);
}
