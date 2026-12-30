// Tests that need no ROM and no emulator: settings, the protocol's input checks,
// suit colours, the progress union and the handshake.
import assert from "node:assert/strict";
import { checkSave, SAVE_SIZE, SAVE_SLOTS, slotsFor } from "../../web/src/play/saves.ts";
import type { Test } from "../test.ts";
import { ADVENTURE, defaults, step, clamp, applyLevel, enemyHealth, LEVELS, CUSTOM } from "../../web/src/settings.ts";
import { parseReliable, localPair, pump, Fast, PROTOCOL, type Helo } from "../../web/src/link/protocol.ts";
import { Direction, PROFILES, simPair } from "../../web/src/link/netsim.ts";
import { Playout, FPS } from "../../web/src/link/playout.ts";
import { WHATS_NEW, formatWhatsNew } from "../../web/src/ui/screens/changelog.ts";
import { DEFAULT_SETTINGS, sanitizeRandoSettings, type Settings as RandoSettings } from "../../web/src/rando/fill.ts";
import { recolor, type RingMsg } from "../../web/src/link/mailbox.ts";
import { suitsFor, SUIT_COLOURS } from "../../web/src/settings.ts";
import { Progress } from "../../web/src/link/progress.ts";
import { Revive, SILENCE } from "../../web/src/link/revive.ts";
import type { Presence } from "../../web/src/link/mailbox.ts";
import { EnemySync, Verdict } from "../../web/src/link/enemies.ts";
import { Together, WAIT, type TogetherMsg, type Now } from "../../web/src/link/together.ts";
import { handshake } from "../../web/src/play/lobby.ts";
import { RoomBlocks, BLOCKS_PER_MSG, CELLS_PER_MSG, type BlocksMsg, type BlocksMessage, type CellsMsg } from "../../web/src/link/room_blocks.ts";
import { readBroken, NeverReform, BROKEN_PER_MSG, type BrokenMsg } from "../../web/src/link/never_reform.ts";
import { EscapeSync, readEscape, MAX_LEFT, type EscapeMsg } from "../../web/src/link/escape.ts";
import { SharedWorld } from "../../web/src/link/world.ts";
import { KINDS, PRIVATE_EVENTS } from "../../web/src/link/world.ts";
import type { Game } from "../../web/src/core.ts";
import type { Mailbox } from "../../web/src/link/mailbox.ts";
import * as G from "../../web/src/generated/game.ts";
import { normalizeCode, newRoomCode, inviteLink, codeFromHash, relayUrl, readSignal } from "../../web/src/link/rtc.ts";
import { moduleSourceHash } from "../../tools/module_source.ts";
import type { CoopPatch } from "../../web/src/patch.ts";
import { readFileSync } from "node:fs";
import { defaultControls, loadControls, bind, resetLayout, describeBinding, keyName, GBA_KEYS, RESERVED_CODES, DEFAULT_KEYS, type KeyBindings } from "../../web/src/controls.ts";
import { Input, detectPadBrand, padConfirmBtn, padCancelBtn } from "../../web/src/ui/input.ts";
import { glyphWidth, type PromptAction } from "../../web/src/ui/glyphs.ts";
import { createWorld, migrateLegacyEntries } from "../../web/src/play/worlds.ts";
import { backupAge, looksLikeBackup, makeBackup, planRestore, readBackup, type WorldCopy } from "../../web/src/play/backup.ts";
import { worldRulesSummary } from "../../web/src/settings.ts";
import { settingRow, ALWAYS_ON } from "../../web/src/ui/setting_row.ts";
import { Key } from "../../web/src/core.ts";
import { advance, Prediction, MAX_LEAD, SNAP, type Motion } from "../../web/src/link/predict.ts";

/** An Input on a stand-in window, and a way to press keys on it. */
function fakeInput() {
  const on: Record<string, (e: unknown) => void> = {};
  const input = new Input({ addEventListener: (t: string, f: (e: unknown) => void) => (on[t] = f) } as unknown as Window);
  const key = (type: "keydown" | "keyup", code: string) => on[type]({ code, key: code, repeat: false, preventDefault() {} });
  return { input, key };
}
const codesOf = (b: KeyBindings) => Object.values(b).flat();
import { fileURLToPath } from "node:url";
import { reportSubject, reportEmail, sendReport, mailtoUrl, REPORT_EMAIL, MAX_SEND } from "../../web/src/play/report.ts";

const motion = (o: Partial<Motion> = {}): Motion => ({ x: 1000, y: 1000, vx: 0, vy: 0, xAccel: 0, xCap: 96,
  grounded: true, yAcceleration: 10, capUp: 192, capDown: 128, ...o });

