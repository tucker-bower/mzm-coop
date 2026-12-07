// Shared bosses (M6, D36, docs/design/shared-bosses.md): one boss, fought together. The
// authority's game runs it; the guest's takes its sprites and the fight's state each frame
// and runs the same fight. The guest's hits come off the one boss; a kill kills it in both
// games, and each plays its death and sets its event. The boss goes for one Samus at a
// time and switches ("Boss aggro"); its health is "Enemy health" times the players.
// The fights themselves are in ../fight.ts; Ridley, the Acid Worm and Deorem in late_bosses.ts.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, core, coopRom, G, Key, sprites, type Game } from "../lib.ts";
import { CoopHost } from "../../web/src/link/host.ts";
import { defaults, applyLevel } from "../../web/src/settings.ts";
import { type Fight, pose, event, kill, energy, tableHealth, state32, inFight, fightTest } from "../fight.ts";

const FIGHTS: Fight[] = [
  { name: "Kraid", area: 1, room: 30, id: G.PSPRITE_KRAID, secondary: false, event: G.EVENT_KRAID_KILLED },
  // Imago's event waits for its Super Missile tank to be taken (ImagoSetEvent), and its
  // dying flight for Samus: dying is its own AI moving it on from the pose the kill set.
  { name: "Imago", area: 3, room: 19, id: G.PSPRITE_IMAGO, secondary: false,
    start: { keys: Key.Left, frames: 420 }, dead: (g) => pose(g, G.PSPRITE_IMAGO) > G.SPRITE_POSE_DESTROYED },
  { name: "a cocoon vine", area: 2, room: 34, id: G.SSPRITE_IMAGO_COCOON_VINE, secondary: true },
  // Mecha Ridley's first phase: the cover over its core (the part with health). Breaking it
  // exposes the core.
  { name: "Mecha Ridley's cover", area: 6, room: 72, id: G.SSPRITE_MECHA_RIDLEY_PART, secondary: true,
    dead: (g) => sprites(g).some((s) => s.id === G.PSPRITE_MECHA_RIDLEY && !s.secondary &&
      !(g.read16(G.gSpriteData + s.slot * G.SPRITE_SIZE + G.SP_STATUS) & G.SPRITE_STATUS_IGNORE_PROJECTILES)) },
  // One sprite is Zebetites one and three in turn: breaking the first sets its event and
  // re-spawns the sprite as the third.
  { name: "a Zebetite", area: 4, room: 4, id: G.PSPRITE_ZEBETITE_ONE_AND_THREE, secondary: false, near: -3,
    event: G.EVENT_ZEBETITE_ONE_DESTROYED },
];

