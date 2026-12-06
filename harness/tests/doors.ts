// Through a door together (module/partner.c CoopDoorFade): the partner is drawn on as your
// room fades out and the next fades in, faded exactly as the game fades its own sprites.
import assert from "node:assert/strict";
import { join } from "node:path";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, screenshot, OUT, G, Key, type Game } from "../lib.ts";
import { EXT_BASE } from "../ext.ts";

const FADE = EXT_BASE + 0x28;
const OBJ_SOURCE = 0x02035600; // COLOR_DATA_OBJ_EWRAM2: the sprite palettes the fade starts from
const OBJ_PALRAM = 0x05000200;

/** The game's fade of one BGR555 colour (ApplySpecialBackgroundFadingColor), as the bank's. */
function faded(c: number, kind: number, level: number): number {
  const ch = [0, 5, 10].map((s) => {
    const v = (c >> s) & 31;
    if (kind === 1) return (v * level) >> 5;
    if (kind === 2) return v - ((v * level) >> 5);
    if (kind === 3) return 31 - (((31 - v) * level) >> 5);
    return v + ((level * (31 - v)) >> 5);
  });
  return ch[0] | (ch[1] << 5) | (ch[2] << 10);
}

/** The bank's fade is the one the game just gave its own Samus's palette. */
function sameFade(g: Game, what: string): { kind: number; level: number } {
  const f = g.read16(FADE), kind = f >> 8, level = f & 0x3f;
  for (let i = 1; i < 16; i++) {
    const src = g.read16(OBJ_SOURCE + i * 2) & 0x7fff, now = g.read16(OBJ_PALRAM + i * 2) & 0x7fff;
    assert.equal(faded(src, kind, level), now, `${what}: colour ${i} faded as the game's (kind ${kind}, level ${level})`);
  }
  return { kind, level };
}

/** Both in Brinstar's room 4, by the door at x 44 to room 3. */
async function atTheDoor() {
  const p = await linkedPair();
  warp(p.a.game, 0, 4, 0xff, () => p.step());
  p.run(30);
  warp(p.b.game, 0, 4, 0xff, () => p.step());
  p.run(30);
  return p;
}

/** Back a little, then shoot the hatch and walk into it: who's keys, the other's none. */
const doorKeys = (i: number) => (i < 20 ? Key.Left : (i % 20 < 2 ? Key.B : 0) | Key.Right);

export const tests: Test[] = [
  {
    name: "going through a door, you see your partner as your room fades out, faded with it",
    async run() {
      needRom();
      const p = await atTheDoor();
      const A = p.a.game;
      let drawn = 0, top = 0;
      for (let i = 0; i < 200 && A.read8(G.gCurrentRoom) === 4; i++) {
        p.step(doorKeys(i), 0);
        if (A.read8(G.gSubGameMode1) !== G.SUB_GAME_MODE_LOADING_ROOM || p.a.mailbox.partnerOamCount === 0) continue;
        const { kind, level } = sameFade(A, `frame ${i}`);
        if (level > 0) assert.equal(kind, 2, "fading out");
        if (level >= 16 && top < 16) screenshot(A, join(OUT, "test-door-fade-out.png"));
        top = Math.max(top, level);
        drawn++;
      }
      assert.ok(drawn >= 10, `drawn through the fade (${drawn} frames)`);
      assert.ok(top >= 24, `to dark (${top} of 32)`);
      p.done();
    },
  },
  {
    name: "coming through a door into your partner's room, you see them as it fades in, faded with it",
    async run() {
      needRom();
      const p = await atTheDoor();
      const A = p.a.game, B = p.b.game;
      // B goes first, into room 3, and waits there.
      for (let i = 0; i < 300 && !(B.read8(G.gCurrentRoom) === 3 && B.read8(G.gSubGameMode1) === G.SUB_GAME_MODE_PLAYING); i++) p.step(0, doorKeys(i));
      assert.equal(B.read8(G.gCurrentRoom), 3, "B is through");
      p.run(30);
      let drawn = 0, top = 0;
      for (let i = 0; i < 400 && !(A.read8(G.gCurrentRoom) === 3 && A.read8(G.gSubGameMode1) === G.SUB_GAME_MODE_PLAYING); i++) {
        p.step(doorKeys(i), 0);
        if (A.read8(G.gSubGameMode1) !== G.SUB_GAME_MODE_DOOR_TRANSITION || p.a.mailbox.partnerOamCount === 0) continue;
        const { kind, level } = sameFade(A, `frame ${i}`);
        if (kind !== 0) assert.equal(kind, 1, "fading in");
        if (kind === 1 && level >= 12 && top < 12) screenshot(A, join(OUT, "test-door-fade-in.png"));
        top = Math.max(top, kind === 1 ? level : 32);
        drawn++;
      }
      assert.equal(A.read8(G.gCurrentRoom), 3, "A is through");
      assert.ok(drawn >= 10, `drawn through the fade in (${drawn} frames)`);
      assert.ok(p.a.mailbox.partnerOamCount > 0, "and in play after");
      p.done();
    },
  },
];
