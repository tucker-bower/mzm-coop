// Tests that need no ROM: settings, preset codes, the protocol's input checks, hues.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { ADVENTURE, BUILT_IN_PRESETS, defaults, presetCode, presetFromCode, step, clamp } from "../../web/src/settings.ts";
import { parseReliable, localPair, pump, Fast } from "../../web/src/link/protocol.ts";
import { shiftHue } from "../../web/src/link/mailbox.ts";
import { normalizeCode, newRoomCode } from "../../web/src/link/rtc.ts";

export const tests: Test[] = [
  {
    name: "preset codes round-trip every built-in preset",
    run() {
      for (const p of BUILT_IN_PRESETS) {
        const back = presetFromCode(presetCode(p));
        assert.ok(back, p.name);
        assert.equal(back.name, p.name);
        assert.deepEqual(back.values, p.values);
      }
    },
  },
  {
    name: "preset codes reject junk and clamp out-of-range values",
    run() {
      assert.equal(presetFromCode("hello"), null);
      assert.equal(presetFromCode("MZC1-!!!"), null);
      const evil = "MZC1-" + Buffer.from(JSON.stringify({ n: "x", v: { enemyHealth: 99999, nope: 3 } })).toString("base64");
      const p = presetFromCode(evil);
      if (p) {
        const def = ADVENTURE.find((d) => d.id === "enemyHealth")!;
        assert.equal(p.values.enemyHealth, clamp(def, 99999));
        assert.equal("nope" in p.values, false);
      }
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
    name: "hue shift keeps black and grey and BGR555 range",
    run() {
      assert.equal(shiftHue(0, 120), 0);
      const grey = (16 << 10) | (16 << 5) | 16;
      assert.equal(shiftHue(grey, 90), grey);
      for (let c = 0; c < 0x8000; c += 97) {
        const s = shiftHue(c, 137);
        assert.ok(s >= 0 && s < 0x8000);
      }
    },
  },
];