export const tests: Test[] = [
  ...FIGHTS.map(fightTest),
  {
    name: "Kraid's body darkens in the guest's game too as the authority's hits bring him down (issue #6)",
    async run() {
      needRom();
      const { auth, guest, step, done, slot } = await inFight(FIGHTS[0]);
      const ROW10 = 0x05000000 + 10 * 32;
      const before = Buffer.from(guest.game.readBytes(ROW10, 32));
      // A hit in the authority's game takes Kraid under a quarter: the game sets his palette row
      // and darkens his body (KraidCheckProjectilesCollision), there only.
      const at = G.gSpriteData + slot * G.SPRITE_SIZE;
      auth.game.write16(at + G.SP_HEALTH, 1);
      auth.game.write8(at + G.SP_PALETTE_ROW, 3);
      const dark = auth.game.readBytes(G.sKraidPal + (16 * 4 + 16 * 3) * 2, 32);
      auth.game.writeBytes(ROW10, dark);
      for (let i = 0; i < 10; i++) step();
      assert.notDeepEqual(Buffer.from(dark), before, "his body darkens");
      assert.deepEqual(Buffer.from(guest.game.readBytes(ROW10, 32)), Buffer.from(dark), "in the guest's game too");
      assert.equal(guest.game.read16(G.COOP_STATE + G.COOP_STATE_KRAID_BODIES), 1, "once");
      done();
    },
  },
  {
    name: "the authority's kill kills the guest's boss too, which plays its own death (Kraid, a Zebetite)",
    async run() {
      needRom();
      for (const f of [FIGHTS[0], FIGHTS[4]]) {
        const { auth, guest, step, done, slot } = await inFight(f);
        kill(auth.game, slot);
        let b = false;
        for (let i = 0; i < 2400 && !b; i++) {
          step();
          b = event(guest.game, f.event!);
        }
        assert.ok(event(auth.game, f.event!), `${f.name}: the authority's event`);
        assert.ok(b, `${f.name}: the guest's game set its own event`);
        done();
      }
    },
  },
  {
    name: "the guest's game runs the same fight, a frame behind",
    async run() {
      needRom();
      const { auth, guest, step, done } = await inFight(FIGHTS[0]);
      const view = (g: Game) => sprites(g).filter((s) => s.id === G.PSPRITE_KRAID || s.secondary)
        .map((s) => [s.slot, s.id, s.x, s.y, s.pose, s.health].join(":")).join(" ");
      const work = (g: Game) => g.readBytes(G.gBossWork, G.BOSS_WORK_SIZE).join();
      let same = 0, workSame = 0;
      const back: string[] = [view(auth.game)], backWork: string[] = [work(auth.game)];
      const N = 600;
      for (let i = 0; i < N; i++) {
        step();
        // The authority's frame reaches the guest's game one or two frames on.
        if (back.slice(-2).includes(view(guest.game))) same++;
        if (backWork.slice(-2).includes(work(guest.game))) workSame++;
        back.push(view(auth.game));
        backWork.push(work(auth.game));
      }
      assert.ok(same >= N * 0.97, `Kraid and its parts as the authority's, ${same} of ${N} frames`);
      assert.ok(workSame >= N * 0.97, `the fight's state as the authority's, ${workSame} of ${N} frames`);
      assert.ok(auth.enemies.stats.bossSnaps > N * 0.9, "sent with every snapshot");
      done();
    },
  },
  {
    name: "neither game lags in Kraid's fight for the mod's work (its code runs fast: the bank's FAST window)",
    async run() {
      needRom();
      const { auth, guest, step, done } = await inFight(FIGHTS[0]);
      const games = [auth.game, guest.game];
      const lag = [0, 0];
      let last = games.map((g) => g.read16(G.gFrameCounter16Bit));
      for (let i = 0; i < 600; i++) {
        step();
        const now = games.map((g) => g.read16(G.gFrameCounter16Bit));
        now.forEach((f, k) => { if (f === last[k]) lag[k]++; });
        last = now;
      }
      // The game itself lags a little here; the mod used to add a third of all frames.
      assert.ok(lag[0] <= 12 && lag[1] <= 12, `lag frames of 600: the authority's ${lag[0]}, the guest's ${lag[1]}`);
      done();
    },
  },
  {
    name: "the boss turns on each of you in turn (Boss aggro), and never at 0%",
    async run() {
      needRom();
      for (const aggro of [50, 0]) {
        const rules = { ...defaults(), level: 4, aggro };
        const { auth, guest, run, done } = await inFight(FIGHTS[0], rules);
        const A = auth.game, B = guest.game;
        const aimedA = state32(A, G.COOP_STATE_AIMED), aimedB = state32(B, G.COOP_STATE_AIMED);
        const switches0 = A.read16(G.COOP_STATE + G.COOP_STATE_SWITCHES);
        let onGuest = 0;
        for (let i = 0; i < 60 * 60; i++) {
          run(1);
          if (auth.mailbox.boss.target === 1) onGuest++;
        }
        const switches = A.read16(G.COOP_STATE + G.COOP_STATE_SWITCHES) - switches0;
        // A game's boss AI saw the partner's Samus whenever the boss went for the partner.
        const sawB = state32(A, G.COOP_STATE_AIMED) - aimedA, sawA = state32(B, G.COOP_STATE_AIMED) - aimedB;
        if (aggro === 50) {
          assert.ok(switches >= 4 && switches <= 16, `about half of 20 re-rolls switch: ${switches}`);
          assert.ok(onGuest > 600 && onGuest < 3000, `it went for the guest a share of the time (${onGuest} frames)`);
          assert.ok(sawB > 0 && sawA > 0, `each game's boss saw the other Samus when it went for them (${sawB}, ${sawA})`);
        } else {
          assert.equal(switches, 0, "0%: never switches");
          assert.equal(onGuest, 0);
          assert.equal(sawB, 0, "the authority's boss only ever saw its own Samus");
          assert.ok(sawA > 0, "the guest's went for the authority's Samus");
        }
        done();
      }
    },
  },
  {
    name: "a boss's health is Enemy health times the players, in both games",
    async run() {
      needRom();
      const kraid = (g: Game) => sprites(g).find((s) => s.id === G.PSPRITE_KRAID && !s.secondary)!.health;
      const p0 = await linkedPair();
      const own = tableHealth(p0.a.game, G.PSPRITE_KRAID);
      // Alone, Medium: the game's own.
      const solo = new CoopHost((await core()).newGame(coopRom()), defaults(), true);
      solo.game.loadState(p0.a.game.saveState());
      p0.done();
      for (let i = 0; i < 5; i++) solo.step(0);
      warp(solo.game, 1, 30, 0xff, () => solo.step(0));
      assert.equal(kraid(solo.game), own, `alone: Kraid's own ${own}`);
      solo.game.destroy();
      // Two of you: Medium doubles it, Hard triples it (150% each).
      for (const [level, times] of [[1, 2], [2, 3]]) {
        const p = await linkedPair(applyLevel({ ...defaults(), level }));
        p.run(5);
        warp(p.a.game, 1, 30, 0xff, () => p.step());
        p.run(90);
        assert.equal(kraid(p.a.game), own * times, `level ${level}: ${own * times}`);
        assert.equal(kraid(p.b.game), own * times, "the same in the partner's game");
        p.done();
      }
    },
  },
  {
    name: "Damage taken: Nightmare's hits take twice the energy, Easy's half, and Easy spares a hit that would kill",
    async run() {
      needRom();
      // Alone in Kraid's room for 20 s: the same fight each time, so the same hits.
      const lost = async (level: number, start?: number) => {
        const p0 = await linkedPair();
        const h = new CoopHost((await core()).newGame(coopRom()), applyLevel({ ...defaults(), level }), true);
        h.game.loadState(p0.a.game.saveState());
        p0.done();
        for (let i = 0; i < 5; i++) h.step(0);
        warp(h.game, 1, 30, 0xff, () => h.step(0));
        if (start !== undefined) h.game.write16(G.gEquipment + G.EQ_CUR_ENERGY, start);
        const e0 = energy(h.game);
        let dying = false, first = 0;
        for (let i = 0; i < 1200 && !dying; i++) {
          const before = energy(h.game);
          h.step(0);
          if (!first && energy(h.game) < before) first = before - energy(h.game);
          dying = h.game.read8(G.gSamusData) === G.SPOSE_DYING;
        }
        const out = { lost: e0 - energy(h.game), dying, first };
        h.game.destroy();
        return out;
      };
      const medium = await lost(1), nightmare = await lost(3), easy = await lost(0);
      assert.ok(medium.lost > 4, `Kraid hits Samus (${medium.lost})`);
      assert.ok(Math.abs(nightmare.lost - 2 * medium.lost) <= 2, `Nightmare: twice (${nightmare.lost} vs ${medium.lost})`);
      assert.ok(Math.abs(easy.lost * 2 - medium.lost) <= 2, `Easy: half (${easy.lost} vs ${medium.lost})`);
      // Her energy just over half of Kraid's first hit: at 100% that hit kills, at 50% not.
      const left = Math.floor(medium.first / 2) + 1;
      assert.ok(left <= medium.first && medium.first >= 2, `a hit of ${medium.first}`);
      const m = await lost(1, left), e = await lost(0, left);
      assert.ok(m.dying, `Medium: ${left} energy, the hit kills her`);
      assert.equal(e.first, medium.first, "the same hit");
      assert.ok(!e.dying, `Easy: ${left} energy, the same hit spares her`);
    },
  },
  {
    name: "Kraid's body (BG2) is hidden and he stays dead when loading his room after EVENT_KRAID_KILLED (#8)",
    async run() {
      needRom();
      const { a, run, step, done } = await linkedPair();
      // Set EVENT_KRAID_KILLED in gEventsTriggered before warping into Kraid's room (1:30).
      const ev = G.EVENT_KRAID_KILLED;
      const word = G.gEventsTriggered + Math.floor(ev / 32) * 4;
      a.game.write32(word, (a.game.read32(word) | (1 << (ev % 32))) >>> 0);
      warp(a.game, 1, 30, 0xff, () => step());
      run(10);
      const hasKraid = sprites(a.game).some((s) => s.id === G.PSPRITE_KRAID && !s.secondary);
      assert.equal(hasKraid, false, "Kraid does not respawn when EVENT_KRAID_KILLED is set");
      const dispcnt = a.game.read16(G.gIoRegistersBackup);
      assert.equal(dispcnt & G.DCNT_BG2, 0, `BG2 (Kraid's body) is disabled (DISPCNT=0x${dispcnt.toString(16)})`);
      done();
    },
  },
];
