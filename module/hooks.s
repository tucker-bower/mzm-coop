@ Hook stubs and the chain slots the patcher fills (tools/make_patch.ts, web/src/patch.ts).
@ Each hook replaces one pointer in the ROM; the pointer that was there is written into
@ its chain slot, so the game's own code (or a randomizer's) still runs after ours.
    .syntax unified
    .thumb
    .section .text

@ agbmain's jump table entry for GM_INGAME points here. At a case's entry r0 and r1 are
@ dead (the jump target and the table), so we use them; r2 and r3 are kept to be safe.
    .global CoopHookInGameCase
    .thumb_func
    .align 2
CoopHookInGameCase:
    push {r2, r3}
    bl CoopFrame
    pop {r2, r3}
    ldr r0, gCoopInGameCaseOriginal
    mov pc, r0

    .align 2
    .global gCoopInGameCaseOriginal
gCoopInGameCaseOriginal:
    .word 0

@ The game's in-game vblank callback, called by CoopVBlank.
    .global gCoopVBlankOriginal
gCoopVBlankOriginal:
    .word 0