export const tests: Test[] = [
  {
    name: "room codes meet on our relay (#52): a room's address, and only real signals read from it",
    run() {
      assert.equal(relayUrl("mzmc0123abcd", "wss://relay.example/"), "wss://relay.example/room/mzmc0123abcd");
      assert.match(relayUrl("mzmc0123abcd"), /^wss:\/\/.+\/room\/mzmc0123abcd$/, "a default relay, over TLS");
      const sdp = "v=0\r\na=candidate:1 1 udp 2122260223 192.0.2.1 50000 typ host\r\n";
      assert.deepEqual(readSignal(JSON.stringify({ t: "offer", id: "a1", sdp })), { t: "offer", id: "a1", sdp });
      assert.equal(readSignal(JSON.stringify({ t: "hello", id: "x", sdp })), null, "not a signal");
      assert.equal(readSignal(JSON.stringify({ t: "answer", id: "x" })), null, "no SDP");
      assert.equal(readSignal("not json"), null, "not JSON");
    },
  },
  {
    name: "predict: the game's movement run ahead: x by velocity/8, speeding up to the cap, and the air's gravity and caps",
    run() {
      assert.deepEqual(advance(motion({ vx: 96 }), 4), { x: 1048, y: 1000 });
      assert.deepEqual(advance(motion({ vx: -20 }), 2), { x: 994, y: 1000 }, "arithmetic shift: -20/8 is -3");
      assert.deepEqual(advance(motion({ vx: 80, xAccel: 8 }), 3), { x: 1000 + 10 + 11 + 12, y: 1000 }, "speeding up, to 96");
      assert.deepEqual(advance(motion({ vx: 88, xAccel: 8 }), 3), { x: 1000 + 11 + 12 + 12, y: 1000 }, "not past the cap");
      assert.deepEqual(advance(motion({ vx: -88, xAccel: -8 }), 2), { x: 1000 - 11 - 12, y: 1000 });
      // A jump: vy 40 then 30 up, then gravity takes it down; capped at 128 falling.
      assert.deepEqual(advance(motion({ vy: 40, grounded: false }), 2), { x: 1000, y: 1000 - 5 - 3 });
      assert.equal(advance(motion({ vy: -500, grounded: false }), 2).y, 1000 + 16 + 16, "falling at the cap");
      assert.equal(advance(motion({ vy: 40 }), 5).y, 1000, "on the ground, no gravity");
    },
  },
  {
    name: "predict: a right guess draws on smoothly, a wrong one is eased out, a door's jump isn't, and the lead is capped",
    run() {
      const p = new Prediction();
      // Running at 96: records a frame apart, each where the last predicted. Nothing to ease.
      p.arrive(motion({ vx: 96 }), 2);
      assert.equal(p.frame(motion({ vx: 96 }), 2).x, 1024);
      p.arrive(motion({ x: 1012, vx: 96 }), 2);
      assert.equal(p.frame(motion({ x: 1012, vx: 96 }), 2).x, 1036, "no pop");
      // They stopped: the record says 1012 still, 1036 was shown; that's eased, not jumped.
      p.arrive(motion({ x: 1012 }), 2);
      const a = p.frame(motion({ x: 1012 }), 2).x, b = p.frame(motion({ x: 1012 }), 3).x;
      assert.ok(a === 1048 && b < a && b > 1012, `where the last record had them, then eased: ${a} then ${b}`);
      for (let i = 0; i < 12; i++) p.frame(motion({ x: 1012 }), 2);
      assert.equal(p.frame(motion({ x: 1012 }), 2).x, 1012, "settled");
      p.arrive(motion({ x: 1012 + SNAP + 40 }), 2);
      assert.equal(p.frame(motion({ x: 1012 + SNAP + 40 }), 2).x, 1012 + SNAP + 40, "a door: straight there");
      assert.equal(p.stats.snapped, 1);
      assert.equal(new Prediction().frame(motion({ vx: 8 }), 100).x, 1000 + MAX_LEAD, "capped");
    },
  },
  {
    name: "every setting steps within its range and has help",
    run() {
      const v = defaults();
      for (const d of ADVENTURE) {
        assert.ok(d.help && d.help.length > 10, `${d.id} help`);
        let x = v[d.id];
        for (let i = 0; i < 50; i++) x = step(d, x, 1);
        assert.equal(clamp(d, x), x, `${d.id} up`);
        for (let i = 0; i < 100; i++) x = step(d, x, -1);
        assert.equal(clamp(d, x), x, `${d.id} down`);
      }
    },
  },
  {
    name: "World settings rows tell the truth: always-on ones aren't SOON, and can't be switched off (#56)",
    run() {
      const v = defaults();
      const row = (id: string, by?: string) => settingRow(ADVENTURE.find((d) => d.id === id)!, v[id], by);
      for (const id of ["shareMap", "shareWorld"]) {
        const r = row(id);
        assert.equal(r.tag, undefined, `${id}: not SOON`);
        assert.equal(r.value, ALWAYS_ON, id);
        assert.ok(!r.disabled && r.fixed, `${id}: readable, not adjustable`);
        assert.match(r.help!, /Always on/, id);
        assert.equal(row(id, "Ann").value, ALWAYS_ON, `${id} as a joiner sees it`);
      }
      assert.equal(row("warp").tag, "SOON", "a setting still to come is still SOON");
      assert.ok(row("warp").disabled);
      assert.equal(row("shareTanks").value, "On", "a real switch shows its value");
      assert.ok(!row("shareTanks").fixed && !row("shareTanks").tag);
    },
  },
  {
    name: "reliable messages: malformed input is dropped",
    run() {
      for (const bad of ["", "{", "null", "[]", '{"t":"nope"}', '{"t":"chat","text":5}', "x".repeat(20000)]) {
        assert.equal(parseReliable(bad), null, bad.slice(0, 20));
      }
      assert.deepEqual(parseReliable('{"t":"start"}'), { t: "start" });
    },
  },
  {
    name: "local link delivers in order on pump",
    run() {
      const [a, b] = localPair();
      const got: number[] = [];
      b.onFast = (d) => got.push(d[1]);
      for (let i = 0; i < 5; i++) a.sendFast(new Uint8Array([Fast.PRES, i]));
      assert.deepEqual(got, []);
      pump(b);
      assert.deepEqual(got, [0, 1, 2, 3, 4]);
      let closed = "";
      b.onClose = (r) => (closed = r);
      a.close("bye");
      assert.equal(closed, "bye");
      assert.equal(b.open, false);
    },
  },
  {
    name: "room codes are six characters from the unambiguous alphabet",
    run() {
      for (let i = 0; i < 200; i++) {
        const c = newRoomCode();
        assert.match(c, /^[A-HJ-NP-Z2-9]{6}$/);
        assert.equal(normalizeCode(c.toLowerCase()), c);
      }
      assert.equal(normalizeCode(" ab-c 12o "), normalizeCode("ABC12O"));
    },
  },
  {
    // The patch is committed (GitHub can't build it: that needs the ROM), so check it's current.
    name: "the committed patch is built from these sources",
    run() {
      const root = fileURLToPath(new URL("../..", import.meta.url));
      const patch = JSON.parse(readFileSync(`${root}/web/public/coop.patch.json`, "utf8")) as CoopPatch;
      assert.equal(patch.source, moduleSourceHash(root), "module/ changed since the patch was built: run module/build.sh");
    },
  },
  {
    name: "a join link carries the room code, and only a real code joins",
    run() {
      const code = newRoomCode();
      const link = inviteLink(code, "https://example.org/mzm-coop/#OLDOLD");
      assert.equal(link, `https://example.org/mzm-coop/#${code}`);
      assert.equal(codeFromHash(new URL(link).hash), code);
      assert.equal(codeFromHash("#" + code.toLowerCase()), code);
      for (const h of ["", "#", "#ABC", "#ABCDEFG", "#ABCDE0", "#settings"]) assert.equal(codeFromHash(h), null, h);
    },
  },
  {
    name: "suit colours change only warm armour colours, and stay in range",
    run() {
      const visor = (3 << 10) | (31 << 5) | 0; // green
      const grey = (16 << 10) | (16 << 5) | 16;
      const gold = (0 << 10) | (20 << 5) | 26, red = (0 << 10) | (5 << 5) | 28;
      for (const s of SUIT_COLOURS) {
        assert.equal(recolor(visor, s.code), visor, `${s.label} keeps the visor`);
        assert.equal(recolor(grey, s.code), grey, `${s.label} keeps greys`);
        assert.equal(recolor(0, s.code), 0);
        for (let c = 0; c < 0x10000; c += 61) assert.ok(recolor(c, s.code) <= 0xffff);
      }
      assert.equal(recolor(gold, 0), gold);
      assert.notEqual(recolor(gold, SUIT_COLOURS[1].code), gold, "Fusion changes gold");
      assert.notEqual(recolor(red, SUIT_COLOURS[1].code), red, "Fusion changes red");
    },
  },
  {
    name: "matching suit colours: the junior shows the next, both sides agree",
    run() {
      for (let a = 0; a < SUIT_COLOURS.length; a++) for (let b = 0; b < SUIT_COLOURS.length; b++) {
        const [s1, p1] = suitsFor(a, b, true);
        const [s2, p2] = suitsFor(b, a, false);
        assert.equal(s1, p2, "senior's own = what the junior shows for them");
        assert.equal(p1, s2, "junior's own = what the senior shows for them");
        assert.notEqual(s1, p1, "never the same");
      }
    },
  },
  {
    name: "reliable messages: progress messages are checked field by field",
    run() {
      assert.ok(parseReliable(JSON.stringify({ t: "item", area: 0, room: 1, type: 1, x: 13, y: 7 })));
      assert.equal(parseReliable(JSON.stringify({ t: "item", area: 0, room: 1, type: 1, x: 300, y: 7 })), null);
      assert.equal(parseReliable(JSON.stringify({ t: "abil", bits: [1, 2, 3] })), null);
      assert.equal(parseReliable(JSON.stringify({ t: "sync", items: [[0, 1, 1, 13]], bits: [0, 0, 0, 0] })), null);
      assert.ok(parseReliable(JSON.stringify({ t: "sync", items: [[0, 1, 1, 13, 7]], bits: [0, 0, 0, 0] })));
      for (const old of ["gain", "loc"]) assert.equal(parseReliable(JSON.stringify({ t: old })), null, old);
    },
  },
  {
    name: "progress is a union: repeats, echoes and resyncs add nothing twice",
    run() {
      const cmds: RingMsg[] = [];
      let events: RingMsg[] = [];
      const mb = {
        command: (type: number, ...args: number[]) => cmds.push({ type, args }),
        events: () => events.splice(0),
        flush: () => {},
      } as never;
      const rules = { shareTanks: 1, shareAbilities: 1, refillBoth: 0 };
      const p = new Progress();
      const sent: unknown[] = [];
      p.send = (m) => sent.push(m);
      p.step(mb, G.GM_INGAME, rules);
      assert.equal(cmds.shift()?.type, G.COOP_CMD_SESSION, "a file starting resets the module's reports");
      // The partner's tank, three ways: live, again, and in a sync.
      const item = { t: "item", area: 0, room: 1, type: 1, x: 13, y: 7 } as const;
      p.receive(item, mb, rules);
      p.receive(item, mb, rules);
      p.receive({ t: "sync", items: [[0, 1, 1, 13, 7]], bits: [0, 0, 0, 0] }, mb, rules);
      assert.equal(cmds.filter((c) => c.type === G.COOP_CMD_ITEM).length, 1, "given to the game once");
      // The module reports it back as ours (it is now in our list): not sent back.
      events = [{ type: G.COOP_EV_ITEM, args: [0, 1, 1, 13, 7, 0, 0] }];
      p.step(mb, G.GM_INGAME, rules);
      assert.equal(sent.length, 0, "no echo");
      // Our own find goes out once, however often the module reports it.
      events = [{ type: G.COOP_EV_ITEM, args: [0, 2, 2, 3, 4, 0, 0] }, { type: G.COOP_EV_ITEM, args: [0, 2, 2, 3, 4, 0, 0] }];
      p.step(mb, G.GM_INGAME, rules);
      assert.equal(sent.length, 1);
      // Abilities only grow: a loss (the Zero Suit) isn't sent.
      events = [{ type: G.COOP_EV_ABILITIES, args: [1, 1, 64, 64, 0, 0, 0] }];
      p.step(mb, G.GM_INGAME, rules);
      events = [{ type: G.COOP_EV_ABILITIES, args: [0, 0, 0, 0, 0, 0, 0] }];
      p.step(mb, G.GM_INGAME, rules);
      assert.equal(sent.length, 2, "the gain went, the loss didn't");
      // Title, then a file again: the partner's tank goes in again; the pause screen doesn't count.
      cmds.length = 0;
      p.step(mb, G.GM_MAP_SCREEN, rules);
      p.step(mb, G.GM_INGAME, rules);
      assert.equal(cmds.length, 0, "back from pause: nothing");
      p.step(mb, G.GM_TITLE, rules);
      p.step(mb, G.GM_INGAME, rules);
      assert.deepEqual(cmds.map((c) => c.type), [G.COOP_CMD_SESSION, G.COOP_CMD_ITEM]);
    },
  },
  {
    name: "progress: with sharing off, nothing goes and nothing comes",
    run() {
      const cmds: RingMsg[] = [];
      const events: RingMsg[] = [{ type: G.COOP_EV_ITEM, args: [0, 2, 2, 3, 4, 0, 0] }, { type: G.COOP_EV_ABILITIES, args: [1, 1, 0, 0, 0, 0, 0] }];
      const mb = { command: (type: number, ...args: number[]) => cmds.push({ type, args }), events: () => events.splice(0), flush: () => {} } as never;
      const rules = { shareTanks: 0, shareAbilities: 0, refillBoth: 0 };
      const p = new Progress();
      const sent: unknown[] = [];
      p.send = (m) => sent.push(m);
      p.step(mb, G.GM_INGAME, rules);
      p.receive({ t: "item", area: 0, room: 1, type: 1, x: 13, y: 7 }, mb, rules);
      p.receive({ t: "abil", bits: [1, 1, 0, 0] }, mb, rules);
      assert.equal(sent.length, 0);
      assert.deepEqual(cmds.map((c) => c.type), [G.COOP_CMD_SESSION]);
      assert.deepEqual(p.syncMessage(rules), { t: "sync", items: [], bits: [0, 0, 0, 0] });
    },
  },
  {
    name: "handshake: a joiner on another randomizer seed may switch to the host's, and the host waits for it (D66)",
    async run() {
      const helo = (rom: string, host: boolean, rando?: string) => ({ t: "helo", v: PROTOCOL, rom, name: host ? "H" : "J", suit: 0, host, ...(rando ? { rando } : {}) }) as const;
      // The host plays seed "Zebes"; the joiner the plain game, and agrees to switch.
      // Each side settles (or fails) within half a second, so a broken handshake fails here rather than hanging.
      const settled = <T,>(p: Promise<T>): Promise<T> => Promise.race([p,
        new Promise<never>((_, no) => setTimeout(() => no(new Error("never settled")), 500))]);
      const [a, b] = localPair();
      let asked: string | undefined = "never";
      const hostSide = settled(handshake(a, helo("seedrom", true, "Zebes"), 1000)).then((h) => h, (err: Error) => err);
      const joinSide = settled(handshake(b, helo("plainrom", false), 1000, async (theirs) => {
        asked = theirs.rando;
        return helo("seedrom", false, "Zebes");
      })).then((h) => h, (err: Error) => err);
      for (let i = 0; i < 5; i++) {
        pump(a);
        pump(b);
        await new Promise((r) => setTimeout(r, 0));
      }
      assert.equal(asked, "Zebes", "the joiner was offered the host's seed");
      assert.equal((await joinSide as Helo).rando, "Zebes");
      assert.equal((await hostSide as Helo).rom, "seedrom", "the host took the joiner's second HELO");
      // Declined: the joiner is told which seed, and the host keeps waiting (no error yet).
      const [c, d] = localPair();
      void handshake(c, helo("seedrom", true, "Zebes"), 1000).catch(() => {});
      const declined = settled(handshake(d, helo("plainrom", false), 1000, async () => null)).then(() => null, (err: Error) => err);
      for (let i = 0; i < 3; i++) {
        pump(c);
        pump(d);
        await new Promise((r) => setTimeout(r, 0));
      }
      assert.match(String((await declined)?.message), /randomizer seed Zebes/);
      c.close();
      // Same seed, different files (a ROM randomized elsewhere): refused as before.
      const [e, f] = localPair();
      const odd = handshake(e, helo("x", false, "S"), 1000, async () => assert.fail("not a seed difference"));
      f.sendReliable(helo("y", true, "S"));
      pump(e);
      await assert.rejects(odd, /different files/);
      assert.equal(parseReliable(JSON.stringify(helo("r", true, "x".repeat(65)))), null, "a seed name is short");
    },
  },
  {
    name: "saves: each randomizer seed's are its own, and the plain game's stay where they were",
    run() {
      assert.equal(slotsFor(null), SAVE_SLOTS);
      const a = slotsFor("Zebes-Chozo"), b = slotsFor("Other seed");
      assert.equal(a.length, SAVE_SLOTS.length);
      const keys = new Set([...SAVE_SLOTS, ...a, ...b].map((s) => s.key));
      assert.equal(keys.size, SAVE_SLOTS.length * 3, "no two share a key");
      assert.ok(a.every((s) => !s.oldKeys), "a seed never reads the plain game's old keys");
      assert.equal(b[1].file, "mzm-coop-Other_seed-solo.sav");
    },
  },
  {
    name: "handshake refuses a different ROM or version, and a closed link",
    async run() {
      const helo = (rom: string, v = PROTOCOL) => ({ t: "helo", v, rom, name: "x", suit: 0, host: false }) as const;
      const tryPair = async (theirs: ReturnType<typeof helo>) => {
        const [a, b] = localPair();
        b.onReliable = () => {};
        const pending = handshake(a, helo("same"), 1000);
        b.sendReliable(theirs);
        pump(a);
        return pending;
      };
      assert.equal((await tryPair(helo("same"))).rom, "same");
      await assert.rejects(tryPair(helo("other")), /different files/);
      await assert.rejects(tryPair(helo("same", 99)), /different versions/);
      const [a, b] = localPair();
      const p = handshake(a, helo("same"), 1000);
      b.close("gone");
      await assert.rejects(p, /gone/);
    },
  },
  {
    name: "struct sizes: the module's view of each game struct matches the game's",
    run() {
      // agbcc (the game) pads every struct to a multiple of 4; GCC (the module) doesn't.
      // Fields line up either way, so a single object only differs in tail padding, but a
      // table must be stepped by the game's stride (module.h COOP_DOOR_STRIDE).
      const pad = (n: number) => (n + 3) & ~3;
      const want: [string, number, number][] = [
        // [game object, GCC struct size, count]
        ["gEquipment", G.EQUIPMENT_SIZE, 1],
        ["gSamusData", G.SAMUS_DATA_SIZE, 1],
        ["gSamusPhysics", G.SAMUS_PHYSICS_SIZE, 1],
        ["gSpriteData", G.SPRITE_SIZE, G.SPRITE_SLOTS],
        ["gProjectileData", G.PROJECTILE_SIZE, 16],
        ["sTankIncreaseAmount", G.TANK_LIST_SIZE, 3],
        ["gBgPointersAndDimensions", G.BG_POINTERS_SIZE, 1],
        ["gTilemapAndClipPointers", G.TILEMAP_CLIP_SIZE, 1],
        ["gHatchData", G.HATCH_SIZE, G.HATCH_SLOTS],
      ];
      for (const [name, size, count] of want) {
        assert.equal(G.GAME_SIZES[name], pad(size) * count, `${name}: ${count} x ${size} bytes in GCC`);
        if (count > 1) assert.equal(size, pad(size), `${name}'s stride differs: step it by ${pad(size)}`);
      }
      assert.equal(G.DOOR_STRIDE, pad(G.DOOR_SIZE), "module.h COOP_DOOR_STRIDE is a struct Door as the game lays it out");
      assert.equal(G.GAME_SIZES.sBrinstarDoors % G.DOOR_STRIDE, 0, "the door tables step by DOOR_STRIDE");
    },
  },
  {
    name: "enemies: the one in the room longer is its authority, until one leaves",
    run() {
      const roles: number[] = [];
      const mb = { setEnemies: (role: number) => roles.push(role), frame: 0, boss: { here: false, target: 0 } } as never;
      const game = { readBytes: () => new Uint8Array(G.SPRITE_SLOTS * G.SPRITE_SIZE), read8: () => 0 } as never;
      const rules = 200;
      const at = (room: number) => ({ valid: true, area: 0, room, x: 0, y: 0, camX: 0, camY: 0, boss: false, dying: false, fallen: false, bossEvents: 0 });
      const senior = new EnemySync(), junior = new EnemySync();
      // The junior has been in room 4 for 100 frames when the senior arrives.
      for (let i = 0; i < 100; i++) junior.step(game, mb, at(4), at(3), 0, Verdict.APART, false, rules);
      senior.step(game, mb, at(4), at(4), junior.roomAge, Verdict.APART, true, rules);
      assert.equal(senior.verdict, Verdict.JUNIOR);
      assert.equal(senior.role, G.COOP_ROLE_GUEST);
      junior.step(game, mb, at(4), at(4), senior.roomAge, senior.verdict, false, rules);
      assert.equal(junior.role, G.COOP_ROLE_AUTHORITY);
      // However long the senior then stays, the verdict holds while they are together.
      for (let i = 0; i < 300; i++) senior.step(game, mb, at(4), at(4), 0, Verdict.APART, true, rules);
      assert.equal(senior.role, G.COOP_ROLE_GUEST, "sticky while together");
      // The junior leaves: both alone.
      senior.step(game, mb, at(4), at(5), 0, Verdict.APART, true, rules);
      assert.equal(senior.role, G.COOP_ROLE_ALONE);
      junior.step(game, mb, at(5), at(4), 0, Verdict.APART, false, rules);
      assert.equal(junior.role, G.COOP_ROLE_ALONE);
    },
  },
  {
    name: "enemies: hits and snapshots from the wire are checked",
    run() {
      assert.ok(parseReliable(JSON.stringify({ t: "hit", a: [2, 31, 2, 0, 1, 0, 4] })));
      assert.equal(parseReliable(JSON.stringify({ t: "hit", a: [2, 31, 2, 0, 1, 0] })), null);
      assert.equal(parseReliable(JSON.stringify({ t: "hit", a: [2, 31, 2, 0, 1, 0, 999] })), null);
      const e = new EnemySync();
      const snap = (mask: number, sprites: number, seq = 5) => {
        const d = new Uint8Array(13 + sprites * G.SPRITE_SIZE);
        d[0] = Fast.SNAP;
        d[1] = seq;
        d.set([mask & 0xff, (mask >> 8) & 0xff, (mask >> 16) & 0xff, mask >>> 24], 9);
        return d;
      };
      const taken = () => (e as unknown as { incoming: Uint8Array | null }).incoming;
      e.receiveSnapshot(snap(0b101, 1), G.SPRITE_SIZE);
      assert.equal(taken(), null, "length must match the mask");
      e.receiveSnapshot(snap(1 << 30, 1), G.SPRITE_SIZE);
      assert.equal(taken(), null, "no slot past the game's 24");
      e.receiveSnapshot(snap(0b101, 2), G.SPRITE_SIZE);
      assert.ok(taken());
      const first = taken();
      e.receiveSnapshot(snap(0b1, 1, 4), G.SPRITE_SIZE);
      assert.equal(taken(), first, "an older one is dropped");
    },
  },
  {
    name: "together: a pull is a small, checked message",
    run() {
      assert.ok(parseReliable(JSON.stringify({ t: "pull", a: [1, 72, 5] })));
      assert.equal(parseReliable(JSON.stringify({ t: "pull", a: [1, 72] })), null);
      assert.equal(parseReliable(JSON.stringify({ t: "pull", a: [1, 72, 300] })), null);
      assert.ok(parseReliable(JSON.stringify({ t: "pulled", ok: false })));
      assert.equal(parseReliable(JSON.stringify({ t: "pulled", ok: 1 })), null);
    },
  },
  {
    name: "together: a boss room pulls the partner in, and the game waits for them (or not for ever)",
    run() {
      const sent: TogetherMsg[] = [];
      const t = new Together();
      t.send = (m) => sent.push(m);
      const mb = {} as never;
      const at = (room: number, boss = false, valid = true) => ({ valid, area: 1, room, x: 0, y: 0, camX: 0, camY: 0, boss, dying: false, fallen: false, bossEvents: 0 });
      const now = (me: ReturnType<typeof at>, partner: ReturnType<typeof at> | null, scene = 0, partnerScene = 0): Now =>
        ({ scene, me, partner, partnerScene, area: 1, door: 72 });
      t.step(now(at(29), at(29)), mb, true);
      assert.equal(sent.length, 0, "no boss: nothing");
      t.step(now(at(30, true), at(29)), mb, true);
      assert.deepEqual(sent, [{ t: "pull", a: [1, 72, 0] }], "into Kraid's room by door 72");
      assert.ok(t.held, "and waits");
      t.step(now(at(30, true), at(29, false, false)), mb, false);
      assert.ok(t.held, "still on the way");
      t.receive({ t: "pulled", ok: true });
      t.step(now(at(30, true), at(30)), mb, false);
      assert.ok(!t.held, "here: on we go");
      // Pausing in the room isn't coming in again.
      t.step(now(at(30, true, false), at(30)), mb, true);
      t.step(now(at(30, true), at(28)), mb, true);
      assert.equal(sent.length, 1, "no second pull");
      // Out and back in: a pull, which a busy partner turns down.
      t.step(now(at(29), at(28)), mb, true);
      t.step(now(at(30, true), at(28)), mb, true);
      assert.ok(t.held);
      t.receive({ t: "pulled", ok: false });
      assert.ok(!t.held, "turned down: on alone");
      // A partner who never answers: the wait ends.
      t.step(now(at(29), at(28)), mb, true);
      t.step(now(at(30, true), at(28)), mb, true);
      for (let i = 0; i < WAIT.answer && t.held; i++) t.step(now(at(30, true), at(28)), mb, false);
      assert.ok(!t.held, "the wait has a limit");
      // No partner at all: no pull.
      const n = sent.length;
      t.step(now(at(29), null), mb, true);
      t.step(now(at(30, true), null), mb, true);
      assert.equal(sent.length, n);
    },
  },
  {
    name: "together: a pulled player goes once in play, unless in their own fight or scene",
    run() {
      const sent: TogetherMsg[] = [];
      const cmds: number[][] = [];
      const t = new Together();
      t.send = (m) => sent.push(m);
      const mb = { command: (...a: number[]) => cmds.push(a) } as never;
      const me = (valid: boolean, boss = false) => ({ valid, area: 0, room: 4, x: 0, y: 0, camX: 0, camY: 0, boss, dying: false, fallen: false, bossEvents: 0 });
      const partner = { ...me(true), area: 1, room: 30 };
      const now = (m: ReturnType<typeof me>, scene = 0): Now => ({ scene, me: m, partner, partnerScene: 0, area: 0, door: 3 });
      t.step(now(me(true)), mb, true);
      t.receive({ t: "pull", a: [1, 72, 5] });
      t.step(now(me(false)), mb, true);
      assert.equal(cmds.length, 0, "mid-door: wait for play");
      t.step(now(me(true)), mb, true);
      assert.deepEqual(cmds, [[G.COOP_CMD_WARP, 1, 0xff, 72, 5]], "warped, with the scene");
      assert.deepEqual(sent, [{ t: "pulled", ok: true }]);
      // It doesn't pull the puller back into the scene the pull started.
      t.step(now(me(false), 5), mb, true);
      assert.equal(sent.length, 1, "no pull back");
      t.step(now(me(true)), mb, true);
      // In our own boss fight: no.
      t.receive({ t: "pull", a: [1, 72, 0] });
      t.step(now(me(true, true)), mb, true);
      assert.deepEqual(sent.at(-1), { t: "pulled", ok: false });
      // In a scene of our own: no.
      t.receive({ t: "pull", a: [1, 72, 0] });
      t.step(now(me(false), G.CUTSCENE_RIDLEY_IN_SPACE), mb, true);
      assert.deepEqual(sent.at(-1), { t: "pulled", ok: false });
      assert.equal(cmds.length, 1);
    },
  },
  {
    name: "together: at a shared scene's end, the first out waits for the other",
    run() {
      const t = new Together();
      t.send = () => {};
      const p = { valid: false, area: 1, room: 30, x: 0, y: 0, camX: 0, camY: 0, boss: false, dying: false, fallen: false, bossEvents: 0 };
      const now = (scene: number, partnerScene: number): Now => ({ scene, me: p, partner: p, partnerScene, area: 1, door: 72 });
      const K = G.CUTSCENE_KRAID_RISING;
      t.step(now(K, K), {} as never, true);
      assert.ok(!t.held, "both in it: nothing to wait for");
      t.step(now(0, K), {} as never, true);
      assert.ok(t.held, "ours ended first");
      t.step(now(0, K), {} as never, false);
      assert.ok(t.held);
      t.step(now(0, 0), {} as never, false);
      assert.ok(!t.held, "theirs ended: on together");
      // A scene of one's own (the intro) is never waited for.
      t.step(now(G.CUTSCENE_INTRO_TEXT, 0), {} as never, true);
      t.step(now(0, 0), {} as never, true);
      assert.ok(!t.held);
    },
  },
  {
    name: "difficulty: a level sets enemy health, damage taken and aggro (SOTN Co-op D213); Custom keeps yours",
    run() {
      const v = defaults();
      assert.equal(v.level, 1, "Medium by default");
      assert.deepEqual([v.enemyHp, v.damageTaken, v.aggro], [100, 100, 50]);
      const want = [[50, 50], [100, 100], [150, 150], [200, 200]];
      LEVELS.forEach((_, level) => {
        const x = applyLevel({ ...defaults(), level, enemyHp: 375, damageTaken: 25 });
        assert.deepEqual([x.enemyHp, x.damageTaken, x.aggro], [...want[level], 50], `level ${level}`);
      });
      const c = applyLevel({ ...defaults(), level: CUSTOM, enemyHp: 375, damageTaken: 25, aggro: 90 });
      assert.deepEqual([c.enemyHp, c.damageTaken, c.aggro], [375, 25, 90], "Custom: as set");
    },
  },
  {
    name: "difficulty: enemy health is per player, times the players (1, 2, 2.75, 3.5)",
    run() {
      const medium = applyLevel({ ...defaults(), level: 1 }), hard = applyLevel({ ...defaults(), level: 2 });
      assert.deepEqual([1, 2, 3, 4].map((n) => enemyHealth(medium, n)), [100, 200, 275, 350]);
      assert.equal(enemyHealth(hard, 2), 300);
      assert.equal(enemyHealth(applyLevel({ ...defaults(), level: 0 }), 2), 100, "Easy with a partner: the game's own");
      assert.equal(enemyHealth(medium, 0), 100, "never fewer than one");
    },
  },
  {
    name: "joint saves: background positions are one block (module/save.c walks them so)",
    run() {
      const bg = [G.gBg0XPosition, G.gBg0YPosition, G.gBg1XPosition, G.gBg1YPosition, G.gBg2XPosition, G.gBg2YPosition, G.gBg3XPosition, G.gBg3YPosition];
      bg.forEach((a, i) => assert.equal(a, G.gBg0XPosition + 2 * i, `layer value ${i}`));
    },
  },
  {
    name: "joint saves: a save is a small, checked message",
    run() {
      const ok = { t: "saved", a: [0, 34], bg: [1, 2, 3, 4, 5, 6, 7, 8], r: 1 };
      assert.deepEqual(parseReliable(JSON.stringify(ok)), ok);
      for (const bad of [{ ...ok, a: [0] }, { ...ok, bg: [1, 2] }, { ...ok, bg: [1, 2, 3, 4, 5, 6, 7, 70000] }, { ...ok, r: 2 }, { ...ok, r: undefined }, { t: "saved", a: [0, 34] }])
        assert.equal(parseReliable(JSON.stringify(bad)), null, JSON.stringify(bad));
    },
  },
  {
    name: "save files (D41): a .sav is checked before it replaces a save",
    run() {
      const save = new Uint8Array(SAVE_SIZE);
      save.set(new TextEncoder().encode("ZERO_MISSION_010"), 0x1000);
      const ok = checkSave(save);
      assert.ok("save" in ok && ok.save.length === SAVE_SIZE, "a save");
      const big = new Uint8Array(2 * SAVE_SIZE);
      big.set(save);
      const bigOk = checkSave(big);
      assert.ok("save" in bigOk && bigOk.save.length === SAVE_SIZE, "a bigger file: its first 32 KB");
      assert.ok("error" in checkSave(save.slice(0, SAVE_SIZE - 1)), "too small");
      assert.ok("error" in checkSave(new Uint8Array(SAVE_SIZE)), "no save files in it");
      const late = new Uint8Array(2 * SAVE_SIZE);
      late.set(new TextEncoder().encode("ZERO_MISSION_010"), SAVE_SIZE + 4);
      assert.ok("error" in checkSave(late), "the mark only past the save");
      assert.deepEqual(new Set(SAVE_SLOTS.map((s) => s.key)).size, SAVE_SLOTS.length, "one key a slot");
    },
  },
  {
    name: "backup (D75): every world comes back whole, a damaged file restores nothing, and newer progress is never replaced unasked",
    run() {
      const sram = (seed: number) => Uint8Array.from({ length: SAVE_SIZE }, (_, i) => (i * 31 + seed) & 255);
      const rando = { seed: "Zebes-Chozo", settings: { ...DEFAULT_SETTINGS, logic: "advanced", walljumps: false } as RandoSettings };
      const couch: WorldCopy = { world: createWorld({ name: "Couch é", worldSettings: { ...defaults(), revive: 0 }, fileSlot: 2 }), sram: sram(1), sram2: sram(2) };
      const seeded: WorldCopy = { world: createWorld({ name: "Seed", rando, worldId: "a host's: any text!" }), sram: sram(3) };
      const fresh: WorldCopy = { world: createWorld({ name: "Not played" }) };
      const all = [couch, seeded, fresh];
      const file = makeBackup(all);
      const back = readBackup(file);
      assert.ok("copies" in back);
      assert.deepEqual(back.copies.map((c) => c.world), all.map((c) => c.world), "settings, seed, file slot and dates");
      assert.deepEqual(back.copies.map((c) => [c.sram, c.sram2]), all.map((c) => [c.sram, c.sram2]), "both players' saves");

      // Not ours, cut short, one character changed, or a newer format: refused whole.
      assert.ok(!looksLikeBackup(sram(1)) && "error" in readBackup(sram(1)), "a .sav isn't a backup");
      assert.ok("error" in readBackup(file.slice(0, file.length - 500)), "cut short");
      const text = new TextDecoder().decode(file), at = text.indexOf('"sram":"') + 100;
      const bytes = (s: string) => new TextEncoder().encode(s);
      assert.ok("error" in readBackup(bytes(text.slice(0, at) + (text[at] === "A" ? "B" : "A") + text.slice(at + 1))), "one character changed");
      assert.ok("error" in readBackup(bytes(text.replace('"format":1', '"format":2'))), "a newer format");
      assert.ok("error" in readBackup(makeBackup([{ world: { ...fresh.world, id: "x:sram" } }])), "an id that would be another key");
      assert.ok("error" in readBackup(makeBackup([fresh, fresh])), "the same world twice");

      const names = (here: WorldCopy[]) => {
        const p = planRestore(here, back.copies);
        return [p.add, p.differ, p.same].map((l) => l.map((c) => c.world.name));
      };
      assert.deepEqual(names([]), [["Couch é", "Seed", "Not played"], [], []], "a new browser: all");
      assert.deepEqual(names(all), [[], [], ["Couch é", "Seed", "Not played"]], "nothing changed");
      assert.deepEqual(names([{ ...couch, sram2: sram(9) }, { world: seeded.world }, { ...fresh, sram: sram(5) }]),
        [["Seed"], ["Couch é"], ["Not played"]], "player 2 went on; one lost its save; one only played here");
      assert.equal(backupAge(undefined), "Never backed up");
      assert.equal(backupAge(1, 86_400_001 * 3), "Last: 3 days ago");
    },
  },
  {
    name: "revive: up beside the partner, down while they fight a boss, over when both fall (D38)",
    run() {
      const P = (o: Partial<Presence> = {}): Presence => ({ valid: true, area: 0, room: 4, x: 0, y: 0, camX: 0, camY: 0, boss: false, dying: false, fallen: false, bossEvents: 0, ...o });
      const fallen = P({ valid: false, dying: true, fallen: true });
      const r = new Revive();
      const d = (me: Presence, partner: Presence | null, revive = true, partnerAge = 0) => r.step({ me, partner, partnerAge, revive });
      assert.equal(d(P(), P()), G.COOP_DEATH_GAME_OVER, "up: nothing to hold");
      assert.equal(d(P({ valid: false, dying: true }), P()), G.COOP_DEATH_HOLD, "dying: hold, until the death has played");
      assert.equal(d(fallen, P({ boss: true })), G.COOP_DEATH_HOLD, "partner in a boss fight: stay down");
      assert.equal(d(fallen, P({ valid: false })), G.COOP_DEATH_HOLD, "partner mid-door: wait");
      assert.equal(d(fallen, P()), G.COOP_DEATH_REVIVE, "fight over: up");
      assert.equal(d(fallen, P(), false), G.COOP_DEATH_HOLD, "revives off: stay down");
      assert.equal(d(fallen, P({ valid: false, dying: true })), G.COOP_DEATH_GAME_OVER, "both down: over");
      d(fallen, P({ boss: true })); // heard last standing, in a fight
      assert.equal(d(fallen, null, true, 60), G.COOP_DEATH_HOLD, "a partner a second quiet: still waited for");
      d(fallen, P());
      assert.equal(d(fallen, null, true, 60), G.COOP_DEATH_REVIVE, "a partner a second quiet: still there");
      assert.equal(d(fallen, null, true, SILENCE), G.COOP_DEATH_GAME_OVER, "a partner ten seconds gone: over");
      const solo = new Revive();
      assert.equal(solo.step({ me: fallen, partner: null, partnerAge: Infinity, revive: true }), G.COOP_DEATH_GAME_OVER, "alone: over");
    },
  },
  {
    name: "boss room blocks (D42): the guest sends its game only the blocks that differ, and only in that room",
    async run() {
      // A room 3 × 2 blocks: background 1 and clipdata maps in a fake game's memory.
      const room = (bg1: number[], clip: number[]) => {
        const mem = new Map<number, number>();
        const w16 = (a: number, v: number) => { mem.set(a, v & 0xff); mem.set(a + 1, v >> 8); };
        const w32 = (a: number, v: number) => { w16(a, v & 0xffff); w16(a + 2, v >>> 16); };
        const P = G.gBgPointersAndDimensions;
        w32(P + 8, 0x02010000); w16(P + 12, 3); w16(P + 14, 2);
        w32(P + 24, 0x02020000); w16(P + 28, 3); w16(P + 30, 2);
        bg1.forEach((v, i) => w16(0x02010000 + 2 * i, v));
        clip.forEach((v, i) => w16(0x02020000 + 2 * i, v));
        const r8 = (a: number) => mem.get(a) ?? 0;
        return {
          read16: (a: number) => r8(a) | (r8(a + 1) << 8),
          read32: (a: number) => (r8(a) | (r8(a + 1) << 8) | (r8(a + 2) << 16) | (r8(a + 3) << 24)) >>> 0,
          readBytes: (a: number, n: number) => Uint8Array.from({ length: n }, (_, i) => r8(a + i)),
        } as unknown as Game;
      };
      const me = { valid: true, area: 3, room: 12, boss: true } as Presence;
      const sent: unknown[] = [];
      const authority = new RoomBlocks();
      authority.send = (m) => sent.push(JSON.parse(JSON.stringify(m)));
      // The authority's room: the fight broke block 1's floor (both maps) and changed block 4's clipdata only.
      authority.receive({ t: "blocks?", a: [3, 12] }, room([5, 0, 7, 8, 9, 10], [0x10, 0, 0x10, 0x10, 0x8000, 0x10]), null as unknown as Mailbox, me);
      assert.equal(sent.length, 1, "one part for a small room");
      const msg = sent[0] as BlocksMsg;
      assert.ok(parseReliable(JSON.stringify(msg)), "a valid message");
      assert.ok(BLOCKS_PER_MSG * 4 * 4 / 3 < 16 * 1024, "a full part fits a reliable message");
      const cmds: number[][] = [];
      const mailbox = { command: (...a: number[]) => cmds.push(a) } as unknown as Mailbox;
      const guest = new RoomBlocks();
      guest.receive(msg, room([5, 6, 7, 8, 9, 10], [0x10, 0x10, 0x10, 0x10, 0x10, 0x10]), mailbox, me);
      assert.deepEqual(cmds, [[G.COOP_CMD_BLOCK, 1, 0, 0, 0, 0, 0, 12], [G.COOP_CMD_BLOCK, 1, 1, 9, 0, 0, 0x80, 12]],
        "block 1 (both maps) and block 4 (its clipdata), as x, y, bg1, clipdata, room");
      cmds.length = 0;
      guest.receive(msg, room([5, 6, 7, 8, 9, 10], [0x10, 0x10, 0x10, 0x10, 0x10, 0x10]), mailbox, { ...me, room: 13 });
      assert.equal(cmds.length, 0, "not in that room any more: nothing");
      // Checked from the wire.
      for (const bad of [{ ...msg, a: [3] }, { ...msg, w: 0 }, { ...msg, w: 300 }, { ...msg, bg1: 5 }, { t: "blocks?", a: [1, 999] }]) {
        assert.equal(parseReliable(JSON.stringify(bad)), null, JSON.stringify(bad).slice(0, 60));
      }
    },
  },
  {
    name: "shared world (D43): a world message names real words only, and a file's own events stay out",
    async run() {
      const ok = (w: unknown) => parseReliable(JSON.stringify({ t: "world", w })) !== null;
      assert.ok(ok([[G.COOP_WORLD_EVENTS, 7, 0xffffffff], [G.COOP_WORLD_MAP, G.WORLD_AREAS * G.MINIMAP_SIZE - 1, 1]]));
      assert.ok(!ok([[G.COOP_WORLD_EVENTS, 8, 1]]), "no 9th event word");
      assert.ok(!ok([[G.COOP_WORLD_MAP, G.WORLD_AREAS * G.MINIMAP_SIZE, 1]]), "no 8th area");
      assert.ok(!ok([[G.COOP_WORLD_HATCHES, 0, -1]]) && !ok([[G.COOP_WORLD_HATCHES, 0, 2 ** 32]]), "bits are a u32");
      assert.ok(!ok([[9, 0, 1]]) && !ok([[0, 0]]) && !ok("x"), "a kind we know, three numbers");
      const all = KINDS.flatMap((k) => Array.from({ length: k.words }, (_, i) => [k.kind, i, 1]));
      assert.ok(ok(all), `everything at once fits (${all.length} words)`);
      assert.ok(JSON.stringify({ t: "world", w: all.map(([k, i]) => [k, i, 0xffffffff]) }).length < 16 * 1024);
      for (const e of [G.EVENT_EASY, G.EVENT_HARD, G.EVENT_DEOREM_FIRST, G.EVENT_DEOREM_SECOND]) assert.ok(PRIVATE_EVENTS & (1 << e));
      assert.equal(PRIVATE_EVENTS & (1 << G.EVENT_ZIPLINES_ACTIVATED % 32), 0);
    },
  },
  {
    name: "live room blocks (D45): changes go out once, the partner's aren't sent back, and hatches are each game's own",
    async run() {
      // A fake game whose room (4 × 2 blocks) can change between frames.
      const mem = new Map<number, number>();
      const w16 = (a: number, v: number) => { mem.set(a, v & 0xff); mem.set(a + 1, (v >> 8) & 0xff); };
      const w32 = (a: number, v: number) => { w16(a, v & 0xffff); w16(a + 2, v >>> 16); };
      const fake = () => {
        const m = new Map(mem);
        const r8 = (a: number) => m.get(a) ?? 0;
        const g = {
          read8: r8,
          read16: (a: number) => r8(a) | (r8(a + 1) << 8),
          read32: (a: number) => (r8(a) | (r8(a + 1) << 8) | (r8(a + 2) << 16) | (r8(a + 3) << 24)) >>> 0,
          readBytes: (a: number, n: number) => Uint8Array.from({ length: n }, (_, i) => r8(a + i)),
        };
        return g as unknown as Game;
      };
      const P = G.gBgPointersAndDimensions;
      w32(P + 8, 0x02010000); w16(P + 12, 4); w16(P + 14, 2);
      w32(P + 24, 0x02020000); w16(P + 28, 4); w16(P + 30, 2);
      const cell = (i: number, bg1: number, clip: number) => { w16(0x02010000 + 2 * i, bg1); w16(0x02020000 + 2 * i, clip); };
      for (let i = 0; i < 8; i++) cell(i, 5, 0x10);
      // A hatch at (3, 0): cells 3 and 7 (its 4 tall run off the room).
      mem.set(G.gHatchData, 1); mem.set(G.gHatchData + G.HATCH_X, 3); mem.set(G.gHatchData + G.HATCH_Y, 0);
      const me = { valid: true, area: 0, room: 4, boss: false } as Presence;
      const sent: BlocksMessage[] = [];
      const cmds: number[][] = [];
      const mailbox = { command: (...a: number[]) => cmds.push(a) } as unknown as Mailbox;
      const b = new RoomBlocks();
      b.send = (m) => sent.push(JSON.parse(JSON.stringify(m)));
      b.step(fake(), me, null, G.COOP_ROLE_AUTHORITY, true);
      cell(1, 0, 0);
      b.step(fake(), me, null, G.COOP_ROLE_AUTHORITY, true);
      assert.equal(sent.length, 0, "alone: nothing");
      b.step(fake(), me, me, G.COOP_ROLE_AUTHORITY, true);
      assert.equal(sent.length, 0, "the partner arrives: the room as it is now, nothing sent");
      cell(2, 0, 0);
      cell(3, 9, 9); // the hatch
      b.step(fake(), me, me, G.COOP_ROLE_AUTHORITY, false);
      assert.equal(sent.length, 0, "not in play: not yet");
      b.step(fake(), me, me, G.COOP_ROLE_AUTHORITY, true);
      assert.deepEqual(sent, [{ t: "cells", a: [0, 4], c: [2, 0, 0] }], "block 2, not the hatch");
      assert.ok(parseReliable(JSON.stringify(sent[0])), "valid from the wire");
      sent.length = 0;
      b.step(fake(), me, me, G.COOP_ROLE_AUTHORITY, true);
      assert.equal(sent.length, 0, "once");
      // The partner's: to the game; not sent back while on its way, nor once it's in.
      b.receive({ t: "cells", a: [0, 4], c: [5, 7, 0x20, 7, 1, 1, 6, 5, 0x10] }, fake(), mailbox, me);
      assert.deepEqual(cmds, [[G.COOP_CMD_BLOCK, 1, 1, 7, 0, 0x20, 0, 4]], "block 5 only: 7 is the hatch's, 6 is already so");
      b.step(fake(), me, me, G.COOP_ROLE_AUTHORITY, true);
      assert.equal(sent.length, 0, "on its way: not ours");
      cell(5, 7, 0x20);
      b.step(fake(), me, me, G.COOP_ROLE_AUTHORITY, true);
      assert.equal(sent.length, 0, "in: ours, not a change");
      cell(5, 0, 0);
      b.step(fake(), me, me, G.COOP_ROLE_AUTHORITY, true);
      assert.deepEqual(sent, [{ t: "cells", a: [0, 4], c: [5, 0, 0] }], "a change of ours after it is sent");
      // The partner leaves, a block changes, they're back: the room as it is then (their host asks).
      sent.length = 0;
      b.step(fake(), me, { ...me, room: 5 }, G.COOP_ROLE_AUTHORITY, true);
      cell(0, 0, 0);
      b.step(fake(), me, { ...me, room: 5 }, G.COOP_ROLE_AUTHORITY, true);
      b.step(fake(), me, me, G.COOP_ROLE_AUTHORITY, true);
      assert.equal(sent.length, 0, "nothing from while they were away");
      // In a boss room the doors are the fight's: the hatch's cells go too.
      sent.length = 0;
      cell(3, 1, 1);
      b.step(fake(), { ...me, boss: true }, me, G.COOP_ROLE_AUTHORITY, true);
      assert.deepEqual(sent, [{ t: "cells", a: [0, 4], c: [3, 1, 1] }]);
      // A guest asks once a room, outside boss rooms too.
      const g = new RoomBlocks();
      g.send = (m) => sent.push(m);
      sent.length = 0;
      g.step(fake(), me, me, G.COOP_ROLE_GUEST, true);
      g.step(fake(), me, me, G.COOP_ROLE_GUEST, true);
      assert.deepEqual(sent, [{ t: "blocks?", a: [0, 4] }]);
      // From the wire.
      const ok = (m: unknown) => parseReliable(JSON.stringify(m)) !== null;
      const cells: CellsMsg = { t: "cells", a: [0, 4], c: Array.from({ length: 3 * CELLS_PER_MSG }, () => 0xffff) };
      assert.ok(ok(cells) && JSON.stringify(cells).length < 16 * 1024, "a full message fits");
      assert.ok(!ok({ ...cells, c: [...cells.c, 1, 2, 3] }) && !ok({ ...cells, c: [1, 2] }) && !ok({ ...cells, c: [1, 2, 0x10000] }));
    },
  },
  {
    name: "never-reform blocks (D45): read from the game's lists, sent once, and checked from the wire",
    async run() {
      // Area 0: room 3's group (7, 56), (8, 56); room 5's (2, 2); then, broken in room 9 (Samus's), (4, 4).
      const mem = new Map<number, number>();
      [0, 3, 7, 56, 8, 56, 0, 5, 2, 2, 4, 4].forEach((v, i) => mem.set(G.NEVER_REFORM_LISTS + i, v));
      for (let i = 12; i < G.NEVER_REFORM_SIZE * G.WORLD_AREAS; i++) mem.set(G.NEVER_REFORM_LISTS + i, 0xff);
      mem.set(G.gNumberOfNeverReformBlocks, 5);
      mem.set(G.gCurrentArea, 0);
      mem.set(G.gCurrentRoom, 9);
      const r8 = (a: number) => mem.get(a) ?? 0;
      const game = { read8: r8, readBytes: (a: number, n: number) => Uint8Array.from({ length: n }, (_, i) => r8(a + i)) } as unknown as Game;
      assert.deepEqual(readBroken(game), [[0, 3, 7, 56], [0, 3, 8, 56], [0, 5, 2, 2], [0, 9, 4, 4]]);
      mem.set(G.gCurrentArea, 1);
      assert.deepEqual(readBroken(game).length, 3, "the waiting ones are the current area's only");
      mem.set(G.gCurrentArea, 0);
      const sent: BrokenMsg[] = [];
      const cmds: number[][] = [];
      const mailbox = { command: (...a: number[]) => cmds.push(a) } as unknown as Mailbox;
      const n = new NeverReform();
      n.send = (m) => sent.push(m);
      n.newLink();
      n.receive({ t: "broken", b: [[0, 5, 2, 2], [1, 2, 3, 4]] }, mailbox);
      assert.deepEqual(cmds, [[G.COOP_CMD_BROKEN, 0, 5, 2, 2], [G.COOP_CMD_BROKEN, 1, 2, 3, 4]]);
      n.step(game, mailbox, G.GM_INGAME, true, true);
      assert.deepEqual(sent.map((m) => m.b), [[[0, 3, 7, 56], [0, 3, 8, 56], [0, 9, 4, 4]]], "not what they told us");
      for (let i = 0; i < 30; i++) n.step(game, mailbox, G.GM_INGAME, true, true);
      assert.equal(sent.length, 1, "once");
      cmds.length = 0;
      n.step(game, mailbox, G.GM_FILE_SELECT, false, true);
      n.step(game, mailbox, G.GM_INGAME, false, true);
      assert.equal(cmds.length, 2, "a file starts: the partner's again");
      const ok = (b: unknown) => parseReliable(JSON.stringify({ t: "broken", b })) !== null;
      assert.ok(ok([[6, 255, 1, 1]]));
      assert.ok(!ok([[7, 0, 1, 1]]) && !ok([[0, 0, 0, 1]]) && !ok([[0, 0, 1, 256]]) && !ok([[0, 0, 1]]));
      assert.ok(JSON.stringify({ t: "broken", b: Array.from({ length: BROKEN_PER_MSG }, () => [6, 255, 255, 255]) }).length < 16 * 1024);
    },
  },
  {
    name: "escapes (D46): the time and bits read, sent while it matters, and 'escaped' held back while the partner's runs",
    async run() {
      const mem = new Map<number, number>();
      const r8 = (a: number) => mem.get(a) ?? 0;
      const game = {
        read8: r8,
        read32: (a: number) => (r8(a) | (r8(a + 1) << 8) | (r8(a + 2) << 16) | (r8(a + 3) << 24)) >>> 0,
      } as unknown as Game;
      const setEv = (e: number, on = true) => {
        const at = G.gEventsTriggered + (e >> 5) * 4 + ((e & 31) >> 3);
        mem.set(at, on ? r8(at) | (1 << (e & 7)) : r8(at) & ~(1 << (e & 7)));
      };
      // 1:23.45 left, Mother Brain dead, the escape on.
      // (hundredths, tenths, seconds, ten seconds, minutes, ten minutes)
      [5, 4, 3, 2, 1, 0].forEach((v, i) => mem.set(G.gEscapeTimerDigits + i, v));
      setEv(G.EVENT_MOTHER_BRAIN_KILLED);
      mem.set(G.gCurrentEscapeStatus, G.ESCAPE_STATUS_HAPPENING);
      assert.deepEqual(readEscape(game), { left: ((1 * 60) + 23) * 100 + 45, bits: G.COOP_ESCAPE_RUNNING });
      setEv(G.EVENT_ESCAPED_ZEBES);
      assert.equal(readEscape(game).bits, G.COOP_ESCAPE_OUT_OF_ZEBES, "aboard: not Zebes's timer any more");
      setEv(G.EVENT_MECHA_RIDLEY_KILLED);
      assert.equal(readEscape(game).bits, G.COOP_ESCAPE_RUNNING | G.COOP_ESCAPE_OUT_OF_ZEBES, "Chozodia's");
      mem.set(G.gCurrentEscapeStatus, G.ESCAPE_STATUS_FAILED);
      assert.equal(readEscape(game).bits, G.COOP_ESCAPE_FAILED | G.COOP_ESCAPE_OUT_OF_ZEBES);
      // Sending: nothing without an escape; on a change; four times a second while either runs.
      const e = new EscapeSync();
      const sent: EscapeMsg[] = [];
      e.send = (m) => sent.push(m);
      e.newLink();
      for (const ev of [G.EVENT_MOTHER_BRAIN_KILLED, G.EVENT_ESCAPED_ZEBES, G.EVENT_MECHA_RIDLEY_KILLED]) setEv(ev, false);
      mem.set(G.gCurrentEscapeStatus, 0);
      for (let i = 0; i < 60; i++) e.step(game, true);
      assert.equal(sent.length, 0, "no escape: nothing");
      setEv(G.EVENT_MOTHER_BRAIN_KILLED);
      mem.set(G.gCurrentEscapeStatus, G.ESCAPE_STATUS_HAPPENING);
      e.step(game, true);
      assert.equal(sent.length, 1, "it starts: at once");
      for (let i = 0; i < 60; i++) e.step(game, true);
      assert.equal(sent.length, 5, "four a second while it runs");
      e.step(game, false);
      assert.equal(sent.length, 5, "not linked: nothing");
      setEv(G.EVENT_ESCAPED_ZEBES);
      e.step(game, true);
      assert.equal(sent.at(-1)!.s, G.COOP_ESCAPE_OUT_OF_ZEBES, "aboard: at once");
      const n = sent.length;
      for (let i = 0; i < 60; i++) e.step(game, true);
      assert.equal(sent.length, n, "aboard, the partner's done too: quiet");
      const cmds: number[][] = [];
      const mailbox = { command: (...a: number[]) => cmds.push(a) } as unknown as Mailbox;
      e.receive({ t: "escape", l: 0x012345, s: G.COOP_ESCAPE_RUNNING }, mailbox);
      assert.deepEqual(cmds, [[G.COOP_CMD_ESCAPE, 0x45, 0x23, 0x01, G.COOP_ESCAPE_RUNNING]]);
      for (let i = 0; i < 15; i++) e.step(game, true);
      assert.equal(sent.length, n + 1, "the partner's runs: ours keeps going to them");
      // The world holds our "escaped" back while theirs runs, and only that.
      const w = G.EVENT_ESCAPED_ZEBES >> 5;
      assert.equal(e.withheld(w), (1 << (G.EVENT_ESCAPED_ZEBES & 31)) | (G.EVENT_ESCAPED_CHOZODIA >> 5 === w ? 1 << (G.EVENT_ESCAPED_CHOZODIA & 31) : 0));
      const world = new SharedWorld();
      const out: number[][] = [];
      world.send = (m) => out.push(...m.w);
      world.withheld = (kind, word) => (kind === G.COOP_WORLD_EVENTS ? e.withheld(word) : 0);
      const wgame = { read8: () => 0, read32: (a: number) => (a === G.gEventsTriggered + 4 * w ? (1 << (G.EVENT_ESCAPED_ZEBES & 31)) | 1 : 0) } as unknown as Game;
      world.newLink();
      world.step(wgame, mailbox, G.GM_INGAME, true);
      world.step(wgame, mailbox, G.GM_INGAME, true);
      assert.deepEqual(out.filter((x) => x[0] === G.COOP_WORLD_EVENTS), [[G.COOP_WORLD_EVENTS, w, 1]], "the rest of the word goes, not 'escaped'");
      e.receive({ t: "escape", l: 0, s: G.COOP_ESCAPE_OUT_OF_ZEBES }, mailbox);
      for (let i = 0; i < 30; i++) world.step(wgame, mailbox, G.GM_INGAME, true);
      assert.deepEqual(out.filter((x) => x[0] === G.COOP_WORLD_EVENTS).at(-1), [G.COOP_WORLD_EVENTS, w, 1 << (G.EVENT_ESCAPED_ZEBES & 31)], "and once they're out, it goes");
      // From the wire.
      const ok = (m: unknown) => parseReliable(JSON.stringify(m)) !== null;
      assert.ok(ok({ t: "escape", l: MAX_LEFT, s: 0x0f }));
      assert.ok(!ok({ t: "escape", l: MAX_LEFT + 1, s: 0 }) && !ok({ t: "escape", l: 1, s: 0x80 }) && !ok({ t: "escape", l: -1, s: 0 }) && !ok({ t: "escape", s: 1 }));
    },
  },
  {
    name: "controls: the shared keyboard's halves don't overlap, and nothing default is reserved",
    async run() {
      const c = defaultControls();
      const one = codesOf(c.shared1), two = codesOf(c.shared2);
      assert.deepEqual(one.filter((k) => two.includes(k)), [], "no key in both halves");
      for (const l of [c.keys, c.shared1, c.shared2]) {
        assert.equal(new Set(codesOf(l)).size, codesOf(l).length, "no key on two GBA keys");
        assert.ok(codesOf(l).every((k) => !RESERVED_CODES.has(k)));
        for (const { key } of GBA_KEYS) assert.ok(l[key].length > 0, `${key} is on something`);
      }
      assert.equal(describeBinding(c, "shared1", "Up"), "W");
      assert.equal(describeBinding(c, "keys", "Select"), "Bksp or R.Shift");
      assert.equal(describeBinding(c, "pad", "B"), "Left or Right");
      assert.equal(keyName("Digit1"), "1");
    },
  },
  {
    name: "controls: binding moves a key off whatever had it, in its layout and the other half of a shared keyboard",
    async run() {
      const c = defaultControls();
      assert.ok(bind(c, "keys", "A", "KeyZ"));
      assert.deepEqual(c.keys.A, ["KeyZ"]);
      assert.deepEqual(c.keys.B, [], "Z came off B");
      assert.deepEqual(c.shared1, defaultControls().shared1, "the shared layouts are their own");
      assert.ok(bind(c, "shared1", "A", "ArrowUp"));
      assert.deepEqual(c.shared2.Up, [], "player 2's half gave it up");
      assert.deepEqual(c.keys.Up, ["ArrowUp"], "the whole keyboard's own layout keeps it");
      assert.ok(!bind(c, "keys", "Start", "Escape"), "the co-op menu's key");
      assert.ok(!bind(c, "pad", "Start", 16), "the Home button");
      assert.ok(bind(c, "pad", "A", 2));
      assert.deepEqual(c.pad.B, [1]);
      resetLayout(c, "keys");
      assert.deepEqual(c.keys, DEFAULT_KEYS);
      assert.deepEqual(c.pad.A, [2], "a reset is one layout's");
    },
  },
  {
    name: "controls: stored ones are made whole, and junk drops out",
    async run() {
      assert.deepEqual(loadControls(null), defaultControls());
      assert.deepEqual(loadControls("x"), defaultControls());
      const c = loadControls({ keys: { A: ["KeyQ", 7, "Escape"], B: "KeyZ" }, pad: { A: [3, -1, 16, 99] }, shared2: 5 });
      assert.deepEqual(c.keys.A, ["KeyQ"]);
      assert.deepEqual(c.keys.B, DEFAULT_KEYS.B, "not a list: the default");
      assert.deepEqual(c.pad.A, [3]);
      assert.deepEqual(c.shared2, defaultControls().shared2);
    },
  },
  {
    name: "controls: two on one keyboard each play their own half",
    async run() {
      const { input, key } = fakeInput();
      const c = defaultControls();
      const p1 = { kind: "keyboard", layout: "shared1" } as const, p2 = { kind: "keyboard", layout: "shared2" } as const;
      key("keydown", "KeyW");
      key("keydown", "KeyL");
      assert.equal(input.gbaKeys(p1, c), Key.Up);
      assert.equal(input.gbaKeys(p2, c), Key.A);
      assert.equal(input.gbaKeys({ kind: "keyboard" }, c), 0, "neither is on the whole keyboard's layout");
      key("keyup", "KeyW");
      bind(c, "shared1", "B", "KeyL"); // rebound: player 1's now
      assert.equal(input.gbaKeys(p1, c), Key.B);
      assert.equal(input.gbaKeys(p2, c), 0);
      assert.deepEqual(input.takePresses().codes, ["KeyW", "KeyL"], "presses kept for binding");
      assert.deepEqual(input.takePresses().codes, []);
    },
  },
  {
    name: "a bug report's email: MZM's, never one SOTN Co-op's nightly fetcher takes; sent through the relay, or not",
    async run() {
      const subject = reportSubject("mzm-coop-report-2026-12-06-10-00-00", "0.1.0");
      assert.ok(subject.startsWith("[MZM]"));
      // SOTN Co-op's fetcher (scripts/fetch_reports.py): Gmail's subject:(Bug report) wants
      // both words, and its regex then reads the name and version.
      const words = subject.toLowerCase().split(/\W+/);
      assert.ok(!(words.includes("bug") && words.includes("report")), subject);
      assert.ok(!/Bug report (\S+(?: \(\d+\))?) \(([^)]+)\)/.test(subject), subject);
      const email = reportEmail("r1", "0.1.0", "the door stuck", new Uint8Array([1, 2, 3]));
      assert.deepEqual(email.to, [REPORT_EMAIL]);
      assert.equal(email.attachments[0].filename, "r1.json.gz");
      assert.equal(Buffer.from(email.attachments[0].content, "base64").toString("hex"), "010203");
      assert.ok(email.text.includes("the door stuck") && email.text.includes("mzm-coop"));
      // Sending: what the relay is given (base64 body + metadata headers), and what the player is told.
      let sent: { url: string; headers: Record<string, string>; body: string } | null = null;
      const ok = (async (url: string, init: RequestInit) => {
        sent = { url, headers: init.headers as Record<string, string>, body: String(init.body) };
        return new Response("{\"ok\":true}", { status: 200 });
      }) as typeof fetch;
      assert.equal(await sendReport("r1", "0.1.2", "door stuck", new Uint8Array([1, 2, 3]), "https://relay.test", ok), null);
      assert.equal(sent!.url, "https://relay.test");
      assert.equal(sent!.headers["X-Report-Name"], "r1");
      assert.equal(sent!.headers["X-Report-Version"], "0.1.2");
      assert.equal(decodeURIComponent(sent!.headers["X-Report-Note"]), "door stuck");
      assert.equal(Buffer.from(sent!.body, "base64").toString("hex"), "010203");
      assert.equal(await sendReport("r1", "0.1.0", "", new Uint8Array(4), "", ok), "no relay");
      assert.equal(await sendReport("r1", "0.1.0", "", new Uint8Array(MAX_SEND + 1), "https://relay.test", ok), "it's too big to send");
      const refused = (async () => new Response("no", { status: 422 })) as unknown as typeof fetch;
      assert.equal(await sendReport("r1", "0.1.0", "", new Uint8Array(4), "https://relay.test", refused), "the mail service said 422");
      const offline = (async () => { throw new TypeError("Failed to fetch"); }) as unknown as typeof fetch;
      assert.equal(await sendReport("r1", "0.1.0", "", new Uint8Array(4), "https://relay.test", offline), "no connection");
      // By hand: the mail app, addressed, with the subject and which file to attach.
      const url = new URL(mailtoUrl("r1", "0.1.0", "a note"));
      assert.equal(url.pathname, REPORT_EMAIL);
      assert.equal(url.searchParams.get("subject"), reportSubject("r1", "0.1.0"));
      assert.ok(url.searchParams.get("body")!.includes("r1.json.gz"));
    },
  },
  {
    name: "security (#23): malformed helo suit/host, unvalidated rules, bad pull scene, and repeated pulled are rejected",
    run() {
      // Float suit crashes SUIT_COLOURS[1.5] without integer validation.
      assert.equal(parseReliable(JSON.stringify({ t: "helo", v: 12, rom: "abc", name: "x", suit: 1.5, host: true })), null);
      assert.equal(parseReliable(JSON.stringify({ t: "helo", v: 12, rom: "abc", name: "x", suit: 99, host: true })), null);
      assert.equal(parseReliable(JSON.stringify({ t: "helo", v: 12, rom: "abc", name: "x", suit: 0, host: "yes" })), null);
      // Rules message is sanitized & clamped, non-object rejected.
      assert.equal(parseReliable(JSON.stringify({ t: "rules", rules: "evil" })), null);
      const r = parseReliable(JSON.stringify({ t: "rules", rules: { enemyHp: 99999, evil: 1 } })) as { t: "rules"; rules: Record<string, number> };
      assert.ok(r && r.rules.enemyHp === 400 && !("evil" in r.rules));
      // Pull rejects out-of-range area and arbitrary non-shared cutscenes.
      assert.equal(parseReliable(JSON.stringify({ t: "pull", a: [7, 0, 0] })), null);
      assert.equal(parseReliable(JSON.stringify({ t: "pull", a: [0, 0, 1] })), null);
      assert.ok(parseReliable(JSON.stringify({ t: "pull", a: [0, 0, 0] })) !== null);
      // Repeated pulled messages cannot extend hold indefinitely.
      const tog = new Together();
      const mb = { command() {}, flush() {} } as unknown as Mailbox;
      const bossMe = { valid: true, area: 1, room: 5, boss: true, dying: false, fallen: false, x: 0, y: 0, pose: 0, camX: 0, camY: 0, bossEvents: 0 };
      const other = { valid: true, area: 0, room: 0, boss: false, dying: false, fallen: false, x: 0, y: 0, pose: 0, camX: 0, camY: 0, bossEvents: 0 };
      tog.step({ scene: 0, me: bossMe, partner: other, partnerScene: 0, area: 1, door: 2 }, mb, true);
      assert.ok(tog.held, "holding for pull");
      tog.receive({ t: "pulled", ok: true });
      const firstUntil = tog.hold!.until;
      for (let i = 0; i < 100; i++) tog.step({ scene: 0, me: bossMe, partner: other, partnerScene: 0, area: 1, door: 2 }, mb, false);
      tog.receive({ t: "pulled", ok: true });
      assert.equal(tog.hold!.until, firstUntil, "second pulled cannot extend hold");
    },
  },
  {
    name: "netsim (#13): deterministic, simulates loss/jitter/spikes/outages, reliable never drops or reorders",
    run() {
      const d1 = new Direction(PROFILES.wifi, 42);
      const d2 = new Direction(PROFILES.wifi, 42);
      for (let i = 0; i < 200; i++) assert.deepEqual(d1.fate(i / 60), d2.fate(i / 60));
      assert.ok(d1.stats.lost > 0, "wifi drops some fast packets");

      const dOut = new Direction(PROFILES.lan, 7);
      dOut.outages.push([1.0, 2.0]);
      assert.ok(dOut.fate(0.5).length === 1);
      assert.equal(dOut.fate(1.5).length, 0);
      assert.ok(dOut.fate(2.5).length === 1);
      assert.equal(dOut.stats.outage, 1);

      const [a, b, ctrl] = simPair("wifi", 9);
      const got: string[] = [];
      b.onReliable = (m) => { if (m.t === "chat") got.push(m.text); };
      for (let i = 0; i < 40; i++) {
        a.sendReliable({ t: "chat", text: `m${i}` });
        ctrl.step(1 / 60);
      }
      for (let i = 0; i < 240; i++) ctrl.step(1 / 60);
      assert.equal(got.length, 40, "all reliable messages arrived");
      assert.deepEqual(got, Array.from({ length: 40 }, (_, i) => `m${i}`), "strictly in order");
    },
  },
  {
    name: "playout (#13): zero delay on clean link, smooths jitter, rebases after a hitch",
    run() {
      const p = new Playout();
      const mk = (seq: number) => ({ seq, roomAge: 0, verdict: 0, scene: 0, raw: new Uint8Array([seq & 0xff]) });
      for (let f = 1; f <= 30; f++) {
        const t = f / FPS;
        p.pushPresence(t, mk(f));
        const due = p.pop(t);
        assert.equal(due.presence?.seq, f);
      }
      assert.equal(p.delay, 0);

      p.reset();
      const d = new Direction(PROFILES.playtest, 3);
      const pending: { at: number; seq: number }[] = [];
      let delivered = 0;
      for (let f = 1; f <= 300; f++) {
        const sent = f / FPS;
        for (const at of d.fate(sent)) pending.push({ at, seq: f });
        const now = f / FPS;
        for (let i = pending.length - 1; i >= 0; i--) {
          if (pending[i].at <= now) {
            const ev = pending.splice(i, 1)[0];
            p.pushPresence(now, mk(ev.seq));
          }
        }
        const due = p.pop(now);
        if (due.presence) delivered++;
      }
      assert.ok(p.delay > 0 && p.delay <= 0.1 + 1e-6, `adaptive delay ${(p.delay * 1000).toFixed(1)} ms`);
      assert.ok(delivered > 250, `smoothly played ${delivered} frames`);

      const beforePlayed = p.played;
      for (let f = 301; f <= 360; f++) {
        const now = (f + 30) / FPS;
        p.pushPresence(now, mk(f));
        p.pop(now);
      }
      assert.ok(p.played >= 350 && p.played > beforePlayed, `rebased after hitch (played ${p.played})`);
      const est = p.partnerNow(390 / FPS, 0.03);
      assert.ok(est !== null && Math.abs(est - 361.8) < 4, `partnerNow estimate ${est}`);
    },
  },
  {
    name: "changelog (#19): What's new includes current package.json version and formats cleanly",
    run() {
      const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };
      assert.ok(WHATS_NEW.some((r) => r.version === pkg.version), `WHATS_NEW missing ${pkg.version}`);
      for (const r of WHATS_NEW) {
        assert.match(r.version, /^\d+\.\d+\.\d+$/);
        assert.match(r.date, /^\d{4}-\d{2}-\d{2}$/);
        assert.ok(r.items.length > 0);
      }
      const txt = formatWhatsNew();
      assert.ok(txt.includes(`v${pkg.version} (`));
    },
  },
  {
    name: "rando settings (#28): HELO validation, handshake settings mismatch, and save-slot scoping",
    async run() {
      const base: Helo = { t: "helo", v: PROTOCOL, rom: "aaa", name: "Host", suit: 0, host: true, rando: "Zebes-Chozo-Kraid-Ridley" };
      const custom: RandoSettings = { ...DEFAULT_SETTINGS, logic: "advanced", ibj: "full", walljumps: false, hazards: true, start: "morph_bombs" };
      const ok = parseReliable(JSON.stringify({ ...base, randoSettings: custom })) as Helo | null;
      assert.ok(ok && ok.t === "helo");
      assert.deepEqual(ok.randoSettings, custom);

      // Untrusted / malformed randoSettings are rejected.
      assert.equal(parseReliable(JSON.stringify({ ...base, rando: undefined, randoSettings: custom })), null, "randoSettings without rando rejected");
      assert.equal(parseReliable(JSON.stringify({ ...base, randoSettings: { ...custom, logic: "ludicrous" } })), null, "unknown logic rejected");
      assert.equal(parseReliable(JSON.stringify({ ...base, randoSettings: { ...custom, start: "plasma" } })), null, "unknown start rejected");
      assert.equal(parseReliable(JSON.stringify({ ...base, randoSettings: { ...custom, extra: 1 } })), null, "unknown key rejected");
      assert.equal(parseReliable(JSON.stringify({ ...base, randoSettings: { ...custom, walljumps: 1 } })), null, "non-boolean walljumps rejected");
      assert.equal(sanitizeRandoSettings([]), null);

      // Handshake detects a settings mismatch even on the SAME seed name and lets joiner switch.
      const [ha, hb] = localPair();
      const hostHelo: Helo = { ...base, rom: "rom-custom", randoSettings: custom };
      const guestHelo: Helo = { ...base, host: false, name: "Guest", rom: "rom-default", randoSettings: DEFAULT_SETTINGS };
      let switchedTo: RandoSettings | undefined;
      const pHost = handshake(ha, hostHelo, 2000);
      const pGuest = handshake(hb, guestHelo, 2000, async (theirs) => {
        switchedTo = theirs.randoSettings;
        return { ...guestHelo, rom: hostHelo.rom, randoSettings: theirs.randoSettings };
      });
      for (let i = 0; i < 6; i++) {
        pump(ha);
        pump(hb);
        await new Promise((r) => setTimeout(r, 5));
      }
      const [hRes, gRes] = await Promise.all([pHost, pGuest]);
      assert.deepEqual(switchedTo, custom, "joiner received host's exact randoSettings");
      assert.deepEqual(hRes.randoSettings, custom, "host received joiner's switched HELO");
      assert.equal(gRes.rom, hostHelo.rom);

      // Save slot scoping: default settings keep backward-compatible key; non-default appends tag.
      const defSlots = slotsFor("MySeed", DEFAULT_SETTINGS);
      const customSlots = slotsFor("MySeed", custom);
      assert.equal(defSlots[0].key, `${SAVE_SLOTS[0].key}:rando:MySeed`);
      assert.notEqual(customSlots[0].key, defSlots[0].key, "non-default settings keep separate saves");
    },
  },
  {
    name: "world UX & controller glyphs (#42): brand detection, Switch OS mapping, legacy migration, and HELO worldId",
    run() {
      // Brand detection: PlayStation, Nintendo, and Xbox default fallback.
      assert.equal(detectPadBrand("DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)"), "playstation");
      assert.equal(detectPadBrand("Wireless Controller (Vendor: 054c Product: 09cc)"), "playstation");
      assert.equal(detectPadBrand("Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)"), "nintendo");
      assert.equal(detectPadBrand("Nintendo Switch Joy-Con (L+R)"), "nintendo");
      assert.equal(detectPadBrand("Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)"), "xbox");
      assert.equal(detectPadBrand("Generic USB Gamepad"), "xbox");

      // Switch OS mapping: right A (button 1) = Confirm, bottom B (button 0) = Cancel.
      assert.equal(padConfirmBtn("nintendo"), 1);
      assert.equal(padCancelBtn("nintendo"), 0);
      assert.equal(padConfirmBtn("xbox"), 0);
      assert.equal(padCancelBtn("xbox"), 1);
      assert.equal(padConfirmBtn("playstation"), 0);
      assert.equal(padCancelBtn("playstation"), 1);

      // Every action glyph has positive width across all 4 prompt devices.
      const actions: PromptAction[] = ["ok", "back", "manage", "pageL", "pageR", "page", "step", "nav"];
      for (const dev of ["keyboard", "xbox", "playstation", "nintendo"] as const) {
        for (const act of actions) assert.ok(glyphWidth(act, dev) >= 11, `${dev}/${act}`);
      }

      // Legacy save migration converts sram:* keys into WorldSaves non-destructively.
      const fakeSram = new Uint8Array(SAVE_SIZE);
      const entries = new Map<string, Uint8Array>([
        ["sram:online", fakeSram],
        ["sram:solo", fakeSram],
        ["sram:couch1", fakeSram],
        ["sram:couch2", fakeSram],
        ["sram:online:rando:Zebes-Chozo-Kraid-Ridley", fakeSram],
      ]);
      const mig = migrateLegacyEntries(entries, defaults());
      assert.equal(mig.worlds.length, 4, "online + solo + couch + rando migrated");
      assert.equal(mig.srams.length, 5, "couch copied both P1 and P2 SRAMs");
      assert.ok(mig.worlds.some((w) => w.rando?.seed === "Zebes-Chozo-Kraid-Ridley"), "rando seed preserved");
      assert.ok(worldRulesSummary(defaults()).includes("Medium"));

      // HELO worldId / worldName validation.
      const base: Helo = { t: "helo", v: PROTOCOL, rom: "aaa", name: "Host", suit: 0, host: true, worldId: "wid_1", worldName: "My World" };
      const parsed = parseReliable(JSON.stringify(base)) as Helo | null;
      assert.ok(parsed && parsed.worldId === "wid_1" && parsed.worldName === "My World");
      assert.equal(parseReliable(JSON.stringify({ ...base, worldId: "" })), null, "empty worldId rejected");
      assert.equal(parseReliable(JSON.stringify({ ...base, worldId: "x".repeat(65) })), null, "oversized worldId rejected");
      assert.equal(parseReliable(JSON.stringify({ ...base, worldName: "x".repeat(33) })), null, "oversized worldName rejected");
    },
  },
];
