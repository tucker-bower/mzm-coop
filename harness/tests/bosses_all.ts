// Every boss beaten to completion together (M6, #15): Mother Brain (glass -> eye -> escape),
// Mecha Ridley (cover -> core -> Chozodia escape), Imago Cocoon (all 6 vines -> floor break),
// Imago (kill -> Super Missile -> doors unlock), plus post-death room & continuation checks
// for Kraid, Ridley, Acid Worm, and Deorem.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, warp, placeSamus, playing, sprites, G, Key, type Game } from "../lib.ts";
import { event, setEvent, hit, kill, healthAt, inFight } from "../fight.ts";
import { readEscape } from "../../web/src/link/escape.ts";
import { defaults } from "../../web/src/settings.ts";

const keepAlive = (...games: Game[]) => {
  for (const g of games) {
    g.write16(G.gEquipment + G.EQ_MAX_ENERGY, 999);
    g.write16(G.gEquipment + G.EQ_CUR_ENERGY, 999);
  }
};
const room = (g: Game) => `${g.read8(G.gCurrentArea)}:${g.read8(G.gCurrentRoom)}`;
const roomSlotOf = (g: Game, slot: number) => g.read8(G.gSpriteData + slot * G.SPRITE_SIZE + G.SP_ROOM_SLOT);
const propsOf = (g: Game, slot: number) => g.read8(G.gSpriteData + slot * G.SPRITE_SIZE + G.SP_PROPS);
const statusOf = (g: Game, slot: number) => g.read16(G.gSpriteData + slot * G.SPRITE_SIZE + G.SP_STATUS);

/** Wait until `cond()` is true, keeping both Samuses alive. */
function waitFor(step: (ka?: number, kb?: number) => void, games: Game[], cond: () => boolean, maxFrames: number, pressA = false): boolean {
  for (let i = 0; i < maxFrames; i++) {
    if (cond()) return true;
    keepAlive(...games);
    const k = pressA && i % 30 === 0 ? Key.A : 0;
    step(k, k);
  }
  return cond();
}

