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

@ The game's vblank callback while a room loads (door fades), called by CoopVBlankLoad.
    .global gCoopVBlankLoadOriginal
gCoopVBlankLoadOriginal:
    .word 0

@ agbmain's jump table entry for GM_DEMO: the title's demos run in-game frames too.
    .global CoopHookDemoCase
    .thumb_func
    .align 2
CoopHookDemoCase:
    push {r2, r3}
    bl CoopDemoFrame
    pop {r2, r3}
    ldr r0, gCoopDemoCaseOriginal
    mov pc, r0

    .align 2
    .global gCoopDemoCaseOriginal
gCoopDemoCaseOriginal:
    .word 0

@ The same switch's entry for GM_MAP_SCREEN: the pause screen (L on the map, world.c).
    .global CoopHookMapCase
    .thumb_func
    .align 2
CoopHookMapCase:
    push {r2, r3}
    bl CoopMapScreenFrame
    pop {r2, r3}
    ldr r0, gCoopMapCaseOriginal
    mov pc, r0

    .align 2
    .global gCoopMapCaseOriginal
gCoopMapCaseOriginal:
    .word 0

@ The sprite AIs bosses.c wraps: each entry in the game's AI tables that the patcher points
@ at CoopBossAI has what was there here, in gCoopAIHooked's order (COOP_AI_HOOKS of them).
    .align 2
    .global gCoopAIOriginal
gCoopAIOriginal:
    .space 4 * 57

@ The regular enemies' AIs, wrapped by aim.c's CoopEnemyAI: what was in the game's primary AI
@ table at each hooked sprite id is here, at that id (the rest stay 0).
    .align 2
    .global gCoopEnemyAIOriginal
gCoopEnemyAIOriginal:
    .space 4 * 256

@ The particle effects' functions, wrapped by shots.c's CoopParticle: what was in the game's
@ table at each effect is here, at that effect (all of them).
    .align 2
    .global gCoopParticleOriginal
gCoopParticleOriginal:
    .space 4 * 64

@ The boss functions' pointers to the sprite stats tables, pointed at bosses.c's rows
@ (gCoopHpWindows) by the patcher; what was there goes here. Up to 64.
    .align 2
    .global gCoopHpOriginal
gCoopHpOriginal:
    .space 4 * 64

@ The same switch's entry for GM_GAMEOVER: a held death's Game Over screen (revive.c, D63).
    .global CoopHookGameOverCase
    .thumb_func
    .align 2
CoopHookGameOverCase:
    push {r2, r3}
    bl CoopGameOverScreenFrame
    pop {r2, r3}
    ldr r0, gCoopGameOverCaseOriginal
    mov pc, r0

    .align 2
    .global gCoopGameOverCaseOriginal
gCoopGameOverCaseOriginal:
    .word 0
