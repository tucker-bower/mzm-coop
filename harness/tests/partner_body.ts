// Partner as a real second Samus (M5, #10, docs/design/partner-body.md): verifies that the
// partner's body runs MZM's own Samus code in your game (run, jump, morph, roll, unmorph,
// wall-jump, landing), leaks nothing to local Samus, recovers cleanly from drift > 48 px,
// and falls back cleanly to presence when disabled.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, Key, G, equip, warp, playing } from "../lib.ts";

export const tests: Test[] = [
  {
    name: "partner body matches partner's run, jump, morph, roll, unmorph, and wall-jump within 4 px with zero drift snaps",
    async run() {
      needRom();
      const { a, b, step, run, done } = await linkedPair();
      a.partnerBodyMode = b.partnerBodyMode = G.COOP_BODY_LIVE;
      // Give both players Morph Ball so we can exercise morphing, rolling, and unmorphing too.
      for (const h of [a, b]) {
        h.game.write8(G.gEquipment + G.EQ_SUIT, G.SMF_MORPH_BALL);
        h.game.write8(G.gEquipment + G.EQ_SUIT_ON, G.SMF_MORPH_BALL);
      }
      run(10);

      // Record local Samus's initial state on A to verify zero leakage while B moves everywhere.
      const aStart = a.self();
      const aEquipStart = equip(a.game);
      const aEnergyStart = a.game.read16(G.gEquipment + G.EQ_CUR_ENERGY);

      // Scripted route for B: run right, spin-jump toward right wall, wall-jump off it, land,
      // morph (double-tap Down), roll left, unmorph (tap Up), jump, run left.
      const script: [number, number][] = [
        [25, Key.Right],
        [18, Key.Right | Key.A],        // spin jump right
        [8, Key.Left],                  // touch wall / turn
        [14, Key.Left | Key.A],         // wall-jump / midair arc
        [25, 0],                        // land cleanly
        [3, Key.Down], [3, 0], [3, Key.Down], [3, 0], // crouch -> morph ball
        [25, Key.Left],                 // roll left in morph ball
        [4, Key.Up], [6, 0], [4, Key.Up], [10, 0],    // unmorph -> stand
        [20, Key.Right | Key.A],        // jump right
        [30, 0],                        // land & settle
      ];

      let maxSameFrameErr = 0;
      let poseMismatches = 0;
      let activeFrames = 0;
      let sawMorph = false;
      let sawMidair = false;
      const startSnaps = a.mailbox.readPartnerBody().snaps;
      // On localPair(0), CoopHost writes partnerInput after runFrame(), so A's body runs frame
      // S-1 on the tick after B wrote self (state entering S, i.e., post-frame S-1).
      const bSelfPose = () => b.mailbox.readSelf()[b.mailbox.layout.offData + G.SD_POSE];
      const bSelfStanding = () => b.mailbox.readSelf()[b.mailbox.layout.offData + G.SD_STANDING];
      let prevB = b.self();
      let prevBPose = bSelfPose();
      let prevBStanding = bSelfStanding();

      for (const [frames, keys] of script) {
        for (let i = 0; i < frames; i++) {
          step(0, keys);
          const body = a.mailbox.readPartnerBody();
          const curB = b.self();
          if (body.active) {
            activeFrames++;
            const err = Math.hypot(body.x - prevB.x, body.y - prevB.y);
            if (err > maxSameFrameErr) maxSameFrameErr = err;
            if (body.pose !== prevBPose) poseMismatches++;
            if (body.pose === G.SPOSE_MORPH_BALL || body.pose === 0x12 /* SPOSE_ROLLING */) sawMorph = true;
            if (prevBStanding === G.STANDING_MIDAIR) sawMidair = true;
          }
          prevB = curB;
          prevBPose = bSelfPose();
          prevBStanding = bSelfStanding();
        }
      }

      const endBody = a.mailbox.readPartnerBody();
      const aEnd = a.self();

      assert.ok(activeFrames >= 160, `body active on ${activeFrames} frames`);
      assert.ok(a.mailbox.partnerOamCount > 0, `partner body drew OAM (${a.mailbox.partnerOamCount})`);
      assert.ok(sawMorph, "partner body entered morph/rolling pose");
      assert.ok(sawMidair, "route included midair jump");
      assert.equal(endBody.snaps, startSnaps, `zero drift snaps needed (got ${endBody.snaps - startSnaps})`);
      assert.equal(maxSameFrameErr, 0, `bit-exact same-frame position (max error ${maxSameFrameErr} sub-px)`);
      assert.equal(poseMismatches, 0, `bit-exact same-frame pose (mismatches ${poseMismatches})`);

      // Zero leakage to local Samus A.
      assert.equal(aEnd.x, aStart.x, "local Samus X unchanged");
      assert.equal(aEnd.y, aStart.y, "local Samus Y unchanged");
      assert.equal(a.game.read16(G.gEquipment + G.EQ_CUR_ENERGY), aEnergyStart, "local energy unchanged");
      assert.deepEqual(equip(a.game), aEquipStart, "local equipment unchanged");

      done();
    },
  },
  {
    name: "partner body snaps back to authoritative presence when forced past 48 px drift, and falls back when off",
    async run() {
      needRom();
      const { a, b, run, done } = await linkedPair();
      a.partnerBodyMode = b.partnerBodyMode = G.COOP_BODY_LIVE;
      run(15);
      assert.ok(a.mailbox.readPartnerBody().active, "body active in same room");

      // Teleport B's Samus by 3 blocks (48+ px = 192+ sub-px) without button input: simulates
      // a room/block discrepancy or external teleport. A's body must snap to B within 2 frames.
      const beforeSnaps = a.mailbox.readPartnerBody().snaps;
      const origX = b.game.read16(G.gSamusData + G.SD_X);
      b.game.write16(G.gSamusData + G.SD_X, origX + 256); // +64 px (> 48 px threshold)
      run(4);
      const after = a.mailbox.readPartnerBody();
      const bReal = b.self();
      assert.ok(after.snaps > beforeSnaps, `drift snap triggered (snaps ${beforeSnaps} -> ${after.snaps})`);
      assert.ok(Math.abs(after.x - bReal.x) <= 8, `body snapped to partner (${after.x} vs ${bReal.x})`);

      // Fallback when disabled: bodyActive drops to 0, CoopDrawPartner still draws partner OAM.
      a.partnerBodyMode = G.COOP_BODY_OFF;
      run(3);
      assert.equal(a.mailbox.readPartnerBody().active, false, "body deactivated when mode=OFF");
      assert.ok(a.mailbox.partnerOamCount > 0, "fallback still draws partner OAM");

      // Re-enable in another room (with Screw Attack / Speed Booster equipped): no crash or leak.
      a.partnerBodyMode = G.COOP_BODY_LIVE;
      warp(a.game, 0, 4, 0xff, () => run(1));
      warp(b.game, 0, 4, 0xff, () => run(1));
      run(10);
      assert.ok(a.mailbox.readPartnerBody().active, "body active after room warp");
      done();
    },
  },
  {
    name: "partner body holds still where the partner is while an item's banner freezes them (#50)",
    async run() {
      needRom();
      const { a, b, step, run, done } = await linkedPair(undefined, undefined, 4);
      const A = a.game;
      run(10);
      // Both on the floor right of the Morph Ball's pillar (setup); then A plays: runs left,
      // hops the small pillar and jumps into the ball, pressing A now and then during the banner
      // (buttons A's frozen game ignores, but the body's simulation got).
      A.write16(G.gSamusData + G.SD_X, 330 * 4);
      A.write16(G.gSamusData + G.SD_Y, 495.75 * 4);
      b.game.write16(G.gSamusData + G.SD_X, 372 * 4);
      b.game.write16(G.gSamusData + G.SD_Y, 495.75 * 4);
      run(150);
      let grab = -1;
      const held = new Set<string>();
      let frames = 0;
      for (let f = 0; f < 400; f++) {
        const ka = f < 90 ? Key.Left | ((f >= 10 && f < 30) || (f >= 48 && f < 60) ? Key.A : 0) : f % 12 < 2 ? Key.A : 0;
        step(ka, 0);
        const frozen = playing(A) && A.read16(G.gPreventMovementTimer) !== 0;
        if (grab < 0 && frozen) grab = f;
        if (grab < 0 || !frozen) continue;
        if (f < grab + 12) continue; // the first presence showing the freeze reaches B
        const body = b.mailbox.readPartnerBody();
        assert.ok(body.active, "body active");
        const ax = A.read16(G.gSamusData + G.SD_X), ay = A.read16(G.gSamusData + G.SD_Y);
        held.add(`${body.x - ax},${body.y - ay},${body.pose}`);
        frames++;
      }
      assert.ok(grab >= 0 && equip(A).suit & G.SMF_MORPH_BALL, "A took the Morph Ball (the game's own pickup)");
      assert.ok(frames >= 100, `A's banner held ${frames} frames`);
      const seen = [...held];
      assert.equal(seen.length, 1, `one place and pose for the whole banner (offset from A x,y,pose: ${seen.slice(0, 6).join(" | ")}${seen.length > 6 ? " ..." : ""})`);
      assert.match(seen[0], /^0,0,/, `on A (${seen[0]})`);
      done();
    },
  },
];