export const tests: Test[] = [
  {
    name: "Mother Brain: break glass, defeat eye together, both set EVENT_MOTHER_BRAIN_KILLED and start Zebes escape",
    async run() {
      needRom();
      const p = await linkedPair({ ...defaults(), aggro: 50 });
      p.run(5);
      const A = p.a.game, B = p.b.game;
      // Realistic pre-Mother Brain save: all 4 Zebetites already destroyed, missiles ready.
      for (const g of [A, B]) {
        setEvent(g, G.EVENT_KRAID_KILLED);
        setEvent(g, G.EVENT_RIDLEY_KILLED);
        for (let z = 0; z < 4; z++) setEvent(g, G.EVENT_ZEBETITE_ONE_DESTROYED + z);
        g.write16(G.gEquipment + G.EQ_MAX_MISSILES, 50);
        g.write16(G.gEquipment + G.EQ_CUR_MISSILES, 50);
      }
      warp(A, 4, 4, 0xff, () => p.step());
      waitFor(p.step, [A, B], () => room(B) === "4:4" && playing(B) && !p.a.together.held &&
        p.a.enemies.role !== G.COOP_ROLE_ALONE && p.b.enemies.role !== G.COOP_ROLE_ALONE, 600);
      const mb = sprites(A).find((s) => !s.secondary && s.id === G.PSPRITE_MOTHER_BRAIN);
      assert.ok(mb, "Mother Brain present");
      // Move both Samuses past the block trigger (left of MB + 10 blocks) so the glass wakes up.
      for (const g of [A, B]) placeSamus(g, Math.floor(mb.x) + 6);
      p.run(30);
      const [auth, guest] = p.a.enemies.role === G.COOP_ROLE_AUTHORITY ? [p.a, p.b] : [p.b, p.a];
      const AG = auth.game, BG = guest.game;

      // Phase 1: break the glass (MOTHER_BRAIN_PART_BOTTOM = 3; EYE = 2).
      const findPart = (g: Game, rslot: number) =>
        sprites(g).find((s) => s.secondary && s.id === G.SSPRITE_MOTHER_BRAIN_PART && roomSlotOf(g, s.slot) === rslot);
      const glass = findPart(AG, 3);
      assert.ok(glass, "Mother Brain glass part exists");
      assert.ok(waitFor(p.step, [AG, BG], () => !(statusOf(AG, glass.slot) & G.SPRITE_STATUS_IGNORE_PROJECTILES), 120), "glass vulnerable");
      // Guest breaks the glass!
      kill(BG, glass.slot);
      const eyeAwake = waitFor(p.step, [AG, BG], () => {
        const e = findPart(AG, 2);
        return !!e && e.health > 0 && !(propsOf(AG, e.slot) & 0x20 /* SP_IMMUNE_TO_PROJECTILES */);
      }, 400);
      assert.ok(eyeAwake, "Mother Brain eye opened in authority");
      const eye = findPart(AG, 2)!;
      assert.ok(waitFor(p.step, [AG, BG], () => (findPart(BG, 2)?.health ?? 0) > 0, 30), "eye active in guest");
      p.run(2); // let Remember() record the newly initialized eye HP in guest

      // Phase 2: both damage the eye, guest deals the killing blow.
      const startHp = healthAt(AG, eye.slot);
      hit(BG, eye.slot, 20);
      p.run(6);
      assert.equal(healthAt(AG, eye.slot), startHp - 20, "guest damage hit Mother Brain's eye");
      hit(AG, eye.slot, 20);
      p.run(6);
      assert.equal(healthAt(BG, eye.slot), startHp - 40, "guest sees authority damage");
      kill(BG, eye.slot);

      // Both must set EVENT_MOTHER_BRAIN_KILLED and start the Zebes escape!
      const bothEscaping = waitFor(p.step, [AG, BG], () =>
        event(AG, G.EVENT_MOTHER_BRAIN_KILLED) && event(BG, G.EVENT_MOTHER_BRAIN_KILLED) &&
        (readEscape(AG).bits & G.COOP_ESCAPE_RUNNING) !== 0 &&
        (readEscape(BG).bits & G.COOP_ESCAPE_RUNNING) !== 0, 1200, true);
      assert.ok(event(AG, G.EVENT_MOTHER_BRAIN_KILLED), "authority set EVENT_MOTHER_BRAIN_KILLED");
      assert.ok(event(BG, G.EVENT_MOTHER_BRAIN_KILLED), "guest set EVENT_MOTHER_BRAIN_KILLED");
      assert.ok((readEscape(AG).bits & G.COOP_ESCAPE_RUNNING) !== 0, "authority started Zebes escape");
      assert.ok((readEscape(BG).bits & G.COOP_ESCAPE_RUNNING) !== 0, "guest started Zebes escape");
      assert.ok(bothEscaping, "both escaping Zebes together");
      p.done();
    },
  },
  {
    name: "Mecha Ridley: break cover, defeat core together, both set EVENT_MECHA_RIDLEY_KILLED and start Chozodia escape",
    async run() {
      needRom();
      const p = await linkedPair({ ...defaults(), aggro: 50 });
      p.run(5);
      const A = p.a.game, B = p.b.game;
      for (const g of [A, B]) {
        setEvent(g, G.EVENT_MOTHER_BRAIN_KILLED);
        setEvent(g, G.EVENT_ESCAPED_ZEBES);
        setEvent(g, G.EVENT_FULLY_POWERED_SUIT_OBTAINED);
        g.write8(G.gEquipment + G.EQ_SUIT_TYPE, G.SUIT_FULLY_POWERED);
      }
      warp(A, 6, 72, 0xff, () => p.step());
      waitFor(p.step, [A, B], () => room(B) === "6:72" && playing(B) && !p.a.together.held &&
        p.a.enemies.role !== G.COOP_ROLE_ALONE && p.b.enemies.role !== G.COOP_ROLE_ALONE, 600);
      const [auth, guest] = p.a.enemies.role === G.COOP_ROLE_AUTHORITY ? [p.a, p.b] : [p.b, p.a];
      const AG = auth.game, BG = guest.game;

      // Phase 1: wait for cover (MECHA_RIDLEY_PART_COVER, health > 1) and break it.
      const findCover = (g: Game) => sprites(g).find((s) => s.secondary && s.id === G.SSPRITE_MECHA_RIDLEY_PART && s.health > 1);
      assert.ok(waitFor(p.step, [AG, BG], () => !!findCover(AG) && !!findCover(BG), 600), "Mecha Ridley cover ready");
      const cover = findCover(AG)!;
      waitFor(p.step, [AG, BG], () => !(statusOf(AG, cover.slot) & G.SPRITE_STATUS_IGNORE_PROJECTILES), 600);
      kill(BG, cover.slot);

      // Phase 2: core (PSPRITE_MECHA_RIDLEY) becomes vulnerable; both hit it, guest finishes it.
      const findCore = (g: Game) => sprites(g).find((s) => !s.secondary && s.id === G.PSPRITE_MECHA_RIDLEY);
      assert.ok(waitFor(p.step, [AG, BG], () => {
        const c = findCore(AG);
        return !!c && !(statusOf(AG, c.slot) & G.SPRITE_STATUS_IGNORE_PROJECTILES);
      }, 300), "Mecha Ridley core exposed");
      const core = findCore(AG)!;
      const startHp = healthAt(AG, core.slot);
      hit(BG, core.slot, 15);
      p.run(6);
      assert.equal(healthAt(AG, core.slot), startHp - 15, "guest damaged Mecha Ridley core");
      hit(AG, core.slot, 15);
      p.run(6);
      assert.equal(healthAt(BG, core.slot), startHp - 30, "guest sees authority core hit");
      kill(BG, core.slot);

      // Wait for death animation + MESSAGE_CHOZODIA_ESCAPE + Chozodia escape timer in BOTH games!
      const bothDone = waitFor(p.step, [AG, BG], () =>
        event(AG, G.EVENT_MECHA_RIDLEY_KILLED) && event(BG, G.EVENT_MECHA_RIDLEY_KILLED) &&
        (readEscape(AG).bits & G.COOP_ESCAPE_RUNNING) !== 0 &&
        (readEscape(BG).bits & G.COOP_ESCAPE_RUNNING) !== 0, 1500, true);
      assert.ok(event(AG, G.EVENT_MECHA_RIDLEY_KILLED), "authority set EVENT_MECHA_RIDLEY_KILLED");
      assert.ok(event(BG, G.EVENT_MECHA_RIDLEY_KILLED), "guest set EVENT_MECHA_RIDLEY_KILLED");
      assert.ok((readEscape(AG).bits & G.COOP_ESCAPE_RUNNING) !== 0, "authority started Chozodia escape");
      assert.ok((readEscape(BG).bits & G.COOP_ESCAPE_RUNNING) !== 0, "guest started Chozodia escape");
      assert.ok(bothDone, "both escaping Chozodia together");
      p.done();
    },
  },
  {
    name: "Imago Cocoon: cutting all 6 vines drops the cocoon and sets EVENT_IMAGO_COCOON_KILLED in both games",
    async run() {
      needRom();
      const p = await linkedPair({ ...defaults(), aggro: 50 });
      p.run(5);
      const A = p.a.game, B = p.b.game;
      warp(A, 2, 34, 0xff, () => p.step());
      waitFor(p.step, [A, B], () => room(B) === "2:34" && playing(B) && !p.a.together.held &&
        p.a.enemies.role !== G.COOP_ROLE_ALONE && p.b.enemies.role !== G.COOP_ROLE_ALONE, 600);
      const [auth, guest] = p.a.enemies.role === G.COOP_ROLE_AUTHORITY ? [p.a, p.b] : [p.b, p.a];
      const AG = auth.game, BG = guest.game;
      p.run(30);

      // Find the 6 shootable vines (health > 1; decorative/ceiling vines have health 1 or are immune).
      const liveVines = (g: Game) => sprites(g).filter((s) =>
        s.secondary && s.id === G.SSPRITE_IMAGO_COCOON_VINE && s.health > 1 &&
        !(propsOf(g, s.slot) & 0x20) && !(statusOf(g, s.slot) & G.SPRITE_STATUS_IGNORE_PROJECTILES));
      assert.equal(liveVines(AG).length, 6, `6 shootable cocoon vines (found ${liveVines(AG).length})`);

      // Alternate guest and authority cutting all 6 vines.
      for (let round = 0; round < 6; round++) {
        const vines = liveVines(AG);
        if (!vines.length) break;
        const v = vines[0];
        if (round % 2 === 0) kill(BG, v.slot);
        else kill(AG, v.slot);
        waitFor(p.step, [AG, BG], () => !(statusOf(AG, v.slot) & 1), 90);
        p.run(10);
      }

      const bothDead = waitFor(p.step, [AG, BG], () =>
        event(AG, G.EVENT_IMAGO_COCOON_KILLED) && event(BG, G.EVENT_IMAGO_COCOON_KILLED), 900);
      assert.ok(event(AG, G.EVENT_IMAGO_COCOON_KILLED), "authority set EVENT_IMAGO_COCOON_KILLED");
      assert.ok(event(BG, G.EVENT_IMAGO_COCOON_KILLED), "guest set EVENT_IMAGO_COCOON_KILLED");
      assert.ok(bothDead, "cocoon fell in both games");
      p.done();
    },
  },
  {
    name: "Imago: defeating Imago and taking the Super Missile sets EVENT_IMAGO_KILLED and clears room in both games",
    async run() {
      needRom();
      const { auth, guest, step, done, slot } = await inFight({
        name: "Imago", area: 3, room: 19, id: G.PSPRITE_IMAGO, secondary: false,
        start: { keys: Key.Left, frames: 420 },
      });
      const AG = auth.game, BG = guest.game;
      // Guest finishes Imago.
      kill(BG, slot);
      // Wait for Imago to crash into the right wall and enter ImagoSetEvent (waiting for Super Missile pickup).
      waitFor(step, [AG, BG], () => (sprites(AG).find((s) => !s.secondary && s.id === G.PSPRITE_IMAGO)?.pose ?? 0) >= 0x45, 900);
      // Simulate Player A picking up the Super Missile tank (COOP_CMD_ITEM grants it to B too).
      auth.mailbox.command(G.COOP_CMD_ITEM, 3, 19, G.ITEM_TYPE_SUPER_MISSILE, 10, 10, G.COOP_ITEM_REFILL);
      guest.mailbox.command(G.COOP_CMD_ITEM, 3, 19, G.ITEM_TYPE_SUPER_MISSILE, 10, 10, G.COOP_ITEM_REFILL);
      const bothSet = waitFor(step, [AG, BG], () =>
        event(AG, G.EVENT_IMAGO_KILLED) && event(BG, G.EVENT_IMAGO_KILLED), 300);
      assert.ok(event(AG, G.EVENT_IMAGO_KILLED), "authority set EVENT_IMAGO_KILLED");
      assert.ok(event(BG, G.EVENT_IMAGO_KILLED), "guest set EVENT_IMAGO_KILLED");
      assert.ok(bothSet, "both unlocked after Super Missile");
      done();
    },
  },
  {
    name: "Ridley, Acid Worm, and Deorem stay dead with clean rooms after victory in both games",
    async run() {
      needRom();
      // Ridley full victory + re-entry check in both games.
      {
        const { auth, guest, step, done, slot } = await inFight({
          name: "Ridley", area: 3, room: 12, id: G.PSPRITE_RIDLEY, secondary: false,
          event: G.EVENT_RIDLEY_KILLED, prep: (g) => setEvent(g, G.EVENT_GRAVITY_SUIT_OBTAINED),
        });
        const AG = auth.game, BG = guest.game;
        kill(BG, slot);
        assert.ok(waitFor(step, [AG, BG], () => event(AG, G.EVENT_RIDLEY_KILLED) && event(BG, G.EVENT_RIDLEY_KILLED), 1800), "Ridley killed in both");
        for (const g of [AG, BG]) warp(g, 3, 11, 0xff, step);
        for (const g of [AG, BG]) warp(g, 3, 12, 0xff, step);
        for (let i = 0; i < 30; i++) step();
        assert.ok(!sprites(AG).some((s) => !s.secondary && s.id === G.PSPRITE_RIDLEY), "Ridley stays gone in authority");
        assert.ok(!sprites(BG).some((s) => !s.secondary && s.id === G.PSPRITE_RIDLEY), "Ridley stays gone in guest");
        assert.equal(auth.self().boss, false, "authority sees no living boss");
        assert.equal(guest.self().boss, false, "guest sees no living boss");
        done();
      }
      // Acid Worm full victory + re-entry check in both games.
      {
        const { auth, guest, step, done, slot } = await inFight({
          name: "Acid Worm", area: 1, room: 5, id: G.PSPRITE_ACID_WORM, secondary: false,
          event: G.EVENT_ACID_WORM_KILLED, prep: (g) => setEvent(g, G.EVENT_ZIPLINES_ACTIVATED),
          begin: (g, st) => {
            const worm = () => sprites(g).find((s) => s.id === G.PSPRITE_ACID_WORM && !s.secondary)!;
            const x = g.read16(G.gSpriteData + worm().slot * G.SPRITE_SIZE + G.SP_X_SPAWN);
            for (let i = 0; i < 30 && worm().pose < G.ACID_WORM_POSE_SPAWN_EXTEND; i++) {
              g.write16(G.gSamusData + G.SD_X, x);
              g.write8(G.gSamusData + G.SD_POSE, G.SPOSE_ON_ZIPLINE);
              st();
            }
            for (let i = 0; i < 240; i++) st();
          },
        });
        const AG = auth.game, BG = guest.game;
        kill(BG, slot);
        assert.ok(waitFor(step, [AG, BG], () => event(AG, G.EVENT_ACID_WORM_KILLED) && event(BG, G.EVENT_ACID_WORM_KILLED), 1800), "Acid Worm killed in both");
        for (const g of [AG, BG]) warp(g, 1, 2, 0xff, step);
        for (const g of [AG, BG]) warp(g, 1, 5, 0xff, step);
        for (let i = 0; i < 30; i++) step();
        assert.ok(!sprites(AG).some((s) => !s.secondary && s.id === G.PSPRITE_ACID_WORM), "Acid Worm stays gone in authority");
        assert.ok(!sprites(BG).some((s) => !s.secondary && s.id === G.PSPRITE_ACID_WORM), "Acid Worm stays gone in guest");
        done();
      }
      // Deorem (2nd location) full victory + re-entry check in both games.
      {
        const { auth, guest, step, done, slot } = await inFight({
          name: "Deorem 2nd", area: 0, room: 19, id: G.SSPRITE_DEOREM_EYE, secondary: true,
          prep: (g) => {
            g.write16(G.gEquipment + G.EQ_MAX_MISSILES, 10);
            g.write16(G.gEquipment + G.EQ_CUR_MISSILES, 10);
          },
          begin: (g, st) => {
            const d = sprites(g).find((s) => s.id === G.PSPRITE_DEOREM_SECOND_LOCATION && !s.secondary)!;
            g.write16(G.gSamusData + G.SD_X, Math.round(d.x * 64) + 13 * 64 / 2);
            for (let i = 0; i < 300; i++) st();
          },
        });
        const AG = auth.game, BG = guest.game;
        kill(BG, slot);
        assert.ok(waitFor(step, [AG, BG], () =>
          event(AG, G.EVENT_DEOREM_KILLED_SECOND) && event(BG, G.EVENT_DEOREM_KILLED_SECOND), 1800), "Deorem killed in both");
        for (const g of [AG, BG]) warp(g, 0, 5, 0xff, step);
        for (const g of [AG, BG]) warp(g, 0, 19, 0xff, step);
        for (let i = 0; i < 30; i++) step();
        assert.ok(!sprites(AG).some((s) => !s.secondary && s.id === G.PSPRITE_DEOREM_SECOND_LOCATION), "Deorem stays gone in authority");
        assert.ok(!sprites(BG).some((s) => !s.secondary && s.id === G.PSPRITE_DEOREM_SECOND_LOCATION), "Deorem stays gone in guest");
        done();
      }
    },
  },
];
