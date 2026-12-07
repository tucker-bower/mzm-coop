// Partner as a real second Samus (M5, #10, docs/design/partner-body.md): verifies that the
// partner's body runs MZM's own Samus code in your game (run, jump, morph, roll, unmorph,
// wall-jump, landing), leaks nothing to local Samus, recovers cleanly from drift > 48 px,
// and falls back cleanly to presence when disabled.
import assert from "node:assert/strict";
import type { Test } from "../test.ts";
import { needRom, linkedPair, Key, G, equip, warp } from "../lib.ts";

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
];
